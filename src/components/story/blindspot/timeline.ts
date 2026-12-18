// BlindSpot timeline (wall-clock seconds of the explanation) and the per-frame paint.
//
//   0.0 - 4.0   step 1  How it flies: pulses on the fast path (every gyro sample) and the slow path
//                       (GPS fixes into the EKF; the bias estimate published once a second)
//   4.0 - 9.4   step 2  The attacker's bias appears; an orange marker runs down the dashed (assumed)
//                       link, joins the gyro reading at JOIN, then (slowed down for reading) passes
//                       the subtraction, the rate controller and the motors. It leaves the motors at
//                       ONSET, and the step ends on the drone's first twitch.
//   9.4 - END   step 3  Biased (orange) samples keep reaching the motors; the drone rolls and drifts
//                       as in the preliminary study; the EKF estimate barely moves, first at 2.464 s
//
// From ONSET, one wall second is one simulated second (the drone's motion is in real time).
import type { Geo } from "./geometry";
import { along, fastSpan } from "./geometry";
import { chartScales, BRANCH_POOL, FAST_POOL, GPS_POOL, TEAL_POOL } from "./Drawing";
import { DETECT_S, SIM_END, driftM, rollDeg } from "./data";

/** The attacker's marker travels the dashed (assumed) link. */
export const HANDOFF = [5.0, 6.6];
/** The bias joins the gyro reading. */
export const JOIN = HANDOFF[1];
/** The marker leaves the IMU on the fast path. */
const RUN = JOIN + 0.1;
/** The first biased sample leaves the motors: simulated time 0. */
export const ONSET = 8.6;
export const END = ONSET + SIM_END; // 17.6
export const STEP_START = [0, 4, ONSET + 0.8];
/** Frame each step button shows when selected while paused. */
export const STEP_REST = [2.6, STEP_START[2] - 0.05, END];

const FAST_EVERY = 0.085;
const FAST_DUR = 0.9;
const GPS_EVERY = 0.34;
const GPS_DUR = 0.45;
const TEAL_EVERY = 1;
const TEAL_PHASE = 0.5;
const TEAL_DUR = 0.7;

export const stepAt = (t: number) => (t < STEP_START[1] ? 0 : t < STEP_START[2] ? 1 : 2);
export const simT = (t: number) => t - ONSET;

export type Els = Record<string, SVGElement | null>;

function setOpacity(el: SVGElement | null | undefined, o: number) {
  if (!el) return;
  const v = String(o);
  if (el.style.opacity !== v) el.style.opacity = v;
}

function place(el: SVGElement | null | undefined, x: number, y: number, show: boolean) {
  if (!el) return;
  if (show) {
    el.setAttribute("cx", x.toFixed(1));
    el.setAttribute("cy", y.toFixed(1));
  }
  const v = show ? "visible" : "hidden";
  if (el.style.visibility !== v) el.style.visibility = v;
}

/** Pulses spawned every `every` s (phase `phase`), each travelling for `dur` s; newest first. */
function live(t: number, every: number, phase: number, dur: number, n: number): number[] {
  const out: number[] = [];
  let k = Math.floor((t - phase) / every);
  while (out.length < n) {
    const s = phase + k * every;
    if (s < 0) break;
    if (t - s > dur) break;
    out.push(s);
    k--;
  }
  return out;
}

export function paint(g: Geo, els: Els, t: number) {
  const st = simT(t);
  const step = stepAt(t);

  // fast path: every sample reaches the motors; after the onset each sample carries the bias
  const fast = live(t, FAST_EVERY, 0, FAST_DUR, FAST_POOL);
  for (let i = 0; i < FAST_POOL; i++) {
    const el = els["fast" + i];
    const s = fast[i];
    if (s === undefined) {
      place(el, 0, 0, false);
      continue;
    }
    // samples taken while the marker runs (slowed down) are left out, so the marker leads them
    const held = s >= JOIN && s < ONSET;
    const [x, y] = along(g.fast, (t - s) / FAST_DUR);
    place(el, x, y, !held);
    el?.setAttribute("data-biased", s >= JOIN ? "1" : "0");
  }
  const branch = t >= END ? [] : live(t, 0.22, 0.05, 0.55, BRANCH_POOL);
  for (let i = 0; i < BRANCH_POOL; i++) {
    const s = branch[i];
    const [x, y] = s === undefined ? [0, 0] : along(g.branch, (t - s) / 0.55);
    const el = els["branch" + i];
    place(el, x, y, s !== undefined);
    el?.setAttribute("data-biased", s !== undefined && s >= JOIN ? "1" : "0");
  }
  // at the very end only the (biased) fast samples stay, frozen on the path
  const gps = t >= END ? [] : live(t, GPS_EVERY, 0.1, GPS_DUR, GPS_POOL);
  for (let i = 0; i < GPS_POOL; i++) {
    const s = gps[i];
    const [x, y] = s === undefined ? [0, 0] : along(g.gpsPath, (t - s) / GPS_DUR);
    place(els["gps" + i], x, y, s !== undefined);
  }
  const teal = t >= END ? [] : live(t, TEAL_EVERY, TEAL_PHASE, TEAL_DUR, TEAL_POOL);
  for (let i = 0; i < TEAL_POOL; i++) {
    const s = teal[i];
    const [x, y] = s === undefined ? [0, 0] : along(g.teal, (t - s) / TEAL_DUR);
    place(els["teal" + i], x, y, s !== undefined);
  }

  // the attacker's bias, its assumed delivery, and the first biased sample
  setOpacity(els.attacker, step >= 1 ? 1 : 0);
  setOpacity(els.noAttack, step === 0 ? 1 : 0);
  const [, motorsEnd] = fastSpan(g, g.motors);
  const [rateIn] = fastSpan(g, g.rate);
  const [motorsIn] = fastSpan(g, g.motors);
  let mf = -1; // marker position along the fast path (fraction), once it runs
  if (t >= HANDOFF[0] && t < JOIN) {
    const [hx, hy] = along(g.dashed, (t - HANDOFF[0]) / (JOIN - HANDOFF[0]));
    place(els.marker, hx, hy, true);
  } else if (t >= RUN && t < STEP_START[2]) {
    mf = ((t - RUN) / (ONSET - RUN)) * motorsEnd;
    const [mx, my] = along(g.fast, mf);
    place(els.marker, mx, my, mf < 1);
  } else place(els.marker, 0, 0, false);
  const biased = t >= JOIN;
  setOpacity(els.biasText, biased ? 1 : 0);
  setOpacity(els.biasSwatch, biased ? 1 : 0);

  // the controller reacts as soon as the biased sample reaches it
  const atRate = step === 2 || (mf >= rateIn && step === 1);
  setOpacity(els.rateNote, atRate ? 1 : 0);
  els.rateBox?.setAttribute("data-hl", atRate ? "1" : "0");
  els.motorsBox?.setAttribute("data-hl", step === 1 && mf >= motorsIn ? "1" : "0");

  // the drone (preliminary-study mean: roll and distance from the start, drawn as sideways drift)
  const sc = g.scene;
  const roll = rollDeg(st);
  const dx = -driftM(st) * sc.pxPerM;
  els.drone?.setAttribute("transform", `translate(${(sc.droneX + dx).toFixed(1)} ${sc.droneY}) rotate(${roll.toFixed(2)})`);
  const done = st >= SIM_END - 0.05;
  setOpacity(els.roll, done ? 1 : 0);
  if (els.roll) els.roll.setAttribute("x", (sc.droneX + dx).toFixed(1));
  setOpacity(els.start, st > 2 ? 1 : 0);

  // the chart: drawn up to the current simulated time
  const { sx } = chartScales(g);
  const c = g.chart;
  const cut = Math.min(Math.max(st, 0), SIM_END);
  els.clip?.setAttribute("width", String(st <= 0 ? 0 : sx(cut) - c.x + 2));
  setOpacity(els.detect, st >= DETECT_S ? 1 : 0);
  const cx = sx(cut);
  els.cursor?.setAttribute("d", `M${cx.toFixed(1)} ${c.y - 4}V${c.y + c.h}`);
  setOpacity(els.cursor, st > 0 && st < SIM_END - 0.05 ? 1 : 0);
  setOpacity(els.noBias, st <= 0 ? 1 : 0);
}
