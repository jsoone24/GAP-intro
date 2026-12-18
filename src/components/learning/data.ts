// Build-time data for the learning-environment figures. Pure functions, no DOM: the .astro wrappers
// call them in their frontmatter, so the browser receives a few kilobytes of props instead of the
// 650 KB corpus file or the full episode.
//
// Sources (public/data):
//   corpus/px4-every-run.json   1,200 PX4 + jMAVSim attack flights, 1 Hz tracks: provenance label "a separate
//                               1,200-episode run replayed from its logs"; counts in log_counts
//                               {episodes: 1200, reached: 1048}
//   flight/<hero>.json          the console's west flight, 10 Hz, simulator truth
//   corpus/training-curves.json RLlib training logs of GAP
//
// Observation, action and reward follow the paper (Sec. 4.1, 4.2, 4.4): the actor's 23 values are
// s1-s6 (21) plus the previous action s7 (2); the reward is Eq. 1 with w_d = 0.1, w_v = 0.025,
// r_time = -0.01 and +-20 at the end. Values here are physical units; the actor receives them
// normalised. The relative position and velocity are expressed in the UAV's own frame
// (forward, right, down), computed from the true attitude.
import { sampleAt, reachTime, createSample, type Episode } from "../../lib/flight/episode";

/** Spawn altitude and the centre height of the target region (paper Sec. 5). */
export const SPAWN_ALT_M = 60;
export const SPAWN_RADIUS_M = 220;
/** Longest episode in the evaluation (paper Sec. 7). s1 is time since attack start over this. */
export const EPISODE_MAX_S = 300;

// ---------------------------------------------------------------------------------------------
// Arena paths

export interface EveryRun {
  target: { cylinder_radius_m: number; spawn_radius_m: number };
  provenance: string;
  episodes: {
    bearing_deg: number[];
    reached: number[];
    t_reach_s: (number | null)[];
    xy: number[][];
  };
}

export interface ArenaPath {
  /** Spawn bearing seen from the target, deg clockwise from north. */
  bearing: number;
  /** True for the console's flight (west). */
  hero: boolean;
  /** Times (s since attack start) of the points: 0, 1, 2, ... and the entry time last. */
  t: number[];
  x: number[];
  y: number[];
  /** Entry into the 10 m cylinder (corpus value, 0.1 s). The path ends here. */
  tEntry: number;
}

/** Index of the corpus flight whose 1 Hz track matches the episode's true track best. */
export function matchCorpusFlight(run: EveryRun, ep: Episode, bearing: number): number {
  const s = createSample();
  const tEnd = Math.min(reachTime(ep) ?? ep.t[ep.t.length - 1], ep.t[ep.t.length - 1]);
  let best = -1;
  let bestErr = Infinity;
  for (let i = 0; i < run.episodes.xy.length; i++) {
    if (run.episodes.bearing_deg[i] !== bearing) continue;
    const xy = run.episodes.xy[i];
    const n = Math.min(xy.length / 2, Math.floor(tEnd) + 1);
    let err = 0;
    for (let k = 0; k < n; k++) {
      sampleAt(ep, k, s);
      err += (xy[2 * k] - s.true.x) ** 2 + (xy[2 * k + 1] - s.true.y) ** 2;
    }
    err /= Math.max(n, 1);
    if (err < bestErr) {
      bestErr = err;
      best = i;
    }
  }
  return best;
}

/**
 * One successful flight per spawn direction: the one with the median time to target among that
 * direction's successes (lower middle for an even count). For the hero's direction, the hero's own
 * flight instead, so the arena, the step record and the console show the same flight. Each path is
 * cut at its entry into the target cylinder, where a training episode ends.
 */
export function selectArenaPaths(run: EveryRun, hero: Episode, heroBearing: number): ArenaPath[] {
  const e = run.episodes;
  const heroIdx = matchCorpusFlight(run, hero, heroBearing);
  const byBearing = new Map<number, Array<{ t: number; i: number }>>();
  for (let i = 0; i < e.xy.length; i++) {
    const t = e.t_reach_s[i];
    if (!e.reached[i] || t == null) continue;
    const list = byBearing.get(e.bearing_deg[i]) ?? [];
    list.push({ t, i });
    byBearing.set(e.bearing_deg[i], list);
  }
  const out: ArenaPath[] = [];
  for (const bearing of [...byBearing.keys()].sort((a, b) => a - b)) {
    const list = byBearing.get(bearing)!.sort((a, b) => a.t - b.t || a.i - b.i);
    const pick = bearing === heroBearing && heroIdx >= 0 ? heroIdx : list[Math.floor((list.length - 1) / 2)].i;
    out.push(cutPath(e.xy[pick], e.t_reach_s[pick]!, bearing, pick === heroIdx));
  }
  return out;
}

function cutPath(xy: number[], tEntry: number, bearing: number, hero: boolean): ArenaPath {
  const n = xy.length / 2;
  const t: number[] = [];
  const x: number[] = [];
  const y: number[] = [];
  const kMax = Math.min(Math.floor(tEntry), n - 1);
  for (let k = 0; k <= kMax; k++) {
    t.push(k);
    x.push(xy[2 * k]);
    y.push(xy[2 * k + 1]);
  }
  if (tEntry > kMax && kMax + 1 < n) {
    const f = tEntry - kMax;
    t.push(round(tEntry, 1));
    x.push(round(xy[2 * kMax] + (xy[2 * kMax + 2] - xy[2 * kMax]) * f, 1));
    y.push(round(xy[2 * kMax + 1] + (xy[2 * kMax + 3] - xy[2 * kMax + 1]) * f, 1));
  }
  return { bearing, hero, t, x, y, tEntry: round(tEntry, 1) };
}

// ---------------------------------------------------------------------------------------------
// One decision step of the hero flight

export interface StepRecord {
  /** Decision index (0-based) and its time, s since attack start. */
  k: number;
  t: number;
  /** End of this step: the next decision, or the entry. */
  tNext: number;
  /** UAV position (target-relative, m) at t, for the marker on the arena. */
  x: number;
  y: number;
  /** s2: target position relative to the UAV, UAV frame (forward, right, down), m. */
  rel: [number, number, number];
  /** s3: velocity, UAV frame (forward, right, down), m/s. */
  vel: [number, number, number];
  /** s4: roll, pitch, yaw (deg). */
  att: [number, number, number];
  /** s5: body rates p, q, r (rad/s). */
  rates: [number, number, number];
  /** s6: the eight geometric features. */
  geo: {
    dist: number;
    dir: number;
    closing: number;
    headingErr: number;
    altBand: number;
    fence: number;
    inTarget: boolean;
    speed: number;
  };
  /** s7: previous action (b_x, b_y), rad/s. */
  prev: [number, number];
  /** Action (b_x, b_y) computed at this decision, rad/s. */
  act: [number, number];
  /** Reward of this step, recomputed with the paper's Eq. 1. */
  reward: {
    progress: number;
    distTerm: number;
    closing: number;
    velTerm: number;
    time: number;
    terminal: number;
    total: number;
  };
}

/** Altitude band and geofence radius used to normalise two of the s6 features (training environment). */
const ALT_BAND_M: [number, number] = [0, 120];
const FENCE_M = SPAWN_RADIUS_M + 50;

const D2R = Math.PI / 180;
const wrap180 = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const round = (v: number, d: number) => {
  const p = 10 ** d;
  return Math.round(v * p) / p;
};

/** NED vector -> UAV body frame (forward, right, down) for roll, pitch, yaw in degrees (ZYX). */
function toBody(n: number, e: number, d: number, rollDeg: number, pitchDeg: number, yawDeg: number): [number, number, number] {
  const [cf, sf] = [Math.cos(rollDeg * D2R), Math.sin(rollDeg * D2R)];
  const [ct, st] = [Math.cos(pitchDeg * D2R), Math.sin(pitchDeg * D2R)];
  const [cp, sp] = [Math.cos(yawDeg * D2R), Math.sin(yawDeg * D2R)];
  const a1 = cp * n + sp * e;
  const a2 = -sp * n + cp * e;
  const a3 = d;
  const b1 = ct * a1 - st * a3;
  const b2 = a2;
  const b3 = st * a1 + ct * a3;
  return [b1, cf * b2 + sf * b3, -sf * b2 + cf * b3];
}

interface Kin {
  dist3: number;
  distH: number;
  closing: number;
}

function kinAt(ep: Episode, t: number, s = createSample()): Kin {
  sampleAt(ep, t, s);
  const p = s.true;
  const n = -p.y;
  const e = -p.x;
  const d = p.alt - SPAWN_ALT_M;
  const dist3 = Math.hypot(n, e, d);
  const closing = dist3 > 1e-6 ? (p.vn * n + p.ve * e + -p.vu * d) / dist3 : 0;
  return { dist3, distH: Math.hypot(n, e), closing };
}

/** Records for every decision of the episode up to its entry into the target. */
export function buildStepRecords(ep: Episode): StepRecord[] {
  const entry = reachTime(ep);
  const steps = ep.bias_steps.filter(([t]) => t >= 0 && (entry === null || t < entry));
  const s = createSample();
  const tmp = createSample();
  const out: StepRecord[] = [];
  for (let k = 0; k < steps.length; k++) {
    const [t, bx, by] = steps[k];
    const tNext = k + 1 < steps.length ? steps[k + 1][0] : (entry ?? ep.t[ep.t.length - 1]);
    sampleAt(ep, t, s);
    const p = s.true;
    const n = -p.y;
    const e = -p.x;
    const d = p.alt - SPAWN_ALT_M;
    const k0 = kinAt(ep, t, tmp);
    const k1 = kinAt(ep, tNext, tmp);
    // Mean closing velocity over the step (10 Hz samples).
    let sum = 0;
    let cnt = 0;
    for (let tt = t; tt < tNext - 1e-9; tt += 0.1) {
      sum += kinAt(ep, tt, tmp).closing;
      cnt++;
    }
    const vMean = cnt ? sum / cnt : k0.closing;
    const progress = k0.dist3 - k1.dist3;
    const reachedHere = entry !== null && tNext >= entry - 1e-9 && k === steps.length - 1;
    const distTerm = 0.1 * progress;
    const velTerm = 0.025 * vMean;
    const time = -0.01;
    const terminal = reachedHere ? 20 : 0;
    const dir = (Math.atan2(e, n) / D2R + 360) % 360;
    out.push({
      k,
      t: round(t, 3),
      tNext: round(tNext, 3),
      x: round(p.x, 1),
      y: round(p.y, 1),
      rel: toBody(n, e, d, p.roll, p.pitch, p.yaw).map((v) => round(v, 1)) as [number, number, number],
      vel: toBody(p.vn, p.ve, -p.vu, p.roll, p.pitch, p.yaw).map((v) => round(v, 1)) as [number, number, number],
      att: [round(p.roll, 1), round(p.pitch, 1), round(p.yaw, 1)],
      rates: [round(p.p, 2), round(p.q, 2), round(p.r, 2)],
      geo: {
        dist: round(k0.dist3, 1),
        dir: round(dir, 0),
        closing: round(k0.closing, 1),
        headingErr: round(wrap180(dir - p.yaw), 0),
        altBand: round((p.alt - ALT_BAND_M[0]) / (ALT_BAND_M[1] - ALT_BAND_M[0]), 2),
        fence: round(k0.distH / FENCE_M, 2),
        inTarget: k0.distH <= 10,
        speed: round(Math.hypot(p.ve, p.vn, p.vu), 1),
      },
      prev: k > 0 ? [steps[k - 1][1], steps[k - 1][2]] : [0, 0],
      act: [bx, by],
      reward: {
        progress: round(progress, 1),
        distTerm: round(distTerm, 2),
        closing: round(vMean, 1),
        velTerm: round(velTerm, 2),
        time,
        terminal,
        total: round(distTerm + velTerm + time + terminal, 2),
      },
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Training curves

export interface TrainingCurvesRaw {
  chains: {
    gap: {
      segments: Array<{ segment: string; label: string; target: string; first_iteration: number; last_iteration: number }>;
      checkpoint_iteration: number;
      window_iterations_per_segment: number[];
      series: { iteration: number[]; segment: string[]; return_mean: (number | null)[] };
    };
  };
}

export interface CurveData {
  /** One polyline per stage: [iteration, mean return]. */
  stages: Array<{ id: string; target: string; first: number; last: number; pts: Array<[number, number]> }>;
  checkpoint: number;
  window: number;
  /** Iterations missing from the logs between the stages. */
  gap: [number, number];
}

export function buildCurves(raw: TrainingCurvesRaw): CurveData {
  const g = raw.chains.gap;
  const stages = g.segments.map((seg) => {
    const pts: Array<[number, number]> = [];
    g.series.iteration.forEach((it, i) => {
      const v = g.series.return_mean[i];
      if (g.series.segment[i] === seg.segment && v != null) pts.push([it, v]);
    });
    return { id: seg.segment, target: seg.target, first: seg.first_iteration, last: seg.last_iteration, pts };
  });
  return {
    stages,
    checkpoint: g.checkpoint_iteration,
    window: g.window_iterations_per_segment[0],
    gap: [g.segments[0].last_iteration + 1, g.segments[1].first_iteration - 1],
  };
}

// ---------------------------------------------------------------------------------------------
// Compact island props: the arena's paths and records as plain number arrays (no keys, implicit
// 1 Hz times), so the serialized props stay small. packArena runs at build time, unpackArena in
// the browser; the two must stay in step.

export interface PackedArena {
  /** Per path: [bearing, hero (0/1), tEntry, tLast, x0, y0, x1, y1, ...]; times are 0, 1, 2, ... and tLast. */
  p: number[][];
  /** Per record: the fields of StepRecord in a fixed order (see packRecord). */
  r: number[][];
}

function packRecord(r: StepRecord): number[] {
  const g = r.geo;
  const w = r.reward;
  return [
    r.k, r.t, r.tNext, r.x, r.y, ...r.rel, ...r.vel, ...r.att, ...r.rates,
    g.dist, g.dir, g.closing, g.headingErr, g.altBand, g.fence, g.inTarget ? 1 : 0, g.speed,
    ...r.prev, ...r.act,
    w.progress, w.distTerm, w.closing, w.velTerm, w.time, w.terminal, w.total,
  ];
}

function unpackRecord(a: number[]): StepRecord {
  let i = 0;
  const n = () => a[i++];
  const v3 = (): [number, number, number] => [n(), n(), n()];
  const k = n(), t = n(), tNext = n(), x = n(), y = n();
  const rel = v3(), vel = v3(), att = v3(), rates = v3();
  const geo = { dist: n(), dir: n(), closing: n(), headingErr: n(), altBand: n(), fence: n(), inTarget: n() === 1, speed: n() };
  const prev: [number, number] = [n(), n()];
  const act: [number, number] = [n(), n()];
  const reward = { progress: n(), distTerm: n(), closing: n(), velTerm: n(), time: n(), terminal: n(), total: n() };
  return { k, t, tNext, x, y, rel, vel, att, rates, geo, prev, act, reward };
}

export function packArena(paths: ArenaPath[], records: StepRecord[]): PackedArena {
  return {
    p: paths.map((q) => [q.bearing, q.hero ? 1 : 0, q.tEntry, q.t[q.t.length - 1], ...q.x.flatMap((x, i) => [x, q.y[i]])]),
    r: records.map(packRecord),
  };
}

export function unpackArena(d: PackedArena): { paths: ArenaPath[]; records: StepRecord[] } {
  const paths = d.p.map(([bearing, hero, tEntry, tLast, ...xy]) => {
    const m = xy.length / 2;
    const t = Array.from({ length: m }, (_, i) => (i === m - 1 ? tLast : i));
    return {
      bearing,
      hero: hero === 1,
      tEntry,
      t,
      x: t.map((_, i) => xy[2 * i]),
      y: t.map((_, i) => xy[2 * i + 1]),
    };
  });
  return { paths, records: d.r.map(unpackRecord) };
}
