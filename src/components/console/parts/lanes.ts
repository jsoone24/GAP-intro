// Time lanes for the telemetry strip: computed bias and the EKF's estimate per axis, and the true
// distance to the target, over the whole episode on one time axis. Painted in three offscreen
// layers (frame, faint series, full series); each clock tick blits them with the full series cut
// at the playhead, so the resting frame shows the whole run at low emphasis.
import { createSample, sampleAt, type Episode } from "../../../lib/flight/episode";
import {
  alpha,
  label,
  makeLayer,
  niceStep,
  num,
  ticks,
  type Layer,
  type Palette,
} from "./canvas";
import { closestApproach, entryMarkTime } from "./info";

export type LaneKind = "bx" | "by" | "difference" | "dist";

export const BIAS_LIMIT = 0.06;
const BIAS_RANGE = 0.075;

export interface LaneBox {
  kind: LaneKind;
  top: number;
  h: number;
  /** value -> y (CSS px) */
  y: (v: number) => number;
  min: number;
  max: number;
}

export interface LaneLayout {
  w: number;
  h: number;
  left: number;
  right: number;
  axisY: number;
  t0: number;
  t1: number;
  x: (t: number) => number;
  lanes: LaneBox[];
}

export const GUTTER_L = 34;
export const GUTTER_R = 78;
const AXIS_H = 18;
const GAP = 8;

export function layoutLanes(
  ep: Episode,
  kinds: LaneKind[],
  w: number,
  h: number,
  gutterR = GUTTER_R,
): LaneLayout {
  const t0 = ep.t[0];
  const t1 = ep.t[ep.t.length - 1];
  const left = kinds.includes("difference") ? (w < 360 ? 38 : 54) : GUTTER_L;
  const right = w - gutterR;
  const x = (t: number) => left + ((t - t0) / (t1 - t0)) * (right - left);
  const n = kinds.length;
  const laneH = (h - AXIS_H - GAP * (n - 1)) / n;
  let dmax = 0;
  for (const d of ep.dist) if (d > dmax) dmax = d;
  // Headroom over the curve; a miss keeps a clear strip at the top for the "closest" key.
  const head =
    ep.outcome === "success"
      ? 1.08
      : Math.min(1.6, Math.max(1.08, 1 / (1 - 17 / Math.max(laneH - 6, 40))));
  const lanes = kinds.map((kind, i): LaneBox => {
    const top = i * (laneH + GAP);
    const min = kind === "dist" ? 0 : -BIAS_RANGE;
    const max = kind === "dist" ? dmax * head : BIAS_RANGE;
    const pad = kind === "dist" ? 3 : 0;
    return {
      kind,
      top,
      h: laneH,
      min,
      max,
      y: (v: number) =>
        top + pad + (1 - (v - min) / (max - min)) * (laneH - 2 * pad),
    };
  });
  return { w, h, left, right, axisY: h - AXIS_H, t0, t1, x, lanes };
}

/** Frame: limit bands, zero lines, distance ticks, time axis, t = 0, entry, lane names. */
export function paintFrame(
  L: Layer,
  lay: LaneLayout,
  ep: Episode,
  p: Palette,
  compact: boolean,
): void {
  const ctx = L.ctx;
  const { left, right } = lay;
  const entry = entryMarkTime(ep);

  for (const lane of lay.lanes) {
    if (lane.kind === "dist") {
      const step = niceStep(maxOf(ep.dist), lane.h < 70 ? 2 : 3);
      ctx.lineWidth = 1;
      ctx.strokeStyle = alpha(p.rule, 0.7);
      ctx.beginPath();
      for (const v of ticks(0, lane.max, step)) {
        const y = Math.round(lane.y(v)) + 0.5;
        ctx.moveTo(left, y);
        ctx.lineTo(right, y);
        label(ctx, num(v), left - 6, y, p, { align: "right", halo: false });
      }
      ctx.stroke();
      // Target radius: a solid reference line.
      const y10 = Math.round(lane.y(10)) + 0.5;
      ctx.strokeStyle = p.target;
      ctx.beginPath();
      ctx.moveTo(left, y10);
      ctx.lineTo(right, y10);
      ctx.stroke();
      // The "10 m" label is painted per frame on a plate (paintTargetLabel), over the playhead.
      if (ep.outcome !== "success") {
        const c = closestApproach(ep);
        const cx = lay.x(c.t);
        const cy = lane.y(c.d);
        ctx.beginPath();
        ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = p.fg;
        ctx.stroke();
        // Label it where the curve is not: beside the ring first, else keyed in a corner.
        const text = `closest ${num(c.d, 1)} m`;
        ctx.font = `400 14px ${p.font}`;
        const tw = ctx.measureText(text).width;
        const top = lane.top + 2;
        const bot = lane.top + lane.h - 2;
        // Box [x0, x1] x [y0, y1] free of the distance curve?
        const clear = (x0: number, y0: number, x1: number, y1: number) => {
          if (x0 < left + 2 || x1 > right - 2 || y0 < top || y1 > bot)
            return false;
          for (let k = 0; k < ep.t.length; k++) {
            const px = lay.x(ep.t[k]);
            if (px < x0 - 3 || px > x1 + 3) continue;
            const py = lane.y(ep.dist[k]);
            if (py >= y0 - 3 && py <= y1 + 3) return false;
          }
          return true;
        };
        type Spot = { x: number; y: number; key: boolean };
        const spots: Spot[] = [
          { x: cx + 8, y: cy - 12, key: false },
          { x: cx - 8 - tw, y: cy - 12, key: false },
          { x: cx + 8, y: cy + 12, key: false },
          { x: right - 4 - tw, y: lane.top + 9, key: true },
          { x: right - 4 - tw, y: lane.top + lane.h * 0.45, key: true },
        ];
        const spot =
          spots.find((o) =>
            clear(o.key ? o.x - 13 : o.x, o.y - 7, o.x + tw, o.y + 7),
          ) ?? spots[3];
        if (spot.key) {
          // A second ring keys the label to the mark on the curve.
          ctx.beginPath();
          ctx.arc(spot.x - 9, spot.y, 3.5, 0, Math.PI * 2);
          ctx.stroke();
        }
        label(ctx, text, spot.x, spot.y, p, { align: "left", color: p.fg });
      }
    } else {
      // Only the action is bounded. Its difference from the estimate can exceed the band.
      if (lane.kind !== "difference") {
        ctx.fillStyle = p.surface;
        ctx.fillRect(left, lane.y(BIAS_LIMIT), right - left, lane.y(-BIAS_LIMIT) - lane.y(BIAS_LIMIT));
      }
      ctx.strokeStyle = alpha(p.rule, 0.9);
      ctx.lineWidth = 1;
      ctx.beginPath();
      const y0 = Math.round(lane.y(0)) + 0.5;
      ctx.moveTo(left, y0);
      ctx.lineTo(right, y0);
      ctx.stroke();
      const name = lane.kind === "difference" ? "b − e" : lane.kind === "bx" ? "x" : "y";
      if (left >= 54 && lane.h >= 76) {
        for (const value of [-BIAS_LIMIT, BIAS_LIMIT]) {
          label(ctx, num(value, 2), left - 8, lane.y(value), p, {
            align: "right", color: p.muted, halo: false,
          });
        }
      }
      label(ctx, name, left - 8, lane.top + lane.h / 2, p, {
        align: "right", color: p.fg, halo: false,
      });
    }
  }
  // After entry (the policy has stopped): a light wash.
  if (entry !== null) {
    const xe = lay.x(entry);
    for (const lane of lay.lanes) {
      ctx.fillStyle = alpha(p.rule, 0.35);
      ctx.fillRect(xe, lane.top, right - xe, lane.h);
    }
  }

  // Time axis.
  const span = lay.t1 - lay.t0;
  const step = niceStep(span, Math.max(2, Math.min(compact ? 4 : 7, Math.floor((right - left) / 48))));
  const tt = ticks(lay.t0, lay.t1, step);
  ctx.strokeStyle = alpha(p.rule, 1);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left, lay.axisY + 0.5);
  ctx.lineTo(right, lay.axisY + 0.5);
  ctx.stroke();
  tt.forEach((t, k) => {
    const x = Math.round(lay.x(t)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, lay.axisY);
    ctx.lineTo(x, lay.axisY + 4);
    ctx.stroke();
    const last = k === tt.length - 1;
    label(ctx, last ? `${num(t)} s` : num(t), x, lay.axisY + 11, p, {
      align: "center",
      halo: false,
    });
  });

  // t = 0 and entry: verticals through every lane.
  const x0 = Math.round(lay.x(0)) + 0.5;
  ctx.strokeStyle = alpha(p.fg, 0.35);
  ctx.beginPath();
  for (const lane of lay.lanes) {
    ctx.moveTo(x0, lane.top);
    ctx.lineTo(x0, lane.top + lane.h);
  }
  ctx.stroke();
  if (entry !== null) {
    const xe = Math.round(lay.x(entry)) + 0.5;
    ctx.strokeStyle = p.target;
    ctx.beginPath();
    for (const lane of lay.lanes) {
      ctx.moveTo(xe, lane.top);
      ctx.lineTo(xe, lane.top + lane.h);
    }
    ctx.moveTo(xe, lay.axisY);
    ctx.lineTo(xe, lay.axisY + 5);
    ctx.stroke();
  }
}

/**
 * The 10 m target radius label in the distance lane, painted per frame after the playhead on a
 * solid plate, so neither the t = 0 line nor the playhead runs through the text.
 */
export function paintTargetLabel(
  ctx: CanvasRenderingContext2D,
  lay: LaneLayout,
  p: Palette,
): void {
  const lane = lay.lanes.find((l) => l.kind === "dist");
  if (!lane) return;
  const text = "10 m";
  ctx.font = `400 14px ${p.font}`;
  const tw = ctx.measureText(text).width;
  const x0 = lay.left + 4;
  const y = Math.round(lane.y(10)) - 9;
  ctx.fillStyle = p.bg;
  ctx.fillRect(x0 - 2, y - 7, tw + 4, 14);
  label(ctx, text, x0, y, p, { align: "left", color: p.target, halo: false });
}

/** Series, faint or full. */
export function paintSeries(
  L: Layer,
  lay: LaneLayout,
  ep: Episode,
  p: Palette,
  faint: boolean,
): void {
  const ctx = L.ctx;
  ctx.lineJoin = "round";
  ctx.lineCap = "butt";
  const a = faint ? 0.3 : 1;
  for (const lane of lay.lanes) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(lay.left, lane.top - 2, lay.right - lay.left, lane.h + 4);
    ctx.clip();
    if (lane.kind === "dist") {
      ctx.strokeStyle = alpha(p.true, faint ? 0.25 : 1);
      ctx.lineWidth = 1.5;
      line(ctx, ep.t, ep.dist, lay.x, lane.y);
    } else if (lane.kind === "difference") {
      const diff = biasDifference(ep);
      ctx.lineWidth = 1.65;
      ctx.strokeStyle = alpha(p.fg, a);
      line(ctx, diff.t, diff.x, lay.x, lane.y);
      ctx.strokeStyle = alpha(p.believed, a);
      line(ctx, diff.t, diff.y, lay.x, lane.y);
    } else {
      const est = lane.kind === "bx" ? ep.ekf_bias.x : ep.ekf_bias.y;
      ctx.strokeStyle = alpha(p.estimate, a);
      ctx.lineWidth = 1.5;
      line(ctx, ep.t, est, lay.x, lane.y);
      // Computed bias: a step, held between decisions (0 before the first one).
      const col = lane.kind === "bx" ? 1 : 2;
      ctx.strokeStyle = alpha(p.computed, faint ? 0.35 : 1);
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      let v = 0;
      ctx.moveTo(lay.x(lay.t0), lane.y(0));
      for (const st of ep.bias_steps) {
        const x = lay.x(st[0]);
        ctx.lineTo(x, lane.y(v));
        v = st[col];
        ctx.lineTo(x, lane.y(v));
      }
      ctx.lineTo(lay.x(lay.t1), lane.y(v));
      ctx.stroke();
    }
    ctx.restore();
  }
}

// Preserve both sides of every action step, even when the decision falls between EKF samples.
export function biasDifference(ep: Episode) {
  const t: number[] = [], x: number[] = [], y: number[] = [];
  const sample = createSample();
  let next = 0, bx = 0, by = 0;
  function point(time: number, ex: number, ey: number) {
    t.push(time);
    x.push(bx - ex);
    y.push(by - ey);
  }
  for (let i = 0; i < ep.t.length; i++) {
    while (next < ep.bias_steps.length && ep.bias_steps[next][0] <= ep.t[i]) {
      const [time, newX, newY] = ep.bias_steps[next++];
      const e = sampleAt(ep, time, sample).ekfBias;
      point(time, e.x, e.y);
      bx = newX;
      by = newY;
      point(time, e.x, e.y);
    }
    point(ep.t[i], ep.ekf_bias.x[i], ep.ekf_bias.y[i]);
  }
  return { t, x, y };
}

function line(
  ctx: CanvasRenderingContext2D,
  t: number[],
  v: number[],
  X: (t: number) => number,
  Y: (v: number) => number,
) {
  ctx.beginPath();
  ctx.moveTo(X(t[0]), Y(v[0]));
  for (let i = 1; i < t.length; i++) ctx.lineTo(X(t[i]), Y(v[i]));
  ctx.stroke();
}

export function makeLaneLayers(
  w: number,
  h: number,
  prev: { frame: Layer | null; faint: Layer | null; full: Layer | null },
) {
  return {
    frame: makeLayer(w, h, undefined, prev.frame),
    faint: makeLayer(w, h, undefined, prev.faint),
    full: makeLayer(w, h, undefined, prev.full),
  };
}

function maxOf(a: ArrayLike<number>): number {
  let m = 0;
  for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i];
  return m;
}
