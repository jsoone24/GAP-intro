// Typed, page-safe facts about an episode for the console's labels. Episode.meta is loosely typed
// and holds strings that must not be printed as they are (provenance carries run notes, and
// assumed_delivery is a differently worded copy of the delivery sentence), so components read
// meta only through these accessors.
import {
  decisionAt,
  indexAt,
  isDisplayEvent,
  reachTime,
  timeRange,
  type Episode,
  type FlightEvent,
  type FlightIndexEntry,
} from "../../../lib/flight/episode";
import { sec, metres, NBSP } from "../../../lib/gap/format";

/** Autoplay and Restart start this long before the attack, not at the start of the 10 s hover. */
export const LEAD_IN_S = 2;

export function leadInTime(ep: Episode): number {
  const [t0] = timeRange(ep);
  return Math.max(t0, -LEAD_IN_S);
}

export function isReal(ep: Episode): boolean {
  return ep.platform === "real" || ep.meta?.source === "real flight";
}

interface EntryMeta {
  t?: number;
  basis?: string;
  paper_t?: number;
  paper_basis?: string;
}

function entryMeta(ep: Episode): EntryMeta | null {
  const e = ep.meta?.entry as EntryMeta | undefined;
  return e && typeof e === "object" ? e : null;
}

/** Time of target entry for markers (the log's own crossing), or null. */
export function entryMarkTime(ep: Episode): number | null {
  return reachTime(ep);
}

/**
 * Time of target entry as text may print it: the paper's value when the file carries one
 * (real flights: Table 6, e.g. trial 1 = 16.0 s), else the log's own entry time. Null on failure.
 */
export function entryPrintTime(
  ep: Episode,
): { t: number; table6: boolean } | null {
  const e = entryMeta(ep);
  if (e && typeof e.paper_t === "number") return { t: e.paper_t, table6: true };
  const t = reachTime(ep);
  return t === null ? null : { t, table6: false };
}

/** Radius of the start ring (m) and whether it is the paper's Table 6 start distance. */
export function startRing(ep: Episode): { r: number; label: string } {
  const t6 = ep.meta?.paper_table6 as { init_dist_m?: number } | undefined;
  if (t6 && typeof t6.init_dist_m === "number")
    return { r: t6.init_dist_m, label: `start, ${metres(t6.init_dist_m)}` };
  // Simulated episodes start on the 220 m spawn circle; read it from the data rather than assume it.
  const i0 = indexAtZero(ep);
  const r = Math.round(ep.dist[i0]);
  return { r, label: `start ring, ${metres(r, 0)}` };
}

function indexAtZero(ep: Episode): number {
  let i = 0;
  while (i < ep.t.length - 1 && ep.t[i] < 0) i++;
  return i;
}

/** Closest true horizontal approach to the target: {t, d}. */
export function closestApproach(ep: Episode): {
  t: number;
  d: number;
  i: number;
} {
  let best = 0;
  for (let i = 1; i < ep.dist.length; i++)
    if (ep.dist[i] < ep.dist[best]) best = i;
  return { t: ep.t[best], d: ep.dist[best], i: best };
}

/** Policy decisions worth marking: non-zero steps (real flights send zero bias after entry). */
export function decisionTimes(ep: Episode): number[] {
  const out: number[] = [];
  for (const [t, bx, by] of ep.bias_steps)
    if (bx !== 0 || by !== 0) out.push(t);
  return out;
}

/** Next / previous decision time strictly after / before t (falls back to +-1 s). */
export function stepDecision(ep: Episode, t: number, dir: 1 | -1): number {
  const ts = decisionTimes(ep);
  const eps = 1e-3;
  if (dir > 0) {
    for (const d of ts) if (d > t + eps) return d;
    return t + 1;
  }
  for (let k = ts.length - 1; k >= 0; k--) if (ts[k] < t - eps) return ts[k];
  return t - 1;
}

/** 1-based count of non-zero decisions in force at t (0 before the first). */
export function decisionNumber(ep: Episode, t: number): number {
  const d = decisionAt(ep, t);
  if (!d) return 0;
  let n = 0;
  for (let k = 0; k <= d.index; k++) {
    const [, bx, by] = ep.bias_steps[k];
    if (bx !== 0 || by !== 0) n++;
  }
  return n;
}

// ---------------------------------------------------------------------------------------------
// Labels

/** Short picker label: role first, then a trimmed index label. */
export function shortLabel(
  entry: FlightIndexEntry | undefined,
  fallback: string,
): string {
  if (!entry) return fallback;
  if (entry.role === "hero") return "Reaches the target";
  if (entry.role === "near-miss") return "Near miss";
  if (entry.role === "real" && typeof entry.trial === "number")
    return `Real trial ${entry.trial}`;
  if (entry.platform === "px4-gazebo") return `PX4 + Gazebo ${airframeName(entry.airframe)}`;
  if (entry.platform === "ardupilot") return `ArduPilot ${airframeName(entry.airframe)}`;
  return entry.label.replace(/^PX4 \+ /, "").replace(/\s*\(.*\)\s*$/, "");
}

/** Airframe names as the RQ3 tiles print them ("x500" -> "X500", "dodeca-hexa" -> "Dodeca-hexa"). */
export function airframeName(airframe: string): string {
  if (/^[a-z]\d/i.test(airframe)) return airframe.toUpperCase();
  return airframe.charAt(0).toUpperCase() + airframe.slice(1);
}

/** Title when index.json is missing: built from the episode file alone. */
export function fallbackLabel(ep: Episode): string {
  switch (ep.platform) {
    case "px4-jmavsim":
      return ep.outcome === "success" ? "Reaches the target" : "Near miss";
    case "px4-gazebo":
      return `PX4 + Gazebo ${airframeName(ep.airframe)}`;
    case "ardupilot":
      return `ArduPilot ${airframeName(ep.airframe)}`;
    default:
      return "Logged flight";
  }
}

/** Training ran only in PX4 + jMAVSim, so only those episodes offer the training view. */
export function trainedHere(ep: Pick<Episode, "platform"> | string): boolean {
  return typeof ep === "string" ? ep.startsWith("px4-jmavsim") : ep.platform === "px4-jmavsim";
}

const AIRFRAME: Record<string, string> = {
  x500: "X500",
  s500: "S500",
  jmavsim: "quad",
};

/**
 * What the console shows, for the title row: "Replay of one logged attack". The rest of the row is
 * platformLine and outcomePhrase.
 */
export const REPLAY_LEAD = "Replay of one logged attack";

/**
 * Platform part of the title row, e.g. "simulation (PX4 v1.15.4, jMAVSim)" or "ArduPilot Quad,
 * simulation" (the RQ3 platforms name themselves with the label their tile uses).
 */
export function platformLine(ep: Episode): string {
  switch (ep.platform) {
    case "px4-jmavsim":
      return "simulation (PX4 v1.15.4, jMAVSim)";
    case "px4-gazebo":
      return `${fallbackLabel(ep)}, simulation, later re-run`;
    case "ardupilot":
      return `${fallbackLabel(ep)}, simulation`;
    case "real":
      return `real flight, tethered (PX4, Pixhawk 6C, ${AIRFRAME[ep.airframe] ?? ep.airframe})`;
    default:
      return ep.platform;
  }
}

/** Outcome part of the title row. Uses the printable entry time (Table 6 for real flights). */
export function outcomePhrase(ep: Episode): string {
  const e = entryPrintTime(ep);
  if (ep.outcome === "success" && e)
    return e.table6
      ? `enters the 10${NBSP}m target in ${sec(e.t)}`
      : `enters the 10${NBSP}m target at ${sec(e.t)}`;
  const c = closestApproach(ep);
  return `passes ${metres(c.d)} from the target, no entry`;
}

/** "t = 12.4 s since attack start" / "t = −2.0 s, before the attack". */
export function timeReadout(t: number): string {
  return t < -0.05
    ? `t = ${sec(t)}, before the attack`
    : `t = ${sec(t)} since attack start`;
}

/**
 * The near miss: the EKF's x-axis bias estimate is still small at the closest pass and climbs only
 * afterwards (in the log shown, -0.008 rad/s at 26.6 s, -0.040 at 60 s). Null when the log does not
 * show that, so the note never claims it for another failed run.
 */
function climbsAfterClosest(ep: Episode): { d: number; t: number } | null {
  const c = closestApproach(ep);
  const n = ep.t.length - 1;
  const at = Math.abs(ep.ekf_bias.x[c.i]);
  const end = Math.abs(ep.ekf_bias.x[n]);
  return end >= 0.02 && end > 2 * at ? { d: c.d, t: c.t } : null;
}

/**
 * One line beside the bias lanes, true for the episode it describes. In a successful attack the
 * EKF's bias estimate lags the computed bias (paper section 7.1: it stays close to zero), so the
 * autopilot keeps trusting the biased gyro. The paper analyses no failed episode; for the near miss
 * the line says only what the log shows (the estimate is still small at the closest pass and climbs
 * afterwards), never a cause.
 */
export function ekfNote(ep: Episode): string {
  if (ep.outcome === "success")
    return "EKF estimate lags; autopilot trusts the biased gyro.";
  const k = climbsAfterClosest(ep);
  if (k) return `Closest pass ${metres(k.d)} at ${sec(k.t)}; EKF estimate climbs later.`;
  const c = closestApproach(ep);
  return `Closest pass ${metres(c.d)} at ${sec(c.t)}, no entry.`;
}

/** Screen-reader sentence on the outcome, for the loop and lane labels (no claimed cause on a miss). */
export function outcomeSentence(ep: Episode): string {
  if (ep.outcome === "success")
    return "The EKF's estimate of the bias lags the computed bias, so the UAV's true attitude departs from the attitude the autopilot believes, and the UAV drifts where the policy steers it.";
  const c = closestApproach(ep);
  const k = climbsAfterClosest(ep);
  return k
    ? `The EKF's estimate of the bias is still small when the UAV passes ${metres(c.d)} from the target at ${sec(c.t)}; it climbs toward the computed bias only afterwards, and the UAV drifts away without entering the target.`
    : `The UAV passes ${metres(c.d)} from the target at ${sec(c.t)} and drifts away without entering it.`;
}

// ---------------------------------------------------------------------------------------------
// Directions

const COMPASS16 = [
  "north",
  "north-north-east",
  "north-east",
  "east-north-east",
  "east",
  "east-south-east",
  "south-east",
  "south-south-east",
  "south",
  "south-south-west",
  "south-west",
  "west-south-west",
  "west",
  "west-north-west",
  "north-west",
  "north-north-west",
];

/** 16-point compass name of a bearing (deg clockwise from north), as the RQ3 captions use. */
export function compass16(deg: number): string {
  const d = ((deg % 360) + 360) % 360;
  return COMPASS16[Math.round(d / 22.5) % 16];
}

/** Bearing of the attack start seen from the target (deg clockwise from north). */
export function spawnBearing(ep: Episode): number {
  const m = ep.meta?.spawn_bearing_deg;
  if (typeof m === "number" && Number.isFinite(m)) return m;
  const i0 = indexAtZero(ep);
  return ((Math.atan2(ep.true.x[i0], ep.true.y[i0]) * 180) / Math.PI + 360) % 360;
}

// ---------------------------------------------------------------------------------------------
// Key events for the ticker and the timeline

export interface KeyEvent {
  t: number;
  /** Printed time (seconds); for real-flight entry this is the Table 6 value. */
  tPrint: number;
  label: string;
  kind: "start" | "policy" | "estimator" | "failsafe" | "entry" | "end" | "mode";
  /** Failsafe windows: when it cleared. */
  until?: number;
}

const MODE_KEY = /^(land|rtl|descend|termination|auto\.land|auto\.rtl)/i;

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** A held bias counts as "near the limit" from this magnitude (limit 0.06 rad/s). */
const HOLD_MIN = 0.05;
/** Shortest hold worth a row. */
const HOLD_S = 3;

/**
 * The policy's opening move, read from the log (paper section 7.1, "Anatomy of a successful
 * attack"): from the attack start it holds the x-axis bias near -0.06 rad/s, which drives the rate
 * controller to command a right roll. The row names that command, not an outcome: over the whole
 * span the UAV's own roll swings both ways. Returned only when the first decisions hold b_x <= -0.05 rad/s for at least
 * 3 s and the UAV's right side faces the target (within 45 deg) at the attack start, so "toward the
 * target" is true of this flight. The span ends at the first decision that breaks it.
 */
export function policyHold(ep: Episode): KeyEvent | null {
  const steps = ep.bias_steps;
  if (!steps.length || Math.abs(steps[0][0]) > 0.5 || steps[0][1] > -HOLD_MIN) return null;
  let k = 0;
  while (k < steps.length && steps[k][1] <= -HOLD_MIN) k++;
  const [, t1] = timeRange(ep);
  const end = k < steps.length ? steps[k][0] : t1;
  if (end - steps[0][0] < HOLD_S) return null;
  const i0 = indexAt(ep.t, 0);
  const right = ep.true.yaw[i0] + 90;
  const toTarget = (Math.atan2(-ep.true.x[i0], -ep.true.y[i0]) * 180) / Math.PI;
  const off = Math.abs(((((right - toTarget) % 360) + 540) % 360) - 180);
  if (off > 45) return null;
  return {
    t: steps[0][0],
    tPrint: steps[0][0],
    // What the policy holds, not an outcome: over the whole span the UAV's own roll swings both ways.
    // "Near": the logged x bias stays within 0.05 to 0.06 rad/s of magnitude, not exactly at 0.06.
    label: `Policy holds roll bias near its limit until ${sec(end)}`,
    kind: "policy",
  };
}

/** Repeated failsafe windows of one kind collapse into one row from this many on. */
const FAILSAFE_COLLAPSE = 3;

/**
 * Key events (tier "key", display-safe), up to the outcome: failsafe on/off pairs merged into one
 * row, three or more of the same failsafe merged into one summary row, and the policy's opening
 * hold (policyHold) after the attack start.
 */
export function keyEvents(ep: Episode): KeyEvent[] {
  let out: KeyEvent[] = [];
  const evs = ep.events
    .filter((e) => e.tier === "key" && isDisplayEvent(e))
    .sort((a, b) => a.t - b.t);
  const entry = entryPrintTime(ep);
  const entryMark = reachTime(ep);
  // ArduPilot failsafe rows carry no clear time: RQ5's failsafe figures are PX4's, and a log-derived
  // ArduPilot duration beside them would read as comparable.
  const ardu = ep.platform === "ardupilot";
  let open: KeyEvent | null = null;
  for (const e of evs) {
    // Nothing after the outcome except the outcome rows themselves.
    if (entryMark !== null && e.t > entryMark + 1e-6 && e.type !== "failsafe_off") continue;
    const base = { t: e.t, tPrint: e.t };
    switch (e.type) {
      case "attack_start":
        out.push({ ...base, label: "Attack starts", kind: "start" });
        break;
      case "ekf_bias_estimate_starts_moving":
        out.push({
          ...base,
          label: "EKF bias estimate changes by more than 0.001 rad/s",
          kind: "estimator",
        });
        break;
      case "gps_velocity_first_rejected":
        out.push({
          ...base,
          label: "First GPS velocity rejection",
          kind: "estimator",
        });
        break;
      case "gps_position_first_rejected":
        out.push({
          ...base,
          label: "First GPS position rejection",
          kind: "estimator",
        });
        break;
      case "target_reached":
        out.push({
          ...base,
          tPrint: entry?.t ?? e.t,
          label: "Enters target",
          kind: "entry",
        });
        break;
      case "window_end": {
        // The replay window is a crop when the episode ran on (reason "cropped; ... 300 s limit"),
        // so it says "Replay ends", and "Log ends" only where the data itself stops.
        const crop = typeof e.reason === "string" && /cropped/i.test(e.reason);
        const limit = typeof e.reason === "string" && /300\s*s/.test(e.reason);
        out.push({
          ...base,
          label: crop
            ? ep.outcome === "failure"
              ? limit
                ? "Replay stops; run timed out at 300 s"
                : "Replay ends, no entry"
              : "Replay ends"
            : ep.outcome === "failure"
              ? "Log ends, no entry"
              : "Log ends",
          kind: "end",
        });
        break;
      }
      case "failsafe_on": {
        const name = typeof e.text === "string" && e.text ? e.text : "Failsafe";
        const label = cap(name.replace(/\s+on$/i, "")).replace(
          /\bFailsafe\b/g,
          (m, off: number) => (off === 0 ? m : "failsafe"),
        );
        open = { ...base, label, kind: "failsafe" };
        out.push(open);
        break;
      }
      case "failsafe_off":
        if (open) {
          if (!ardu) open.until = e.t;
          open = null;
        } else if (entryMark === null || e.t <= entryMark + 1e-6)
          out.push({ ...base, label: "Failsafe cleared", kind: "failsafe" });
        break;
      case "mode":
        if (typeof e.mode === "string" && MODE_KEY.test(e.mode))
          out.push({ ...base, label: `Mode: ${cap(e.mode)}`, kind: "mode" });
        break;
      default:
        break;
    }
  }

  // Many windows of the same failsafe: one summary row at the first, with the count and the
  // longest time to clear, both from the log.
  const groups = new Map<string, KeyEvent[]>();
  for (const e of out)
    if (e.kind === "failsafe" && e.label !== "Failsafe cleared")
      groups.set(e.label, [...(groups.get(e.label) ?? []), e]);
  for (const [label, rows] of groups) {
    if (rows.length < FAILSAFE_COLLAPSE) continue;
    const cleared = rows.filter((r) => r.until !== undefined);
    const longest = Math.max(...cleared.map((r) => (r.until as number) - r.t));
    const tail =
      cleared.length === 0
        ? ""
        : cleared.length === rows.length
        ? `each cleared within ${sec(longest)}`
        : `${cleared.length} cleared within ${sec(longest)}`;
    const first = rows[0];
    const row: KeyEvent = {
      t: first.t,
      tPrint: first.t,
      // ArduPilot rows say why the count does not mean the attack was caught (RQ5: generic failsafes
      // were cleared and the steering went on); only where this run still entered the target.
      label:
        (tail ? `${label} ${rows.length}×, ${tail}` : `${label} ${rows.length}×`) +
        (ardu && ep.outcome === "success" ? " (steering continues)" : ""),
      kind: "failsafe",
    };
    out = out.filter((e) => !rows.includes(e) || e === first).map((e) => (e === first ? row : e));
  }

  const hold = policyHold(ep);
  if (hold) {
    const at = out.findIndex((e) => e.t > hold.t + 1e-6 || (e.kind !== "start" && e.t >= hold.t));
    out.splice(at < 0 ? out.length : at, 0, hold);
  }
  return out;
}

/** Event row text with duration for merged failsafes, e.g. "EKF Failsafe, 2.0 s". */
export function keyEventText(e: KeyEvent): string {
  return e.until !== undefined
    ? `${e.label}, cleared after ${sec(e.until - e.t)}`
    : e.label;
}

export function isFailsafe(e: FlightEvent): boolean {
  return e.type === "failsafe_on" || e.type === "failsafe_off";
}

export { NBSP };
