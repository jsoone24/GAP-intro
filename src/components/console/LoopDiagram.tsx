// The attack loop, live from the console's clock.
//
// The top row holds one observation per decision. The bottom row follows live UAV telemetry.
// The PX4 + jMAVSim demo shows the experimental MAVLink link. A dashed link denotes assumed
// delivery in the other replays. Training mode splits the policy into
// actor and critic; the critic also reads the UAV's internal state and the reward, a third link
// that exists only in training.
//
// The SVG is laid out at 1 unit = 1 CSS px for the cell it gets (ResizeObserver), so its text
// stays 12 to 14 px from a phone to the desktop console; outside phones it spans the panel's width.
// Two spacing sets for the two-row drawing: normal (cells at least 240 px tall) and short (desktop
// cells 190 to 240 px tall: three observation rows, thinner bars). Phones (below 48rem) get a single
// column instead (stackedLayout), as tall as it needs; the wrapper takes that height. (The older
// two-row "compact" branches remain in the drawing code but phones no longer reach them.) Live values are painted through refs from
// clock.subscribe. Each recorded action anchors one visual cycle, including the input cues
// that precede it. Scrubbing or changing speed uses exactly the same timeline.
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createSample, decisionAt, sampleAt } from "../../lib/flight/episode";
import { metres, unit } from "../../lib/gap/format";
import { clamp, deg, head, signed } from "../explain/parts";
import "../explain/diagram.css";
import { outcomeSentence } from "./parts/info";
import { num } from "./parts/canvas";
import type { ConsoleChildProps } from "./types";

/** Policy action limit per axis, rad/s (paper section 4.4). */
const LIMIT = 0.06;
// The log timestamps the action, not the individual processing stages. Allocate a short
// visual lead-in for the two input cues, then follow the fast path using the latest EKF
// estimate. The slower estimator runs in parallel and does not gate the rate controller.
const INPUT_LEAD = 0.36;

interface R {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Spacing set. */
interface K {
  /** title baseline below a box top */
  tb: number;
  /** observation row pitch */
  step: number;
  /** observation rows shown (to target, speed, roll/pitch, last bias) */
  obsRows: number;
  /** bar thickness */
  bar: number;
  /** rate-controller box height */
  rateH: number;
}

// Shared baselines for titles, numeric rows and the matching bar centres.
const K_NORMAL: K = { tb: 22, step: 17, obsRows: 4, bar: 8, rateH: 52 };
const K_SHORT: K = { tb: 21, step: 16, obsRows: 3, bar: 6, rateH: 52 };
const K_COMPACT: K = { tb: 18, step: 16, obsRows: 2, bar: 8, rateH: 40 };

interface Layout {
  VW: number;
  VH: number;
  compact: boolean;
  short: boolean;
  training: boolean;
  k: K;
  obs: R;
  pol: R;
  actor: R;
  critic: R | null;
  act: R;
  gyro: R;
  ekf: R;
  rate: R;
  motors: R | null;
  motion: R;
  /** x of the vertical links */
  xDeliver: number;
  xObserve: number;
  xInternal: number;
  /** bottom of the top row, top of the bottom row */
  yTopEnd: number;
  yBotStart: number;
  /** y of the main line of each row */
  yTop: number;
  yBot: number;
  /** Phones: one column, top to bottom (see stackedLayout). */
  stacked: boolean;
  /** Stacked only: x of the thick fast path from the gyroscope down to the rate controller. */
  xFast: number;
}

/** Horizontal padding of the text inside a box. */
const P = 9;
const rowY = (r: R, k: K, i: number) => r.y + k.tb + k.step * (i + 1) + 2;

const mid = (a0: number, a1: number, b0: number, b1: number) => (Math.max(a0, b0) + Math.min(a1, b1)) / 2;

function layout(W: number, H: number, compact: boolean, training: boolean, start = false): Layout {
  // Outside phones the drawing spans the panel's width (no empty field to its right on desktop).
  const maxW = compact ? 520 : 1040;
  const maxH = compact ? 380 : 290;
  // Cells much larger than the content (tablet console) scale it up a little instead of leaving
  // a small diagram in a large field; text then grows to at most 1.2x (about 17 px).
  // Outside the phone layout the drawing is shown at least 13/12 of its units, so its 12-unit
  // secondary text reads at 13 px or more (it scales back to 1:1 only where the cell is narrower
  // than the drawing's minimum width).
  const up = clamp(Math.min(W / (maxW + 40), H / (maxH + 20)), compact ? 1 : 13 / 12, 1.2);
  // Normal spacing only where it fits without scaling the drawing down (text stays >= 12 px). (The
  // threshold keeps its earlier value, so the same cells get the same rows.)
  const normalMinH = 2 * 10 + 34 + (training ? 98 : 92) + 98;
  const short = !compact && H / up < Math.max(240, normalMinH);
  const k = compact ? K_COMPACT : short ? K_SHORT : K_NORMAL;

  // No outer margin: the panel's 12 px padding is the drawing's outer inset.
  const m = 0;
  const ga = compact ? 16 : 28;
  const gapMin = 38;
  // Top row: title at tb, the observation rows, 8 below. Bottom row: the EKF box (title and two bar
  // rows) over the rate controller, so it is taller than the top row.
  const h1Min = short ? 94 : 102;
  const h2Min = short ? 140 : 146;
  const minW = compact ? 322 : 440;
  const minH = 2 * m + gapMin + h1Min + h2Min;

  const VW = Math.max(Math.round(W / up), minW);
  const VH = Math.max(Math.round(H / up), minH);
  const cw = Math.min(VW, maxW);
  const ch = Math.min(VH, maxH);
  const ox = start ? 0 : Math.round((VW - cw) / 2);
  const oy = Math.round((VH - ch) / 2);

  // Rows: the gap between them carries the two (in training three) crossing links and their labels.
  const gap = clamp(ch * 0.16, gapMin, 60);
  const avail = ch - 2 * m - gap;
  const h1 = Math.round(clamp(avail * 0.42, h1Min, 106));
  const h2 = Math.round(clamp(avail - h1, h2Min, 148));
  const yT = oy + m;
  const yB = oy + ch - m - h2;

  // Top row, left to right.
  const topAvail = cw - 2 * m - 2 * ga;
  const fr = compact ? [0.37, 0.25, 0.38] : [0.41, 0.18, 0.41];
  const wObs = Math.round(topAvail * fr[0]);
  const wPol = Math.round(topAvail * fr[1]);
  const wAct = topAvail - wObs - wPol;
  const obs: R = { x: ox + m, y: yT, w: wObs, h: h1 };
  const pol: R = { x: obs.x + wObs + ga, y: yT, w: wPol, h: h1 };
  const act: R = { x: pol.x + wPol + ga, y: yT, w: wAct, h: h1 };
  let actor: R = pol;
  let critic: R | null = null;
  if (training) {
    // Room between actor and critic for the critic's "value" arrow up into the actor.
    const between = short ? 14 : 18;
    // Short cells: 30, so the one-line "2 Actor" title has room above and below it.
    const ha = short ? 30 : Math.round((h1 - between) * 0.4);
    actor = { x: pol.x, y: yT, w: wPol, h: ha };
    critic = { x: pol.x, y: yT + ha + between, w: wPol, h: h1 - ha - between };
  }

  // Bottom row, left to right: motion, motors (not in compact), autopilot (EKF over rate), gyro. In
  // compact the motors box gives way to a wider gap whose arrow is labelled "motors".
  const n = compact ? 3 : 4;
  // Compact: a gap wide enough for the "motors" label over its arrow, with room on both sides.
  const gaMotors = compact ? 52 : ga;
  const botAvail = cw - 2 * m - (n - 2) * ga - gaMotors;
  const fb = compact ? [0.35, 0, 0.35, 0.3] : [0.21, 0.21, 0.39, 0.19];
  const wMotion = Math.round(botAvail * fb[0]);
  const wMotors = Math.round(botAvail * fb[1]);
  const wAuto = Math.round(botAvail * fb[2]);
  const wGyro = botAvail - wMotion - wMotors - wAuto;
  const motion: R = { x: ox + m, y: yB, w: wMotion, h: h2 };
  let x = motion.x + wMotion + (compact ? gaMotors : ga);
  let motors: R | null = null;
  if (!compact) {
    motors = { x, y: yB, w: wMotors, h: h2 };
    x += wMotors + ga;
  }
  // Gap between the EKF and the rate controller: room for the teal correction arrow.
  // (Compact: 14, so the EKF box keeps room for both bias rows on a 330 px phone cell.)
  const between = compact ? 14 : 25;
  const hEkf = h2 - between - k.rateH;
  const ekf: R = { x, y: yB, w: wAuto, h: hEkf };
  const rate: R = { x, y: yB + hEkf + between, w: wAuto, h: k.rateH };
  const gyro: R = { x: x + wAuto + ga, y: yB, w: wGyro, h: h2 };

  return {
    VW,
    VH,
    compact,
    short,
    training,
    k,
    obs,
    pol,
    actor,
    critic,
    act,
    gyro,
    ekf,
    rate,
    motors,
    motion,
    xDeliver: Math.round(mid(act.x, act.x + act.w, gyro.x, gyro.x + gyro.w)),
    xObserve: Math.round(mid(obs.x, obs.x + obs.w, motion.x, motion.x + motion.w)),
    xInternal: Math.round(mid(pol.x, pol.x + pol.w, ekf.x, ekf.x + ekf.w)),
    yTopEnd: yT + h1,
    yBotStart: yB,
    yTop: Math.round(actor.y + actor.h / 2),
    yBot: Math.round(rate.y + rate.h / 2),
    stacked: false,
    xFast: 0,
  };
}

/** Stacked: x of the links into and out of the policy (actor). */
const xPolicy = (L: Layout) => Math.round(L.actor.x + L.actor.w / 2);

/**
 * Phones (below 48rem): one column at 1 unit = 1 CSS px, so every label keeps its CSS size (12 to
 * 14 px). Observation -> policy -> action -> delivery -> gyroscope -> rate
 * controller -> UAV motion, with the EKF as a branch between the gyroscope and the rate controller
 * and the loop closed by a return arrow along the left edge. The height follows from the width.
 */
function stackedLayout(W: number, training: boolean): Layout {
  const k = K_NORMAL;
  const gl = 26; // left gutter: the return arrow from the motion box up to the observation box
  const cw = Math.max(200, Math.min(W - gl - 1, 460));
  const ox = Math.max(0, Math.round((W - gl - cw) / 2));
  const x0 = ox + gl;
  const xc = Math.round(x0 + cw / 2);
  let y = 1;
  const box = (h: number, x = x0, w = cw): R => {
    const r = { x, y, w, h };
    y += h;
    return r;
  };
  // Rounded, so every box below lands on a whole unit (crisp 1 px borders at 1x).
  const obs = box(Math.round(k.tb + 8 + 4 * k.step + 8));
  // Deploy's one-line policy box is 32 shorter than training's actor/critic row; the links above and
  // below it take 16 each, so both modes have one height and switching mode moves nothing below.
  const polGap = training ? 26 : 42;
  y += polGap;
  let pol: R;
  let actor: R;
  let critic: R | null = null;
  if (training) {
    const ga = 26;
    const wa = Math.round((cw - ga) * 0.5);
    pol = box(68);
    actor = { x: x0, y: pol.y, w: wa, h: pol.h };
    critic = { x: x0 + wa + ga, y: pol.y, w: cw - wa - ga, h: pol.h };
  } else {
    // One-line box: 36 centres the 14-unit title with the same 8 above it as the other titles.
    pol = box(36);
    actor = pol;
  }
  y += polGap;
  const act = box(94);
  const yTopEnd = y;
  y += 38;
  const yBotStart = y;
  const gyro = box(60);
  y += 22;
  const ekfX = x0 + Math.round(cw * 0.36);
  const ekf = box(68, ekfX, x0 + cw - ekfX);
  y += 28;
  const rate = box(k.rateH);
  y += 30;
  const motion = box(95);
  return {
    VW: W,
    VH: y + 1,
    compact: false,
    short: false,
    training,
    k,
    obs,
    pol,
    actor,
    critic,
    act,
    gyro,
    ekf,
    rate,
    motors: null,
    motion,
    xDeliver: xc,
    xObserve: ox + Math.round(gl / 2) - 2,
    xInternal: 0,
    yTopEnd,
    yBotStart,
    yTop: Math.round(actor.y + actor.h / 2),
    yBot: Math.round(rate.y + rate.h / 2),
    stacked: true,
    xFast: x0 + Math.round((ekfX - x0) / 2) - 8,
  };
}

// ---------------------------------------------------------------------------------------------
// Geometry shared by the boxes and the painter

interface BarGeo {
  bar: number;
  actZero: number;
  actHalf: number;
  actRowY: number[];
  actTrackX: number;
  ekfZero: number;
  ekfHalf: number;
  ekfRowY: number[];
  ekfTrackX: number;
  motorTop: number;
  motorH: number;
  /** Motion box: horizon glyph centre, radius and pixels per degree of pitch. */
  horizonX: number;
  horizonY: number;
  horizonR: number;
  horizonK: number;
  /** Motion box: baselines of the legend rows and the "apart" row. */
  motionRows: [number, number, number];
  /** Motion box: x of the legend beside the glyph, or null (compact: legend under the glyph). */
  legendX: number | null;
}

function barGeometry(L: Layout): BarGeo {
  const { k } = L;
  const a = L.act;
  let actTrackX: number;
  let actTrackW: number;
  let actRowY: number[];
  if (L.compact) {
    // label and value on one line, the bar under them across the box; rows 28 px apart at the
    // least (94 px box), any extra height shared above, between and below them
    actTrackX = a.x + P;
    actTrackW = a.w - 2 * P;
    const extra = Math.max(0, a.h - 94);
    const y1 = a.y + 38 + extra * 0.35;
    actRowY = [y1, y1 + 28 + extra * 0.3];
  } else {
    const labW = 56; // "b_x roll" / "b_y pitch"
    const valW = 48;
    actTrackX = a.x + P + labW;
    actTrackW = a.w - 2 * P - labW - valW - 4;
    actRowY = [0, 1].map(i => rowY(a, k, i) - 4.5 - k.bar / 2);
  }
  const e = L.ekf;
  const eValW = L.compact ? 0 : 48;
  const eLabW = 18;
  const ekfTrackX = e.x + P + eLabW;
  const ekfTrackW = e.w - 2 * P - eLabW - eValW - (eValW ? 4 : 0);
  const ekfRowY = [0, 1].map(i => rowY(e, k, i) - 4 - k.bar / 2);
  const m = L.motors;
  const mTop = m ? m.y + k.tb + 12 : 0;
  // Motion box: the horizon glyph with its legend ("true", "believed") beside it, and the "apart"
  // row at the bottom. Compact boxes are too narrow for that: legend rows under the glyph.
  const mo = L.motion;
  // Bottom row's text box 8 above the border.
  const yApart = mo.y + mo.h - 11;
  const gTop = mo.y + k.tb + 5;
  let hr: number;
  let hx: number;
  let hy: number;
  let rows: [number, number, number];
  let legendX: number | null;
  if (!L.compact) {
    const gBot = yApart - 15;
    // Legend words in the line colours (no swatches), so a 100-unit box still fits the dial.
    hr = Math.max(0, Math.min((gBot - gTop) / 2, (mo.w - 82) / 2, 20));
    hx = mo.x + P + hr;
    hy = rowY(mo, k, 0) + 4;
    legendX = mo.x + P + 2 * hr + 8;
    rows = [rowY(mo, k, 0), rowY(mo, k, 1), yApart];
  } else {
    const lp = 14;
    rows = [yApart - 2 * lp, yApart - lp, yApart];
    const gBot = rows[0] - 12;
    hr = Math.max(0, Math.min((gBot - gTop) / 2, mo.w / 2 - 12, 30));
    hx = mo.x + mo.w / 2;
    hy = Math.round((gTop + gBot) / 2);
    legendX = null;
  }
  return {
    bar: k.bar,
    actZero: actTrackX + actTrackW / 2,
    actHalf: actTrackW / 2,
    actRowY,
    actTrackX,
    ekfZero: ekfTrackX + ekfTrackW / 2,
    ekfHalf: ekfTrackW / 2,
    ekfRowY,
    ekfTrackX,
    motorTop: mTop,
    motorH: m ? m.y + m.h - 44 - mTop : 0,
    horizonX: hx,
    horizonY: hy,
    horizonR: hr,
    // 45 deg of pitch moves a horizon to the rim, as on the attitude indicator below.
    horizonK: hr / 45,
    motionRows: rows,
    legendX,
  };
}

// ---------------------------------------------------------------------------------------------
// Painting

/** Refs to everything the clock paints. */
interface Paint {
  obs: Record<string, SVGTextElement | null>;
  actBar: (SVGRectElement | null)[];
  actVal: (SVGTextElement | null)[];
  ekfBar: (SVGRectElement | null)[];
  ekfTick: (SVGRectElement | null)[];
  ekfVal: (SVGTextElement | null)[];
  motor: (SVGRectElement | null)[];
  tiltTrue?: SVGGElement | null;
  tiltEst?: SVGGElement | null;
  highlight?: SVGRectElement | null;
  pulse?: SVGCircleElement | null;
  handoff?: SVGCircleElement | null;
  tiltErrVal?: SVGTextElement | null;
  gyroVal: (SVGTextElement | null)[];
  corrVal: (SVGTextElement | null)[];
  motorValues: (SVGTextElement|null)[];
}

function setText(el: SVGTextElement | null | undefined, s: string) {
  if (el && el.textContent !== s) el.textContent = s;
}

/** Signed bar on a zero-centred track: x0 = zero, half = pixels for LIMIT. */
function setBar(el: SVGRectElement | null | undefined, v: number, x0: number, half: number) {
  if (!el) return;
  const f = clamp(v / LIMIT, -1, 1);
  const w = Math.abs(f) * half;
  el.setAttribute("x", (f < 0 ? x0 - w : x0).toFixed(1));
  el.setAttribute("width", w.toFixed(1));
}

export default function LoopDiagram({
  ep,
  clock,
  mode,
  compact = false,
  align = "center",
}: ConsoleChildProps & {
  /** Horizontal placement of the drawing in a wider cell (default centred). */
  align?: "center" | "start";
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const p = useRef<Paint>({ obs: {}, actBar: [], actVal: [], gyroVal: [], corrVal: [], ekfBar: [], ekfTick: [], ekfVal: [], motor: [], motorValues: [] });

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const w = Math.round(r.width);
      const h = Math.round(r.height);
      setSize((s) => (s && s.w === w && s.h === h ? s : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const training = mode === "training";
  const real = ep.platform === "real";
  const clipId = useId().replace(/:/g, "");
  const nMotors = ep.motors.length;
  // Phones: the stacked column, whose height follows from the width (the wrapper takes it).
  const L =
    size && size.w > 0
      ? compact
        ? stackedLayout(size.w, training)
        : size.h > 0
          ? layout(size.w, size.h, compact, training, align === "start")
          : null
      : null;
  const geo = L ? barGeometry(L) : null;

  useEffect(() => {
    if (!L || !geo) return;
    const s = createSample();
    const steps = ep.bias_steps;
    const mq = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
    const observed = createSample();
    let lastObservation = NaN;
    const cues = steps.map(([t], i) => {
      const gap = i ? t - steps[i - 1][0] : t - ep.t[0];
      return t - Math.min(INPUT_LEAD, gap * 0.36);
    });
    let activeStage = "";
    const stages = [
      ["observation", L.obs], ["policy", L.actor], ["action", L.act],
      ["gyro", L.gyro], ["rate", L.rate], ["motors", L.motors], ["motion", L.motion],
    ] as const;
    const xp = xPolicy(L);
    const links = L.stacked ? [
      [xp, L.obs.y + L.obs.h, xp, L.actor.y],
      [xp, L.actor.y + L.actor.h, xp, L.act.y],
    ] : [
      [L.obs.x + L.obs.w, L.yTop, L.actor.x, L.yTop],
      [L.actor.x + L.actor.w, L.yTop, L.act.x, L.yTop],
    ];
    links.push([L.xDeliver, L.yTopEnd + 4, L.xDeliver, L.yBotStart - 6]);

    const paint = (t: number) => {
      const P = p.current;
      sampleAt(ep, t, s);
      const current = decisionAt(ep, s.t)?.index ?? -1;
      const next = current + 1;
      const preparing = next < steps.length && s.t >= cues[next];
      const cycle = preparing ? next : current;
      // Hold the flight state visible at the observation cue. Never show a future frame.
      const at = cycle < 0 ? Math.floor(s.t) : cues[cycle];
      if (at !== lastObservation) {
        lastObservation = at;
        sampleAt(ep, at, observed);
        const v = observed.true;
        setText(P.obs.dist, metres(observed.dist, 0));
        setText(P.obs.alt, metres(v.alt, 1));
        setText(P.obs.speed, unit(Math.hypot(v.ve, v.vn), "m/s", L.compact ? 0 : 1));
        setText(P.obs.climb, unit(v.vu, "m/s", 1));
        setText(P.obs.att, `${deg(v.roll)}, ${deg(v.pitch)}`);
        setText(P.obs.roll, deg(v.roll));
        setText(P.obs.pitch, deg(v.pitch));
        const prev = steps[cycle - 1];
        setText(P.obs.prev, `${signed(prev?.[1] ?? 0, 2)}, ${signed(prev?.[2] ?? 0, 2)}`);
      }

      const b0 = s.bias.x;
      const b1 = s.bias.y;
      setText(P.gyroVal[0], signed(s.true.p + b0, 3));
      setText(P.gyroVal[1], signed(s.true.q + b1, 3));
      const cx = s.true.p + b0 - s.ekfBias.x;
      const cy = s.true.q + b1 - s.ekfBias.y;
      setText(P.corrVal[0], signed(cx, 3));
      setText(P.corrVal[1], signed(cy, 3));
      for (let i = 0; i < 2; i++) {
        const b = i === 0 ? b0 : b1;
        const e = i === 0 ? s.ekfBias.x : s.ekfBias.y;
        setBar(P.actBar[i], b, geo.actZero, geo.actHalf);
        setText(P.actVal[i], signed(b, 3));
        setBar(P.ekfBar[i], e, geo.ekfZero, geo.ekfHalf);
        setText(P.ekfVal[i], signed(e, 3));
        P.ekfTick[i]?.setAttribute("x", (geo.ekfZero + clamp(b / LIMIT, -1, 1) * geo.ekfHalf - 1).toFixed(1));
      }


      for (let i = 0; i < P.motor.length; i++) {
        const el = P.motor[i];
        const mVal = clamp(s.motors[i] ?? 0, 0, 1);
        setText(P.motorValues[i],Math.round(mVal*100)+"%");
        if (!el) continue;
        const h = Math.max(1, mVal * geo.motorH);
        el.setAttribute("y", (geo.motorTop + geo.motorH - h).toFixed(1));
        el.setAttribute("height", h.toFixed(1));
      }


      // Two horizons as on the attitude indicator: rotated by roll, shifted by pitch.
      // The shift stops at the rim (beyond 45 deg the dial is all sky or all ground either way), so
      // the 2R ground square always covers the dial.
      const kp = geo.horizonK;
      const shift = (pitch: number) => clamp(pitch * kp, -geo.horizonR, geo.horizonR).toFixed(1);
      P.tiltTrue?.setAttribute("transform", `rotate(${(-s.true.roll).toFixed(1)}) translate(0 ${shift(s.true.pitch)})`);
      P.tiltEst?.setAttribute("transform", `rotate(${(-s.est.roll).toFixed(1)}) translate(0 ${shift(s.est.pitch)})`);
      setText(P.tiltErrVal, `${num(s.tilt.err, 1)}°`);

      // Action starts exactly where sampleAt changes bias, even on a seek. Keep a full
      // action slot after the last decision, then let the remaining cues finish once.
      let cursor = -1;
      if (preparing) {
        cursor = 2 * (s.t - at) / (steps[next][0] - at);
      } else if (current >= 0) {
        const start = steps[current][0];
        const span = Math.min(0.8, (cues[next] ?? start + 0.7) - start);
        const progress = (s.t - start) / span;
        // Two slots for the new action, then gyro, rate, motors and motion.
        cursor = progress < 1 / 3 ? 2 + progress * 3 : 3 + (progress - 1 / 3) * 6;
      }
      const index = Math.floor(cursor);
      const stage = stages[index];
      const live = stage && !mq?.matches && t < ep.t[ep.t.length - 1];
      const highlight = P.highlight;
      if (highlight) {
        const name = live ? stage[0] : "idle";
        if (activeStage !== name) {
          activeStage = name;
          highlight.dataset.stage = name;
          const box = live && stage[1];
          highlight.setAttribute("opacity", box ? "1" : "0");
          if (box) {
            highlight.setAttribute("x", String(box.x + 1.5));
            highlight.setAttribute("y", String(box.y + 1.5));
            highlight.setAttribute("width", String(box.w - 3));
            highlight.setAttribute("height", String(box.h - 3));
            highlight.setAttribute("stroke", index < 3 ? "var(--gap-computed)" : "var(--gap-believed)");
          }
        }
      }
      const link = links[index];
      const dot = index === 2 ? P.handoff : P.pulse;
      const f = (cursor - index - 0.45) / 0.55;
      const moving = live && link && f >= 0;
      if (moving && dot) {
        const [x0, y0, x1, y1] = link;
        dot.setAttribute("cx", String(x0 + f * (x1 - x0)));
        dot.setAttribute("cy", String(y0 + f * (y1 - y0)));
      }
      P.pulse?.setAttribute("opacity", moving && index !== 2 ? "1" : "0");
      P.handoff?.setAttribute("opacity", moving && index === 2 ? "1" : "0");
    };

    paint(clock.t);
    const unTime = clock.subscribe(paint);
    const paintPreference = () => paint(clock.t);
    mq?.addEventListener("change", paintPreference);
    return () => {
      unTime();
      mq?.removeEventListener("change", paintPreference);
    };
    // L and geo derive from size, compact and mode (new objects every render): key on those inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ep, clock, size?.w, size?.h, compact, training, nMotors]);

  const mavlink = ep.platform === "px4-jmavsim";
  const label = training
    ? "Attack loop in training. The actor sees 23 values an outside observer could build and computes a gyro bias (b_x, b_y), at most 0.06 rad/s per axis, once per second. A critic that also reads 78 values, including the UAV's internal state, and the reward trains it; only the actor is deployed. The simulation applied the bias via a custom MAVLink message."
    : `Attack loop. From ${real ? "the UAV's own sensor readings (sim-to-real policy)" : "what an outside observer can see"}, the policy computes a gyro bias (b_x on the roll axis, b_y on the pitch axis), at most 0.06 rad/s per axis, once per second. ${mavlink ? "The simulation applied the bias via a custom MAVLink message." : "Delivery is assumed."} The rate controller acts on the biased reading immediately. The controller subtracts the latest EKF bias estimate from each reading. The estimate updates about once a second. ${outcomeSentence(ep)}`;

  return (
    <div
      ref={wrap}
      className={"relative w-full overflow-hidden" + (compact ? "" : " h-full")}
      style={compact ? { height: L ? Math.ceil((L.VH+10)*L.VW/(L.VW+38)) : 673 } : undefined}
    >
      {L && geo && (
        <svg
          className={"xd xd-loop absolute inset-0 h-full w-full" + (L.compact ? " xd-cmp" : "")}
          viewBox={[-32,-5,L.VW+38,L.VH+10].join(" ")}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label={label}
        >
          {[
            {name:"Attacker", y:L.obs.y, bottom:L.yTopEnd, color:"var(--gap-computed)"},
            {name:"UAV", y:L.yBotStart, bottom:L.motion.y+L.motion.h, color:"var(--gap-believed)"},
          ].map(({name,y,bottom,color})=>(
            <g key={name} aria-hidden="true">
              <rect x="-31" y={y-4} width={L.VW+36} height={bottom-y+8} rx="6" fill={color} fillOpacity=".09" stroke={color} strokeOpacity=".42"/>
              <text transform={"translate(-11 "+((y+bottom)/2)+") rotate(-90)"} textAnchor="middle" fill={color} fontSize="15" fontWeight="650">{name}</text>
            </g>
          ))}
          <Links L={L} real={real} mavlink={mavlink} />
          <ObsBox L={L} real={real} p={p.current} />
          <PolicyBox L={L} />
          <ActionBox L={L} geo={geo} p={p.current} />
          <GyroBox L={L} p={p.current} />
          <AutopilotBoxes L={L} geo={geo} p={p.current} />
          {L.motors && <MotorsBox L={L} n={nMotors} geo={geo} p={p.current} />}
          <MotionBox L={L} geo={geo} p={p.current} clipId={clipId} />
          <rect ref={el=>{p.current.highlight=el}} fill="none" rx="2" strokeWidth="3" opacity="0" pointerEvents="none"/>
          <circle
            ref={(el) => {
              p.current.pulse = el;
            }}
            className="xd-pulse"
            r={5}
            cx={0}
            cy={0}
            opacity={0}
          />
          <circle
            ref={(el) => {
              p.current.handoff = el;
            }}
            className="xd-handoff"
            r={3}
            cx={0}
            cy={0}
            opacity={0}
          />
        </svg>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Pieces

/**
 * Step number in front of a title, the same five steps as the explainer video: (1) observe,
 * (2) compute b_x, b_y, (3) delivery, (4) fast path to the motors, (5) the UAV moves.
 */
function Step({ n }: { n: number }) {
  return <tspan className="xd-step">{`${n} `}</tspan>;
}

function Box({ r, cls = "xd-box" }: { r: R; cls?: string }) {
  return <rect className={cls} x={r.x + 0.5} y={r.y + 0.5} width={r.w - 1} height={r.h - 1} rx={2} />;
}

/** Horizontal arrow from x0 to x1 at y. */
function HArrow({ x0, x1, y, cls = "xd-line", headCls = "xd-head" }: { x0: number; x1: number; y: number; cls?: string; headCls?: string }) {
  const dir = x1 > x0 ? "right" : "left";
  const end = dir === "right" ? x1 - 5 : x1 + 5;
  return (
    <g>
      <path className={cls} d={`M${x0} ${y}H${end}`} />
      <path className={headCls} d={head(x1, y, dir)} />
    </g>
  );
}

/** Vertical arrow from y0 to y1 at x. */
function VArrow({ x, y0, y1, cls = "xd-line", headCls = "xd-head" }: { x: number; y0: number; y1: number; cls?: string; headCls?: string }) {
  const dir = y1 > y0 ? "down" : "up";
  const end = dir === "down" ? y1 - 5 : y1 + 5;
  return (
    <g>
      <path className={cls} d={`M${x} ${y0}V${end}`} />
      <path className={headCls} d={head(x, y1, dir)} />
    </g>
  );
}

function Links({ L, real, mavlink }: { L: Layout; real: boolean; mavlink: boolean }) {
  if (L.stacked) return <StackedLinks L={L} mavlink={mavlink} />;
  const yLab = Math.round((L.yTopEnd + L.yBotStart) / 2 + 4);
  const delivery = L.training
    ? (L.xDeliver - L.xInternal < 250 ? "via MAVLink" : "MAVLink injection")
    : "Bias injection via MAVLink";
  const obsLabel = L.compact ? (real ? "Onboard sensors" : "Observation") : real ? "Onboard sensor readings" : "External observation";
  return (
    <g>
      {/* observation -> policy (actor), policy -> action */}
      <HArrow x0={L.obs.x + L.obs.w} x1={L.actor.x} y={L.yTop} />
      <HArrow x0={L.pol.x + L.pol.w} x1={L.act.x} y={L.yTop} />

      {/* The simulated implementation used a custom MAVLink message. */}
      <VArrow x={L.xDeliver} y0={L.yTopEnd} y1={L.yBotStart} cls={mavlink ? "xd-line" : "xd-assumed"} headCls={mavlink ? "xd-head" : "xd-head-assumed"} />
      <text className="xd-sub" x={L.xDeliver - 6} y={yLab} textAnchor="end">
        <Step n={3} />{mavlink ? delivery : "Bias (assumed)"}
      </text>

      {/* gyroscope -> EKF and rate controller (fork) */}
      <Fork L={L} />

      {/* rate controller -> motors -> motion (straight to motion in compact) */}
      {L.motors ? (
        <>
          <HArrow x0={L.rate.x} x1={L.motors.x + L.motors.w} y={L.yBot} />
          <HArrow x0={L.motors.x} x1={L.motion.x + L.motion.w} y={L.yBot} />
        </>
      ) : (
        <>
          <HArrow x0={L.rate.x} x1={L.motion.x + L.motion.w} y={L.yBot} />
          <text className="xd-sub" x={(L.rate.x + L.motion.x + L.motion.w) / 2} y={L.yBot - 6} textAnchor="middle">
            Motors
          </text>
        </>
      )}

      {/* motion -> observation */}
      <VArrow x={L.xObserve} y0={L.yBotStart} y1={L.yTopEnd} />
      <text className="xd-sub" x={L.xObserve + 6} y={yLab}>
        {obsLabel}
      </text>

      {/* training only: the critic reads internal state and the reward; it trains the actor */}
      {L.critic && (
        <g className="xd-fade">
          <VArrow x={L.xInternal} y0={L.yBotStart} y1={L.critic.y + L.critic.h} cls="xd-line-dim" headCls="xd-head-dim" />
          <text className="xd-sub" x={L.xInternal + 6} y={yLab}>State + reward</text>
        </g>
      )}
    </g>
  );
}

/** Phones: the links of the stacked column. */
function StackedLinks({ L, mavlink }: { L: Layout; mavlink: boolean }) {
  const xp = xPolicy(L);
  const xd = L.xDeliver;
  const yLab = Math.round((L.yTopEnd + L.yBotStart) / 2 + 4);
  const xr = L.xObserve;
  const yMo = Math.round(L.motion.y + L.motion.h / 2);
  const yOb = Math.round(L.obs.y + L.obs.h / 2);
  const c = L.critic;
  return (
    <g>
      {/* observation -> policy (actor) -> action */}
      <VArrow x={xp} y0={L.obs.y + L.obs.h} y1={L.actor.y} />
      <VArrow x={xp} y0={L.actor.y + L.actor.h} y1={L.act.y} />
      {/* The simulated implementation used a custom MAVLink message. */}
      <VArrow x={xd} y0={L.yTopEnd} y1={L.yBotStart} cls={mavlink ? "xd-line" : "xd-assumed"} headCls={mavlink ? "xd-head" : "xd-head-assumed"} />
      <text className="xd-sub" x={xd - 8} y={yLab} textAnchor="end">
        <Step n={3} />Injection
      </text>
      <text className="xd-sub" x={xd + 8} y={yLab}>
        {mavlink ? "via MAVLink" : "Assumed"}
      </text>
      {/* gyroscope -> EKF and rate controller */}
      <Fork L={L} />
      {/* rate controller -> motors -> motion */}
      <VArrow x={xd} y0={L.rate.y + L.rate.h} y1={L.motion.y} />
      <text className="xd-sub" x={xd + 8} y={Math.round((L.rate.y + L.rate.h + L.motion.y) / 2 + 4)}>
        Motors
      </text>
      {/* motion -> observation: the loop closes along the left edge */}
      <path className="xd-line" d={`M${L.motion.x} ${yMo}H${xr}V${yOb}H${L.obs.x - 5}`} />
      <path className="xd-head" d={head(L.obs.x, yOb, "right")} />
      {/* training only: the critic scores the actor */}
      {c && (
        <g className="xd-fade">
          <HArrow x0={c.x} x1={L.actor.x + L.actor.w} y={Math.round(c.y + c.h / 2)} cls="xd-line-dim" headCls="xd-head-dim" />
        </g>
      )}
    </g>
  );
}

function Fork({ L }: { L: Layout }) {
  if (L.stacked) {
    // Thick fast path straight down into the rate controller, past the EKF; a thin branch into
    // the EKF.
    const yG = L.gyro.y + L.gyro.h;
    const xe = Math.round(L.ekf.x + L.ekf.w / 2);
    return (
      <g>
        <VArrow x={xe} y0={yG} y1={L.ekf.y} />
        <path className="xd-fast" d={`M${L.xFast} ${yG}V${L.rate.y - 6}`} />
        <path className="xd-head" d={head(L.xFast, L.rate.y, "down", 7, 4.5)} />
      </g>
    );
  }
  const xg = L.gyro.x;
  const xa = L.ekf.x + L.ekf.w;
  const xm = Math.round((xg + xa) / 2);
  const yE = Math.round(L.ekf.y + L.ekf.h / 2);
  const yR = L.yBot;
  const yG = Math.round(L.gyro.y + L.gyro.h / 2);
  // The fast path, as in the control pipeline figure: thick ink from the gyroscope straight into
  // the rate controller, every sample. The EKF branch is an ordinary arrow.
  return (
    <g>
      {/* Starts on the gyroscope's edge (the thick fast path covers the shared first segment). */}
      <path className="xd-line" d={`M${xg} ${yG}H${xm}V${yE}H${xa + 5}`} />
      <path className="xd-head" d={head(xa, yE, "left")} />
      <path className="xd-fast" d={`M${xg} ${yG}H${xm}V${yR}H${xa + 6}`} />
      <path className="xd-head" d={head(xa, yR, "left", 7, 4.5)} />
    </g>
  );
}

const OBS_ROWS: [label: string, key: string][] = [
  ["To target", "dist"],
  ["Speed", "speed"],
  ["Roll, pitch", "att"],
  ["Last bias", "prev"],
];

const OBS_GRID_ROWS: [label: string, key: string][] = [
  ["Dist", "dist"],
  ["Alt", "alt"],
  ["Speed", "speed"],
  ["Climb", "climb"],
  ["Roll", "roll"],
  ["Pitch", "pitch"],
];

function ObsBox({ L, real, p }: { L: Layout; real: boolean; p: Paint }) {
  const r = L.obs;
  const { k } = L;
  if (!L.stacked && !L.compact && r.w >= 260) {
    const colW = (r.w - 2 * P - 16) / 2;
    return (
      <g>
        <Box r={r} />
        <text className="xd-title" x={r.x + P} y={r.y + k.tb}>
          <Step n={1} />
          Observation
        </text>
        <text className="xd-sub" x={r.x + r.w - P} y={r.y + k.tb} textAnchor="end">
          {real ? "onboard" : "23 values"}
        </text>
        {OBS_GRID_ROWS.map(([lab, key], i) => {
          const col = i % 2;
          const row = Math.floor(i / 2);
          const x0 = r.x + P + col * (colW + 16);
          const y = rowY(r, k, row);
          return (
            <g key={key}>
              <text className="xd-sub" x={x0} y={y}>
                {lab}
              </text>
              <text
                className="xd-val"
                x={x0 + colW}
                y={y}
                textAnchor="end"
                ref={(el) => {
                  p.obs[key] = el;
                }}
              />
            </g>
          );
        })}
      </g>
    );
  }
  const rows = OBS_ROWS.slice(0, k.obsRows);
  return (
    <g>
      <Box r={r} />
      <text className="xd-title" x={r.x + P} y={r.y + k.tb}>
        <Step n={1} />
        Observation
      </text>
      {/* "23 values" beside the title only where both fit ("1 Observation" is about 104 units). */}
      {(L.compact || r.w >= 104 + 62 + 2 * P) && (
        <text
          className="xd-sub"
          x={L.compact ? r.x + P : r.x + r.w - P}
          y={L.compact ? r.y + 34 : r.y + k.tb}
          textAnchor={L.compact ? "start" : "end"}
        >
          {real ? "onboard" : "23 values"}
        </text>
      )}
      {rows.map(([lab, key], i) => {
        const y = rowY(r, k, i) + (L.compact ? 16 : 0);
        return (
          <g key={key}>
            <text className="xd-sub" x={r.x + P} y={y}>
              {L.compact && key === "dist" ? "Target" : lab}
            </text>
            <text
              className="xd-val"
              x={r.x + r.w - P}
              y={y}
              textAnchor="end"
              ref={(el) => {
                p.obs[key] = el;
              }}
            />
          </g>
        );
      })}
    </g>
  );
}

function PolicyBox({ L }: { L: Layout }) {
  const a = L.actor;
  const { critic: c, k, stacked } = L;
  const xv = a.x + Math.min(18, a.w / 4);
  return (
    <g>
      <Box r={a} cls="xd-box-key" />
      <text className="xd-title" x={a.x + P} y={a.y + k.tb}>
        <Step n={2} />
        {c ? "Actor" : a.w < 96 ? "Policy" : "GAP policy"}
      </text>
      {!c && !stacked && (
        <text className="xd-sub" x={a.x + P} y={rowY(a, k, 0)}>
          {a.w < 110 ? "actor" : "trained actor"}
        </text>
      )}
      {(!c || stacked) && (
        <text className="xd-sub" x={stacked && !c ? a.x + a.w - P : a.x + P}
          y={stacked && !c ? a.y + k.tb : rowY(a, k, c ? 0 : 1)}
          textAnchor={stacked && !c ? "end" : "start"}>
          {a.w < 105 ? "1 Hz" : "1 decision/s"}
        </text>
      )}
      {c && (
        <g className="xd-fade">
          <Box r={c} />
          {!stacked && (
            <>
              <VArrow x={xv} y0={c.y} y1={a.y + a.h} cls="xd-line-dim" headCls="xd-head-dim" />
              <text className="xd-sub" x={xv + 6} y={(c.y + a.y + a.h) / 2 + 4}>value</text>
            </>
          )}
          <text className="xd-title" x={c.x + P} y={c.y + k.tb}>Critic</text>
          <text className="xd-sub" x={c.x + P} y={rowY(c, k, 0)}>78 values</text>
          {stacked && c.w >= 105 && (
            <text className="xd-sub" x={c.x + P} y={rowY(c, k, 1)}>training only</text>
          )}
        </g>
      )}
    </g>
  );
}

/** "b" with a lowered x or y, then the body axis it acts on (paper section 3.2: x forward, roll; y right, pitch). */
function SubLabel({ x, y, letter }: { x: number; y: number; letter: "x" | "y" }) {
  return (
    <text className="xd-text" x={x} y={y}>
      b
      <tspan dy={3} fontSize={12}>
        {letter}
      </tspan>
      <tspan className="xd-sub" dx={4} dy={-3}>
        {letter === "x" ? "roll" : "pitch"}
      </tspan>
    </text>
  );
}

function ActionBox({ L, geo, p }: { L: Layout; geo: BarGeo; p: Paint }) {
  const r = L.act;
  const trackW = geo.actHalf * 2;
  const bar = geo.bar;
  return (
    <g>
      <Box r={r} />
      <text className="xd-title" x={r.x + P} y={r.y + L.k.tb}>
        Action
      </text>
      {!L.compact && (
        <text className="xd-sub" x={r.x + r.w - P} y={r.y + L.k.tb} textAnchor="end">
          GAP gyro bias
        </text>
      )}
      {[0, 1].map((i) => {
        const y = geo.actRowY[i];
        const labY = L.compact ? y - 8 : y + bar / 2 + 4.5;
        return (
          <g key={i}>
            <SubLabel x={r.x + P} y={labY} letter={i === 0 ? "x" : "y"} />
            <rect className="xd-band" x={geo.actTrackX} y={y - 3} width={trackW} height={bar + 6} />
            <rect
              className="xd-computed"
              x={geo.actZero}
              y={y}
              width={0}
              height={bar}
              ref={(el) => {
                p.actBar[i] = el;
              }}
            />
            <path className="xd-zero" d={`M${geo.actZero} ${y - 3}V${y + bar + 3}`} />
            <text
              className="xd-val"
              x={r.x + r.w - P}
              y={labY}
              textAnchor="end"
              ref={(el) => {
                p.actVal[i] = el;
              }}
            />
          </g>
        );
      })}
      <text className="xd-sub" x={r.x + P} y={L.compact ? r.y + r.h - 11 : rowY(r, L.k, 2)}>
        {L.compact ? "±0.06 rad/s" : "limit ±0.06 rad/s"}
      </text>
    </g>
  );
}

function GyroBox({ L, p }: { L: Layout; p: Paint }) {
  const r = L.gyro;
  const narrow = r.w < (L.stacked ? 236 : 118);
  return (
    <g>
      <Box r={r} cls="xd-box-key" />
      <text className="xd-title" x={r.x + P} y={r.y + L.k.tb}>Gyroscope</text>
      <text className="xd-sub" x={L.stacked ? r.x + r.w - P : r.x + P}
        textAnchor={L.stacked ? "end" : "start"} y={L.stacked ? r.y + L.k.tb : rowY(r, L.k, 0)}>
        ω + b (rad/s)
      </text>
      {["x", "y"].map((axis, i) => {
        const x = r.x + (L.stacked ? i * r.w / 2 : 0);
        const y = rowY(r, L.k, L.stacked ? 0 : i + 1);
        return (
          <g key={axis}>
            <text className="xd-sub" x={x + P} y={y}>
              {narrow ? axis : i === 0 ? "ωₓ+bₓ" : "ωᵧ+bᵧ"}
            </text>
            <text className="xd-val" x={x + (L.stacked ? r.w / 2 : r.w) - P}
              y={y} textAnchor="end" ref={(el) => { p.gyroVal[i] = el; }} />
          </g>
        );
      })}
    </g>
  );
}

function AutopilotBoxes({ L, geo, p }: { L: Layout; geo: BarGeo; p: Paint }) {
  const e = L.ekf;
  const r = L.rate;
  const trackW = geo.ekfHalf * 2;
  const bar = geo.bar;
  // The latest EKF estimate is subtracted from each reading before rate control.
  const xc = e.x + 14;
  const y0 = e.y + e.h;
  const y1 = r.y;
  return (
    <g>
      <Box r={e} />
      {/* Title and key for the rows below: the orange tick is the bias, the teal bar the EKF's
          estimate of it. */}
      <EkfHead x0={e.x + P} x1={e.x + e.w - P} y={e.y + L.k.tb} />
      {[0, 1].map((i) => {
        const y = geo.ekfRowY[i];
        const labY = y + bar / 2 + 4;
        return (
          <g key={i}>
            <text className="xd-sub" x={e.x + P} y={labY}>
              {i === 0 ? "eₓ" : "eᵧ"}
            </text>
            <rect className="xd-band" x={geo.ekfTrackX} y={y - 2} width={trackW} height={bar + 4} />
            <rect
              className="xd-estimate"
              x={geo.ekfZero}
              y={y}
              width={0}
              height={bar}
              ref={(el) => {
                p.ekfBar[i] = el;
              }}
            />
            <path className="xd-zero" d={`M${geo.ekfZero} ${y - 2}V${y + bar + 2}`} />
            <rect
              className="xd-computed"
              x={geo.ekfZero - 1}
              y={y - 3}
              width={2}
              height={bar + 6}
              ref={(el) => {
                p.ekfTick[i] = el;
              }}
            />
            {!L.compact && (
              <text
                className="xd-val"
                x={e.x + e.w - P}
                y={labY}
                textAnchor="end"
                ref={(el) => {
                  p.ekfVal[i] = el;
                }}
              />
            )}
          </g>
        );
      })}
      <path className="xd-slow" d={`M${xc} ${y0}V${y1 - 5}`} />
      <path className="xd-head-slow" d={head(xc, y1, "down", 5, 3)} />
      <text className="xd-sub xd-est-text" x={xc + 7} y={L.stacked ? Math.round((y0 + y1) / 2 + 4) : y1 - 3}>
        {e.w >= 205 ? "Corrected gyro = ω + b − e" : "ω + b − e"}
      </text>
      <Box r={r} />
      <text className="xd-title" x={r.x + P} y={r.y + L.k.tb}>
        <Step n={4} />Rate controller
      </text>
      {r.w >= 175 && (
        <text className="xd-sub" x={r.x + r.w - P} y={r.y + L.k.tb} textAnchor="end">rad/s</text>
      )}
      {["x", "y"].map((axis, i) => {
        const x = r.x + P + i * r.w / 2;
        return (
          <g key={axis}>
            <text className="xd-sub" x={x} y={rowY(r, L.k, 0)}>{axis}</text>
            <text className="xd-val" x={x + r.w / 2 - 2 * P} textAnchor="end" y={rowY(r, L.k, 0)}
              ref={(el) => { p.corrVal[i] = el; }} />
          </g>
        );
      })}
      {L.stacked && (
        <text className="xd-sub" x={L.xFast + 8} y={Math.round(e.y + e.h / 2 + 4)}>fast</text>
      )}
    </g>
  );
}

function EkfHead({ x0, x1, y }: { x0: number; x1: number; y: number }) {
  const width = x1 - x0;
  return (
    <g>
      <rect className="xd-estimate" x={x0} y={y - 9} width={9} height={6} />
      <text className="xd-title" x={x0 + 14} y={y}>
        {width >= 215 ? "Estimated gyro bias (EKF)" : width >= 160 ? "EKF bias estimate" : "EKF"}
      </text>
      <rect className="xd-computed" x={x1 - 16} y={y - 11} width={2} height={12} />
      <text className="xd-sub" x={x1} y={y} textAnchor="end">b</text>
    </g>
  );
}

function MotorsBox({ L, n, geo, p }: { L: Layout; n: number; geo: BarGeo; p: Paint }) {
  const r = L.motors!;
  const column=(r.w-8)/n;
  const bottom=geo.motorTop+geo.motorH;
  p.motor.length=n;
  p.motorValues.length=n;
  return <g>
    <Box r={r} />
    <text className="xd-title" x={r.x+P} y={r.y+L.k.tb}>Motors</text>
    {Array.from({length:n},(_,i)=>{
      const cx=r.x+4+(i+.5)*column;
      return <g key={i}>
        <rect x={cx-5} y={geo.motorTop} width="10" height={geo.motorH} fill="var(--gap-rule)" opacity=".55"/>
        <rect className="xd-motor" x={cx-5} width="10" y={bottom-1} height="1" ref={el=>{p.motor[i]=el}}/>
        <text className="xd-sub" textAnchor="middle" x={cx} y={bottom+17}>M{i+1}</text>
        {column>=31 && <text className="xd-val" textAnchor="middle" x={cx} y={bottom+35} ref={el=>{p.motorValues[i]=el}}/>}
      </g>;
    })}
  </g>;
}

function MotionBox({ L, geo, p, clipId }: { L: Layout; geo: BarGeo; p: Paint; clipId: string }) {
  const r = L.motion;
  const [y1, y2, y3] = geo.motionRows;
  const R = geo.horizonR;
  const cx = geo.horizonX;
  const cy = geo.horizonY;
  const lx = geo.legendX;
  const sw = 12; // legend swatch length (compact)
  // Two horizons in a small dial, drawn like the attitude indicator in the telemetry strip: the
  // true horizon (ink, ground half shaded) and the believed one (--gap-believed). The number is the
  // angle between the true and the believed tilt axis, so it is not the difference of two tilts.
  return (
    <g>
      <title>Angle between the true and the believed tilt of the UAV</title>
      <Box r={r} />
      <text className="xd-title" x={r.x + P} y={r.y + L.k.tb}>
        <Step n={5} />
        {/* "5 UAV motion" needs about 102 units at 14 px; narrower boxes (phones) say "Motion". */}
        {r.w >= 102 ? "UAV motion" : "Motion"}
      </text>
      {R >= 10 && (
        <>
          <defs>
            <clipPath id={clipId}>
              <circle cx={0} cy={0} r={R} />
            </clipPath>
          </defs>
          <g transform={`translate(${cx} ${cy})`}>
            <g clipPath={`url(#${clipId})`}>
              <g
                ref={(el) => {
                  p.tiltTrue = el;
                }}
              >
                {/* Ground half: a 2R square under the horizon covers the clipped dial for any roll and
                    for pitch up to the rim. */}
                <rect className="xd-band" x={-R} y={0} width={2 * R} height={2 * R} />
                <path className="xd-true-stroke" d={`M${-R} 0H${R}`} />
              </g>
              <g
                ref={(el) => {
                  p.tiltEst = el;
                }}
              >
                <path className="xd-believed-stroke" d={`M${-R} 0H${R}`} />
              </g>
            </g>
            <circle className="xd-rule" cx={0} cy={0} r={R} />
            <circle className="xd-ink" r={2.25} />
          </g>
        </>
      )}
      {lx !== null ? (
        <>
          <text className="xd-sub" x={lx} y={y1} style={{ fill: "var(--gap-true)" }}>
            true
          </text>
          <text className="xd-sub xd-believed-text" x={lx} y={y2}>
            believed
          </text>
        </>
      ) : (
        <>
          <text className="xd-sub" x={r.x + P} y={y1} style={{ fill: "var(--gap-true)" }}>
            true
          </text>
          <path className="xd-true-stroke" d={`M${r.x + r.w - P - sw} ${y1 - 4}H${r.x + r.w - P}`} />
          <text className="xd-sub xd-believed-text" x={r.x + P} y={y2}>
            believed
          </text>
          <path className="xd-believed-stroke" d={`M${r.x + r.w - P - sw} ${y2 - 4}H${r.x + r.w - P}`} />
        </>
      )}
      <text className="xd-sub" x={r.x + P} y={y3}>
        {r.w >= 102 ? "tilt error" : "off by"}
      </text>
      <text
        className="xd-val xd-strong"
        x={r.x + r.w - P}
        y={y3}
        textAnchor="end"
        ref={(el) => {
          p.tiltErrVal = el;
        }}
      />
    </g>
  );
}
