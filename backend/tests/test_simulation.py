from ground_station.config import SimulationConfig
from ground_station.schema import Phase
from ground_station.sources import RejectedPacket, SimFlight, SimulationSource, SourcePacket


def fly(apogee_ft: float) -> SimFlight:
    f = SimFlight(SimulationConfig(), apogee_ft)
    f.launch()
    phases = [f.state.phase]
    for _ in range(20_000):
        f.step(0.1)
        if f.state.phase != phases[-1]:
            phases.append(f.state.phase)
        if f.state.phase == Phase.LANDED:
            break
    f.phases = phases  # type: ignore[attr-defined]
    return f


def test_flight_hits_target_apogee_and_goes_through_phases():
    for target_ft in (10_000, 30_000, 45_000):
        f = fly(target_ft)
        assert abs(f.max_alt - target_ft * 0.3048) / (target_ft * 0.3048) < 0.01
        assert f.phases == [Phase.BOOST, Phase.COAST, Phase.DROGUE, Phase.MAIN, Phase.LANDED]
        assert f.state.alt == 0.0


def test_pad_stays_on_pad_until_launch():
    f = SimFlight(SimulationConfig(), 10_000)
    f.step(10)
    assert f.state.phase == Phase.PAD
    assert f.state.t == 0


def test_packet_loss_skips_sequence_numbers():
    src = SimulationSource(SimulationConfig(seed=1, packet_loss=0.5))
    got = [ev for ev in (src.tick(0.1) for _ in range(400)) if ev is not None]
    seqs = [ev.data.sequence for ev in got if isinstance(ev, SourcePacket)]
    assert 120 < len(seqs) < 280
    assert seqs == sorted(seqs)
    assert src.sequence == 400  # rocket counter advanced for every packet, lost or not


def test_dropout_and_corruption():
    src = SimulationSource(SimulationConfig(seed=2, packet_loss=0.0))
    src.trigger_dropout(1.0)
    assert all(src.tick(0.1) is None for _ in range(10))
    assert isinstance(src.tick(0.1), SourcePacket)

    src.set_corrupt_rate(1.0)
    assert isinstance(src.tick(0.1), RejectedPacket)


def test_pause_emits_nothing():
    src = SimulationSource(SimulationConfig(packet_loss=0.0))
    src.set_paused(True)
    assert src.tick(0.1) is None


def _coast_trace(cfg: SimulationConfig):
    f = SimFlight(cfg, 10_000)
    f.launch()
    deploy, pred = [], []
    while f.state.phase in (Phase.BOOST, Phase.COAST):
        if f.state.phase == Phase.BOOST:
            assert f.state.airbrake_pct == 0  # never during the burn
        f.step(0.1)
        deploy.append(f.state.airbrake_pct)
        pred.append(f.predicted_apogee_m())
    return f, deploy, pred


def test_airbrakes_trim_overperforming_motor_to_target():
    braked, deploy, pred = _coast_trace(SimulationConfig(airbrakes=True, unbraked_overshoot_ft=600))
    unbraked, _, _ = _coast_trace(SimulationConfig(airbrakes=False))
    target = 10_000 * 0.3048
    assert abs(braked.max_alt - target) < 30  # within ~100 ft of 10k
    assert max(deploy) == 100
    first = next(p for p in pred if p is not None)
    assert first > target + 150  # the FC first sees the motor over-performing...
    assert abs([p for p in pred if p is not None][-1] - braked.max_alt) < 5  # ...and ends on the real apogee
    assert abs(unbraked.max_alt - target) < 0.01 * target


def test_airbrake_fields_in_packets_only_when_enabled():
    on = SimulationSource(SimulationConfig(airbrakes=True, packet_loss=0, seed=1)).make_packet().data
    off = SimulationSource(SimulationConfig(airbrakes=False, packet_loss=0, seed=1)).make_packet().data
    assert on.airbrake_deploy_pct == 0 and on.predicted_apogee_m is None  # on the pad: stowed, no estimate yet
    assert off.airbrake_deploy_pct is None and off.predicted_apogee_m is None  # "not in packet", never 0
