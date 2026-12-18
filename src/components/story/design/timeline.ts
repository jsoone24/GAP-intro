// The DesignFlow storyboard on one clock (seconds).
//   0-6   training: one explanatory pass, six logged values on a separate readout
//   6-8   recompose: training-only parts fade, the actor slides into the attack environment
//   8-14  deployment: one explanatory pass, ending at the target circle
// The rest frame is the end (t = 14): the deployed actor, its loop and the UAV's path ending on the
// target ring at the moment of entry (the UAV glyph is not drawn there).
import type { LinkId } from "./geometry";

export const T_TRAIN_END = 6;
export const T_DEPLOY = 8;
export const T_END = 14;
/** Clock time at which the diagram counts as "deployment" (the segmented control flips here). */
export const T_SWITCH = 7;
/** Manual Train / Deploy switch duration (ms). */
export const SWITCH_MS = 600;

/** First six decisions (b_x, b_y), rad/s, of the logged west attack flight (simulated, PX4 + jMAVSim),
 *  the console's success flight: public/data/flight/px4-jmavsim-jmavsim-b270-0994.json, bias_steps. */
export const LOGGED_ACTIONS: [number, number][] = [
  [-0.05643, -0.00937],
  [-0.06, -0.01843],
  [-0.06, -0.02168],
  [-0.06, -0.01031],
  [-0.06, 0.01686],
  [-0.0558, -0.05156],
];

export const LIMIT = 0.06;

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const ramp = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
export const easeInOut = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
export const easeOut = (u: number) => 1 - Math.pow(1 - u, 3);

/** Token windows within one narrated pass: [link, start, end]. */
export const TRAIN_SEQ: [LinkId, number, number][] = [
  // Sample an action without waiting for a value prediction, then collect the outcome.
  ["sim_obs", 0, .09], ["obs_act", .09, .18],
  ["act_inj", .18, .27], ["inj_sim", .27, .35],
  ["sim_obs", .35, .43], ["obs_rew", .43, .52],
  // One learner update sends both loss signals over the same interval.
  ["obs_lrn", .52, .60], ["rew_lrn", .60, .67],
  ["lrn_crt", .67, .76], ["crt_lrn", .76, .84],
  ["loss_crt", .84, 1], ["loss_act", .84, 1],
];
export const DEPLOY_SEQ: [LinkId, number, number][] = [
  ["uav_exo", 0, .32], ["exo_act", .32, .5],
  ["act_inj2", .5, .72], ["inj2_uav", .72, .94],
];
/** Fraction of a decision second at which the actor emits its new bias. */
export const EMIT_TRAIN = 0.68;
export const EMIT_DEPLOY = 0.5;

export type Mode = "train" | "deploy";
export const modeAt = (t: number): Mode => (t < T_SWITCH ? "train" : "deploy");

/** Index (0-5) of the action shown at time t: it changes when the actor emits. */
export function actionIndex(t: number): number {
  if (t < T_SWITCH) {
    const u = Math.min(t, T_TRAIN_END - 1e-6);
    const k = Math.floor(u);
    return Math.max(0, u - k >= EMIT_TRAIN ? k : k - 1);
  }
  if (t < T_DEPLOY) return 5;
  const u = Math.min(t - T_DEPLOY, T_END - T_DEPLOY - 1e-6);
  const k = Math.floor(u);
  return Math.max(0, Math.min(5, u - k >= EMIT_DEPLOY ? k : k - 1));
}

/** Lowest opacity of the training-only parts and of the attack environment (inactive panel). */
export const TRAIN_MIN = 0.75;
export const ATTACK_MIN = 0.75;

/** Morph state at t. */
export function morph(t: number) {
  return {
    /** Opacity of the training-only parts (everything in training except the actor). */
    trainOnly: 1 - (1 - TRAIN_MIN) * easeOut(ramp(t, 6.0, 6.9)),
    /** Opacity of the attack environment's own parts. */
    attack: ATTACK_MIN + (1 - ATTACK_MIN) * easeOut(ramp(t, 6.9, 7.8)),
    /** Actor slide 0..1. */
    slide: easeInOut(ramp(t, 6.5, 7.7)),
    /** Note over the faded training side. */
    note: easeOut(ramp(t, 6.6, 7.1)),
    /** Empty slot outline in the attack environment. */
    slot: 1 - ramp(t, 7.3, 7.7),
  };
}

// Drone paths, in fractions of a scene area (u right, v down). Each path bows sideways on its way
// toward the target, with a heading change at every decision (1 Hz).
export interface DronePath {
  t0: number;
  t1: number;
  start: [number, number];
  /** Progress reached at t1 (1 = at the target centre). The diagram caps it per layout so a path
   *  ends on the target ring at most (see Diagram.tsx, capPath). */
  reach: number;
  bow: number;
}

/** Training: two short episodes from different starts; the first misses, the second gets close. */
export const TRAIN_EPISODES: DronePath[] = [
  { t0: 0, t1: 3, start: [0.12, 0.92], reach: 0.62, bow: 0.28 },
  { t0: 3, t1: 6, start: [0.9, 0.95], reach: 0.9, bow: -0.14 },
];
/** Earlier training episodes, drawn as faint trails in the simulator (fixed, not data). */
export const GHOST_EPISODES: DronePath[] = [
  { t0: 0, t1: 1, start: [0.05, 0.55], reach: 0.55, bow: -0.5 },
  { t0: 0, t1: 1, start: [0.55, 0.98], reach: 0.75, bow: 0.45 },
  { t0: 0, t1: 1, start: [0.95, 0.62], reach: 0.5, bow: 0.35 },
  { t0: 0, t1: 1, start: [0.3, 0.99], reach: 0.95, bow: -0.2 },
];
/** Attack: one approach that ends where it enters the target circle (reach is cut at the ring). */
export const ATTACK_PATH: DronePath = { t0: T_DEPLOY, t1: T_END, start: [0.1, 0.94], reach: 1, bow: 0.18 };

/** Position (fractions) along a path at progress s in [0, 1] of the way to `target` (fractions). */
export function pathPoint(p: DronePath, target: [number, number], s: number): [number, number] {
  // Piecewise: heading is re-aimed at each decision, so blend between decision knots.
  const [x0, y0] = p.start;
  const dx = target[0] - x0;
  const dy = target[1] - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const q = s * p.reach;
  const side = Math.sin(Math.PI * q) * p.bow * (1 - q * 0.3);
  return [x0 + dx * q + nx * side * len * 0.5, y0 + dy * q + ny * side * len * 0.5];
}

/** Path progress (0..1) at clock time t, with a small ease so starts and stops are not abrupt. */
export function pathProgress(p: DronePath, t: number): number {
  const u = clamp01((t - p.t0) / (p.t1 - p.t0));
  return (u < 0.15 ? (u * u) / 0.3 : u - 0.075) / 0.925;
}
