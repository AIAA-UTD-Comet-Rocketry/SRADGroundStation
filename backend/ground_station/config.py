"""Configuration loaded from a TOML file (see config/ground_station.example.toml)."""

from __future__ import annotations

import tomllib
from dataclasses import dataclass, field, fields
from pathlib import Path
from typing import Any

from .schema import Mode


@dataclass
class ServerConfig:
    # Localhost by default. Set to 0.0.0.0 to let other laptops on the network view the HUD.
    host: str = "127.0.0.1"
    port: int = 8000


@dataclass
class GroundConfig:
    default_mode: Mode = Mode.SIMULATION
    data_dir: Path = Path("data")
    stale_after_s: float = 2.0
    history_frames: int = 6000


@dataclass
class SimulationConfig:
    rate_hz: float = 10.0
    apogee_ft: float = 10_000
    packet_loss: float = 0.02
    corrupt_rate: float = 0.0
    burn_time_s: float = 5.0
    # SYNTHETIC origin for simulated GPS. Not a launch site.
    origin_lat_deg: float = 32.0
    origin_lon_deg: float = -97.0
    pad_elevation_m: float = 200.0
    wind_east_mps: float = 4.0
    wind_north_mps: float = 1.5
    drogue_descent_mps: float = 25.0
    main_descent_mps: float = 6.0
    main_deploy_agl_m: float = 450.0
    # Simulated airbrakes. The motor is made to over-perform by this much, and the brakes
    # (deployed only after burnout, like IREC requires) trim the flight back to apogee_ft.
    airbrakes: bool = True
    unbraked_overshoot_ft: float = 600.0
    seed: int | None = None


@dataclass
class SerialConfig:
    port: str = "/dev/ttyUSB0"
    baud: int = 115200
    # "fc_uart_v1" = binary flight-computer packet (0xAA 0xBB ..., 29 bytes; unconfirmed for L3)
    # "jsonl"      = one JSON object per line (bench testing)
    format: str = "fc_uart_v1"
    # How packets are wrapped on the serial line:
    #   "raw"              = payload bytes straight from the port (transparent-mode radio)
    #   "xbee_api"         = Digi XBee API frames, AP=1
    #   "xbee_api_escaped" = Digi XBee API frames, AP=2
    framing: str = "raw"
    # XBee only: ask the ground module for last-packet RSSI ("DB", a local read-only query).
    xbee_query_rssi: bool = True
    xbee_rssi_interval_s: float = 0.5


@dataclass
class RocketConfig:
    # OpenRocket design shown in the HUD (outline + predicted flight). Relative to repo root.
    ork_file: Path | None = Path("rockets/irec-2027-v3.ork")
    display_name: str = "Hestia"


@dataclass
class MissionConfig:
    # Who we are and what we're flying. Shown in the dashboard and the terminal splash.
    # Update each competition year (IREC team list: Spaceport America Cup "Published Team List").
    team_name: str = "Comet Rocketry"
    university: str = "The University of Texas at Dallas"
    competition: str = "IREC 2027"
    team_id: int | None = 1100
    category: str = "10K Liquid"
    motor: str = "RANGER-1"
    motor_type: str = "Liquid bipropellant"
    oxidizer: str = "Nitrous oxide (N2O)"
    fuel: str = "Isopropyl alcohol (IPA)"
    # Target apogee (ft AGL) for the category. IREC scores how close apogee gets to it,
    # which is why Hestia flies airbrakes. None hides the target on the dashboard.
    target_apogee_ft: float | None = 10_000


@dataclass
class Config:
    server: ServerConfig = field(default_factory=ServerConfig)
    ground: GroundConfig = field(default_factory=GroundConfig)
    simulation: SimulationConfig = field(default_factory=SimulationConfig)
    serial: SerialConfig = field(default_factory=SerialConfig)
    rocket: RocketConfig = field(default_factory=RocketConfig)
    mission: MissionConfig = field(default_factory=MissionConfig)


def _apply(section: Any, values: dict[str, Any]) -> None:
    known = {f.name: f for f in fields(section)}
    for key, value in values.items():
        if key not in known:
            raise ValueError(f"Unknown config key [{type(section).__name__}].{key}")
        current = getattr(section, key)
        if isinstance(current, Path) or (key == "ork_file" and value):
            value = Path(value)
        elif isinstance(current, Mode):
            value = Mode(value)
        setattr(section, key, value)


def load_config(path: Path | None) -> Config:
    cfg = Config()
    if path is None:
        return cfg
    with open(path, "rb") as f:
        raw = tomllib.load(f)
    for name, values in raw.items():
        if not hasattr(cfg, name):
            raise ValueError(f"Unknown config section [{name}]")
        _apply(getattr(cfg, name), values)
    return cfg
