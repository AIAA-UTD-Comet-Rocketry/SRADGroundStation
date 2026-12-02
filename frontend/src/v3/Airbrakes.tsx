import type { TelemetryFrame } from "../types";
import type { MissionInfo } from "../rocket";
import type { UnitFmt } from "../prefs";
import { fmt } from "../format";
import { Card, type DataState } from "./cards";
import type { Derived } from "./derive";
import { Icon } from "./icons";

const FT = 0.3048;

export function targetApogeeM(mission: MissionInfo | null): number | null {
  return mission?.target_apogee_ft != null ? mission.target_apogee_ft * FT : null;
}

/** True once the rocket is past apogee, so max altitude is the final apogee. */
function pastApogee(latest: TelemetryFrame | null): boolean {
  const p = latest?.data.phase;
  return p === "APOGEE" || p === "DROGUE" || p === "MAIN" || p === "LANDED";
}

/** Apogee minus target in metres, once apogee has happened. */
export function apogeeMissM(latest: TelemetryFrame | null, derived: Derived, mission: MissionInfo | null): number | null {
  const t = targetApogeeM(mission);
  return t != null && derived.maxAltM != null && pastApogee(latest) ? derived.maxAltM - t : null;
}

/**
 * Side view of the body tube with two flaps that open with the reported deployment.
 * Purely a picture of the number next to it; 100% is drawn at 60 degrees.
 */
function BrakeSketch({ pct }: { pct: number | null }) {
  const a = ((pct ?? 0) / 100) * 60;
  return (
    <svg className="brake-sketch" viewBox="0 0 120 120" role="img" aria-label={pct == null ? "Airbrakes: no data" : `Airbrakes ${Math.round(pct)}% deployed`}>
      <rect className="bs-body" x="45" y="6" width="30" height="108" rx="3" />
      <line className="bs-band" x1="45" x2="75" y1="52" y2="52" />
      <line className="bs-band" x1="45" x2="75" y1="78" y2="78" />
      {/* flaps hinge at their bottom edge and swing out into the airflow */}
      <rect className={`bs-flap ${pct == null ? "nodata" : ""}`} x="41" y="54" width="5" height="22" rx="1.5" transform={`rotate(${a} 45 76)`} />
      <rect className={`bs-flap ${pct == null ? "nodata" : ""}`} x="74" y="54" width="5" height="22" rx="1.5" transform={`rotate(${-a} 75 76)`} />
      <path className="bs-flow" d="M20 4 v20 M100 4 v20" />
      <path className="bs-flow" d="M16 18 l4 6 l4 -6 M96 18 l4 6 l4 -6" />
    </svg>
  );
}

export function AirbrakeCard({
  latest,
  derived,
  mission,
  u,
  state,
}: {
  latest: TelemetryFrame | null;
  derived: Derived;
  mission: MissionInfo | null;
  u: UnitFmt;
  state: DataState;
}) {
  const d = latest?.data;
  const pct = d?.airbrake_deploy_pct ?? null;
  const target = targetApogeeM(mission);
  const livePred = d?.predicted_apogee_m ?? null;
  const pred = livePred ?? derived.lastPredApogeeM;
  const miss = apogeeMissM(latest, derived, mission);
  const alt = (m: number | null) => (m == null ? "—" : `${fmt(u.alt(m))} ${u.altUnit}`);
  const signed = (m: number) => `${m >= 0 ? "+" : "−"}${fmt(Math.abs(u.alt(m) ?? 0))} ${u.altUnit}`;

  const pill =
    !latest || (pct == null && !derived.hasAirbrakes)
      ? { cls: "off", text: "NOT IN PACKET" }
      : state === "stale"
        ? { cls: "warn", text: "STALE" }
        : pct == null
          ? { cls: "off", text: "NO DATA" }
          : pct > 0.5
            ? { cls: "info", text: "DEPLOYED" }
            : { cls: "ok", text: "STOWED" };

  return (
    <Card title="Airbrakes" icon={Icon.brake()} className="brake-card" right={<span className={`status-pill pill-${pill.cls}`}>{pill.text}</span>}>
      <div className="brake-top">
        <BrakeSketch pct={pct} />
        <div className="brake-meter">
          <div className="brake-pct">
            {pct == null ? (
              <span className="dim">No data</span>
            ) : (
              <>
                {fmt(pct)}
                <span className="kpi-unit"> %</span>
              </>
            )}
          </div>
          <div className="brake-bar" aria-hidden>
            <div style={{ width: `${pct ?? 0}%` }} />
          </div>
          <div className="dim small">deployed</div>
        </div>
      </div>
      <dl className="kv">
        <dt>Target apogee</dt>
        <dd>{alt(target)}</dd>
        <dt>{livePred != null ? "FC predicted apogee" : "FC predicted (last)"}</dt>
        <dd>
          {alt(pred)}
          {pred != null && target != null && <span className="dim"> ({signed(pred - target)})</span>}
        </dd>
        <dt>Max altitude</dt>
        <dd>{alt(derived.maxAltM)}</dd>
        <dt>Apogee vs target</dt>
        <dd className={miss == null ? "" : Math.abs(miss) <= 100 * FT ? "ok-text" : "warn-text"}>
          {miss == null ? <span className="dim">after apogee</span> : `${signed(miss)} (${fmt((miss / (target as number)) * 100, 1)}%)`}
        </dd>
      </dl>
      <div className="foot-note">The flight computer controls the airbrakes; this only shows what it reports. Fields proposed, confirm with avionics.</div>
    </Card>
  );
}
