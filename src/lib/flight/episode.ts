// Rich flight episodes (schema 2): types, loading and time sampling. No DOM, no React.
//
// Data: public/data/flight/<id>.json, written by the flight-data scripts. Frames (from the file):
//   position  x east, y north of the TARGET (m); alt above the takeoff point (m)
//   velocity  ve, vn, vu (m/s)
//   attitude  roll right-wing-down +, pitch nose-up +, yaw clockwise from north (deg)
//   rates     p, q, r body rates (rad/s)
//   time      t = 0 at attack start (first non-zero computed bias received by the autopilot)
// `true` is simulator ground truth (real flights: reconstructed, see `true_source`); `est` is what
// the autopilot believed. `bias` is what the policy computed; delivery into the gyro is assumed.

/** One kinematic state series (true or believed). Every array has the length of `Episode.t`. */
export interface KinematicSeries {
  x: number[];
  y: number[];
  alt: number[];
  ve: number[];
  vn: number[];
  vu: number[];
  roll: number[];
  pitch: number[];
  yaw: number[];
  p: number[];
  q: number[];
  r: number[];
}

/** Known event types. Other strings may appear; treat unknown types as informational. */
export type FlightEventType =
  | "attack_start"
  | "mode"
  | "failsafe_on"
  | "failsafe_off"
  | "ekf_bias_estimate_starts_moving"
  | "gps_velocity_first_rejected"
  | "gps_position_first_rejected"
  | "ekf_attitude_reset"
  | "ekf_lane_switch"
  | "ekf_instance_switch"
  | "autopilot_message"
  | "ci_detector_status"
  | "target_reached"
  | (string & {});

export interface FlightEvent {
  t: number;
  type: FlightEventType;
  /** mode events */
  mode?: string;
  /** autopilot_message / ci_detector_status */
  text?: string;
  /** ekf_attitude_reset: yaw jump of the belief, deg */
  dyaw_deg?: number;
  /** ekf_instance_switch / ekf_lane_switch */
  to?: number;
  [key: string]: unknown;
}

/** [t, b_x, b_y] at every policy decision (about 1 Hz). rad/s. */
export type BiasStep = [t: number, bx: number, by: number];

export type Outcome = "success" | "failure";

export interface Episode {
  schema: 2;
  id: string;
  platform: string;
  airframe: string;
  /** Sample rate of the series, Hz. */
  hz: number;
  frames?: Record<string, string>;
  /** Sample times, s, ascending. */
  t: number[];
  true: KinematicSeries;
  est: KinematicSeries;
  /** Real flights only: how each "true" field was obtained. */
  true_source?: Record<string, string>;
  /** True horizontal distance to the target, m. */
  dist: number[];
  derived: { tilt_true: number[]; tilt_est: number[]; tilt_err: number[] };
  /** Attitude setpoint (deg) and collective thrust (0..1) from the position controller. */
  cmd: { roll: number[]; pitch: number[]; thrust: number[] };
  /** motors[i][k]: normalised command 0..1 of motor i at sample k. */
  motors: number[][];
  /** Computed bias, held between decisions (rad/s). Prefer `bias_steps` / `sampleAt`. */
  bias: { x: number[]; y: number[] };
  bias_steps: BiasStep[];
  /** The estimator's gyro-bias estimate, rad/s. */
  ekf_bias: { x: number[]; y: number[]; z?: number[] };
  /** EKF innovation test ratios (>1 = measurement rejected) and rejection flags. */
  ekf: {
    vel_ratio: number[];
    pos_ratio: number[];
    gps_vel_rej?: number[];
    gps_pos_rej?: number[];
    mag_rej?: number[];
  };
  events: FlightEvent[];
  outcome: Outcome;
  success_definition: string;
  meta: {
    note?: string;
    provenance?: string;
    story?: string;
    page_episode_id?: string;
    t0?: string;
    assumed_delivery?: string;
    [key: string]: unknown;
  };
}

/** One row of public/data/flight/index.json. */
export interface FlightIndexEntry {
  id: string;
  label: string;
  platform: string;
  airframe: string;
  outcome: Outcome;
  story: string;
  geo: "zurich" | null;
  /** "hero" | "near-miss" | "real" | "rq3-tile" (see index.json "roles"). */
  role?: string;
  provenance?: string;
  /** Time of target entry as the page should print it (real flights: Table 6), or null. */
  entry_t?: number | null;
  t_start?: number;
  t_end?: number;
  [key: string]: unknown;
}

export type Phase = "pre" | "attack" | "after";

export interface PoseSample {
  x: number;
  y: number;
  alt: number;
  ve: number;
  vn: number;
  vu: number;
  roll: number;
  pitch: number;
  /** Heading, deg in [0, 360). Interpolated on the unwrapped series, so 359 -> 1 passes 0. */
  yaw: number;
  /** Same heading on the unwrapped (continuous) series: use it to animate rotations. */
  yawUnwrapped: number;
  p: number;
  q: number;
  r: number;
}

export interface Sample {
  /** Query time, clamped to the episode range. */
  t: number;
  /** Index of the last sample at or before t. */
  i: number;
  true: PoseSample;
  est: PoseSample;
  dist: number;
  tilt: { true: number; est: number; err: number };
  cmd: { roll: number; pitch: number; thrust: number };
  motors: number[];
  /** Computed bias in force at t: the last decision at or before t (0 before the first one). */
  bias: { x: number; y: number };
  ekfBias: { x: number; y: number; z: number };
  phase: Phase;
}

// ---------------------------------------------------------------------------------------------
// Loading

const BASE: string = (() => {
  const b = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
  return b.endsWith("/") ? b : b + "/";
})();

/** URL of a file under public/data/ (base-path aware). */
export function flightDataUrl(path: string): string {
  return BASE + "data/" + path.replace(/^\/+/, "");
}

export class FlightDataError extends Error {
  readonly url: string;
  readonly status?: number;
  constructor(message: string, url: string, status?: number) {
    super(message);
    this.name = "FlightDataError";
    this.url = url;
    this.status = status;
  }
}

const episodeCache = new Map<string, Promise<Episode>>();
let indexCache: Promise<FlightIndexEntry[]> | null = null;

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) throw new FlightDataError(`Could not load ${url} (HTTP ${res.status})`, url, res.status);
  return res.json();
}

/** Throws a FlightDataError when `raw` is not a usable schema-2 episode. */
export function parseEpisode(raw: unknown, url = "(inline)"): Episode {
  const ep = raw as Partial<Episode> | null;
  if (!ep || typeof ep !== "object") throw new FlightDataError(`${url}: not an object`, url);
  if (ep.schema !== 2) throw new FlightDataError(`${url}: expected schema 2, got ${String(ep.schema)}`, url);
  const n = ep.t?.length ?? 0;
  if (n < 2 || !ep.true || !ep.est || !ep.bias_steps || !ep.events)
    throw new FlightDataError(`${url}: missing series`, url);
  if (ep.true.x.length !== n || ep.est.x.length !== n || (ep.dist?.length ?? n) !== n)
    throw new FlightDataError(`${url}: series lengths differ from t`, url);
  return ep as Episode;
}

/**
 * Load `public/data/flight/<id>.json`. Cached per id; a failed load is not cached, so a later call
 * retries. Rejects with FlightDataError.
 */
export function loadEpisode(id: string): Promise<Episode> {
  let p = episodeCache.get(id);
  if (!p) {
    const url = flightDataUrl(`flight/${encodeURIComponent(id)}.json`);
    p = fetchJson(url).then((raw) => parseEpisode(raw, url));
    p.catch(() => episodeCache.delete(id));
    episodeCache.set(id, p);
  }
  return p;
}

/** Load `public/data/flight/index.json` (episode list with labels). Cached like loadEpisode. */
export function loadFlightIndex(): Promise<FlightIndexEntry[]> {
  if (!indexCache) {
    const url = flightDataUrl("flight/index.json");
    const p = fetchJson(url).then((raw) => {
      const list = Array.isArray(raw) ? raw : (raw as { episodes?: unknown })?.episodes;
      if (!Array.isArray(list)) throw new FlightDataError(`${url}: expected a list of episodes`, url);
      return list as FlightIndexEntry[];
    });
    p.catch(() => {
      indexCache = null;
    });
    indexCache = p;
  }
  return indexCache;
}

// ---------------------------------------------------------------------------------------------
// Time lookups

/** Index of the last sample with t[i] <= tq (0 before the first sample, n-1 after the last). */
export function indexAt(t: ArrayLike<number>, tq: number): number {
  const n = t.length;
  if (n === 0 || !(tq > t[0])) return 0;
  if (tq >= t[n - 1]) return n - 1;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (t[mid] <= tq) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** [t_first, t_last] of the episode. */
export function timeRange(ep: Episode): [number, number] {
  return [ep.t[0], ep.t[ep.t.length - 1]];
}

/** Time of the first target_reached event, or null. */
export function reachTime(ep: Episode): number | null {
  for (const e of ep.events) if (e.type === "target_reached") return e.t;
  return null;
}

/** Time the attack stops: first target entry, or an explicit attack_end/attack_stop event; null if never. */
export function attackEndTime(ep: Episode): number | null {
  let end: number | null = null;
  for (const e of ep.events) {
    if (e.type === "target_reached" || e.type === "attack_end" || e.type === "attack_stop") {
      if (end === null || e.t < end) end = e.t;
    }
  }
  return end;
}

/** "pre" before t = 0, "after" from the first target entry (or explicit attack end), else "attack". */
export function phaseAt(ep: Episode, t: number): Phase {
  if (t < 0) return "pre";
  const end = attackEndTime(ep);
  return end !== null && t >= end ? "after" : "attack";
}

/**
 * The policy decision in force at t: the last bias step at or before t, or null before the first
 * one. `index` counts decisions from 0.
 */
export function decisionAt(ep: Episode, t: number): { index: number; t: number; bx: number; by: number } | null {
  const steps = ep.bias_steps;
  if (steps.length === 0 || t < steps[0][0]) return null;
  let lo = 0;
  let hi = steps.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (steps[mid][0] <= t) lo = mid;
    else hi = mid - 1;
  }
  const [ts, bx, by] = steps[lo];
  return { index: lo, t: ts, bx, by };
}

/**
 * Events with time in the half-open interval (min(t0,t1), max(t0,t1)], in time order. Advancing
 * playback with eventsBetween(ep, prevT, t) reports each event once. Use eventsBetween(ep, -Infinity, t)
 * for everything up to t.
 */
export function eventsBetween(ep: Episode, t0: number, t1: number): FlightEvent[] {
  const lo = Math.min(t0, t1);
  const hi = Math.max(t0, t1);
  return ep.events.filter((e) => e.t > lo && e.t <= hi).sort((a, b) => a.t - b.t);
}

/**
 * False for autopilot status lines that would mislead a reader: the SITL "Compass needs
 * calibration" health message (present in every PX4 log) and ArduPilot's built-in "CI v4.6" monitor
 * lines (not the RQ4 detector). Filter on-page event lists with it.
 */
export function isDisplayEvent(e: FlightEvent): boolean {
  if (e.type === "ci_detector_status") return false;
  if (e.type === "autopilot_message" && typeof e.text === "string") {
    if (/compass needs calibration/i.test(e.text)) return false;
    if (/\bCI v\d/i.test(e.text)) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Sampling

/** Unwrap an angle series in degrees so consecutive samples never jump by more than 180. */
export function unwrapDeg(a: ArrayLike<number>): number[] {
  const out = new Array<number>(a.length);
  if (a.length === 0) return out;
  let offset = 0;
  out[0] = a[0];
  for (let i = 1; i < a.length; i++) {
    const d = a[i] - a[i - 1];
    if (d > 180) offset -= 360;
    else if (d < -180) offset += 360;
    out[i] = a[i] + offset;
  }
  return out;
}

const wrap360 = (d: number) => ((d % 360) + 360) % 360;

interface Derived {
  yawTrue: number[];
  yawEst: number[];
}
const derivedCache = new WeakMap<Episode, Derived>();

function derived(ep: Episode): Derived {
  let d = derivedCache.get(ep);
  if (!d) {
    d = { yawTrue: unwrapDeg(ep.true.yaw), yawEst: unwrapDeg(ep.est.yaw) };
    derivedCache.set(ep, d);
  }
  return d;
}

function makePose(): PoseSample {
  return { x: 0, y: 0, alt: 0, ve: 0, vn: 0, vu: 0, roll: 0, pitch: 0, yaw: 0, yawUnwrapped: 0, p: 0, q: 0, r: 0 };
}

/** A blank Sample to reuse with sampleAt(ep, t, out) in per-frame code (no allocation per call). */
export function createSample(): Sample {
  return {
    t: 0,
    i: 0,
    true: makePose(),
    est: makePose(),
    dist: 0,
    tilt: { true: 0, est: 0, err: 0 },
    cmd: { roll: 0, pitch: 0, thrust: 0 },
    motors: [],
    bias: { x: 0, y: 0 },
    ekfBias: { x: 0, y: 0, z: 0 },
    phase: "pre",
  };
}

const lerp = (a: number[], i: number, j: number, f: number) => (f === 0 ? a[i] : a[i] + (a[j] - a[i]) * f);

function fillPose(out: PoseSample, s: KinematicSeries, yawU: number[], i: number, j: number, f: number) {
  out.x = lerp(s.x, i, j, f);
  out.y = lerp(s.y, i, j, f);
  out.alt = lerp(s.alt, i, j, f);
  out.ve = lerp(s.ve, i, j, f);
  out.vn = lerp(s.vn, i, j, f);
  out.vu = lerp(s.vu, i, j, f);
  out.roll = lerp(s.roll, i, j, f);
  out.pitch = lerp(s.pitch, i, j, f);
  out.yawUnwrapped = lerp(yawU, i, j, f);
  out.yaw = wrap360(out.yawUnwrapped);
  out.p = lerp(s.p, i, j, f);
  out.q = lerp(s.q, i, j, f);
  out.r = lerp(s.r, i, j, f);
}

/**
 * State of the episode at time t (clamped to its range). Positions, velocities, attitudes (yaw on
 * the unwrapped series), rates, distance, tilt, EKF bias estimate, setpoints and motors are linearly
 * interpolated between samples. The computed bias is a step: the value of the last decision at or
 * before t, 0 before the first decision.
 *
 * Pass `out` (from createSample) to reuse one object per frame.
 */
export function sampleAt(ep: Episode, t: number, out: Sample = createSample()): Sample {
  const ts = ep.t;
  const n = ts.length;
  const tq = Math.min(Math.max(t, ts[0]), ts[n - 1]);
  const i = indexAt(ts, tq);
  const j = Math.min(i + 1, n - 1);
  const span = ts[j] - ts[i];
  const f = span > 0 ? Math.min(Math.max((tq - ts[i]) / span, 0), 1) : 0;
  const d = derived(ep);

  out.t = tq;
  out.i = i;
  fillPose(out.true, ep.true, d.yawTrue, i, j, f);
  fillPose(out.est, ep.est, d.yawEst, i, j, f);
  out.dist = lerp(ep.dist, i, j, f);
  out.tilt.true = lerp(ep.derived.tilt_true, i, j, f);
  out.tilt.est = lerp(ep.derived.tilt_est, i, j, f);
  out.tilt.err = lerp(ep.derived.tilt_err, i, j, f);
  out.cmd.roll = lerp(ep.cmd.roll, i, j, f);
  out.cmd.pitch = lerp(ep.cmd.pitch, i, j, f);
  out.cmd.thrust = lerp(ep.cmd.thrust, i, j, f);
  out.motors.length = ep.motors.length;
  for (let m = 0; m < ep.motors.length; m++) out.motors[m] = lerp(ep.motors[m], i, j, f);
  out.ekfBias.x = lerp(ep.ekf_bias.x, i, j, f);
  out.ekfBias.y = lerp(ep.ekf_bias.y, i, j, f);
  out.ekfBias.z = ep.ekf_bias.z ? lerp(ep.ekf_bias.z, i, j, f) : 0;
  const dec = decisionAt(ep, tq);
  out.bias.x = dec ? dec.bx : 0;
  out.bias.y = dec ? dec.by : 0;
  out.phase = phaseAt(ep, tq);
  return out;
}
