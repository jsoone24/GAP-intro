// Small chart helpers shared by the three motivation figures (SignalRates, Preliminary,
// HoverTrajectories). Local to this folder on purpose: src/lib/** belongs to the foundation.
// Charts are SVG drawn at the container's measured pixel width, so text stays at its CSS size
// (12px ticks, 14px labels) at every width; theme colours come from CSS variables.
//
// Server render and first paint: the width is not known yet (null). Each figure then renders a
// phone and a desktop variant at fixed widths and lets a CSS container query show the right one,
// in a box whose height CSS already knows (`fluidSvg`). The layout is final before hydration, so
// nothing below the figure moves when the measured render replaces the variants.
import { useEffect, useState, type RefObject } from "react";
import { MINUS } from "../../lib/gap/format";

/** Container width in CSS pixels, updated on resize; null until the container is measured. */
export function useMeasuredWidth(ref: RefObject<HTMLElement | null>): number | null {
  const [w, setW] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 0) setW((prev) => (prev === null || Math.abs(prev - next) >= 1 ? next : prev));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

/** Phone width the first-paint variants are drawn at (a 390px screen minus the 1.5rem margins). */
export const PHONE_W = 342;

/**
 * Props for an <svg> drawn at `w` x `h`. Measured: exactly that size. Fluid (first paint): full
 * width of its box at a fixed height (or a CSS height passed in `heightClass`), content scaled to
 * fit and pinned top left, so the box has its final size before the width is known.
 */
export function svgBox(w: number, h: number, fluid: boolean, heightClass = "") {
  return fluid
    ? {
        width: "100%",
        height: heightClass ? undefined : h,
        viewBox: `0 0 ${w} ${h}`,
        preserveAspectRatio: "xMinYMin meet",
        className: "block overflow-visible tabular-nums " + heightClass,
      }
    : {
        width: w,
        height: h,
        viewBox: `0 0 ${w} ${h}`,
        className: "block h-auto max-w-full overflow-visible tabular-nums",
      };
}

export type Scale =((v: number) => number) & { d0: number; d1: number; r0: number; r1: number };

export function scale(d0: number, d1: number, r0: number, r1: number): Scale {
  const k = (r1 - r0) / (d1 - d0);
  // Rounded to 0.1 px: the figures are server-rendered, and long floats in every attribute add up.
  const f = ((v: number) => Math.round((r0 + (v - d0) * k) * 10) / 10) as Scale;
  f.d0 = d0;
  f.d1 = d1;
  f.r0 = r0;
  f.r1 = r1;
  return f;
}

// Path markup is kept small (these figures are server-rendered into the page twice, a phone and a
// desktop variant): points are simplified in screen pixels (Douglas-Peucker, `TOL_PX`), rounded to
// 0.1 px, and written as relative moves between the rounded points, so nothing drifts.
export type Px = [number, number];
const TOL_PX = 0.35;

/** Douglas-Peucker simplification of a pixel polyline; keeps both ends. */
export function simplifyPx(pts: Px[], tol = TOL_PX): Px[] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  const tol2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = pts[a];
    const dx = pts[b][0] - ax;
    const dy = pts[b][1] - ay;
    const len2 = dx * dx + dy * dy;
    let worst = -1;
    let wd = tol2;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0] - ax;
      const py = pts[i][1] - ay;
      let d2: number;
      if (len2 === 0) d2 = px * px + py * py;
      else {
        const u = Math.max(0, Math.min(1, (px * dx + py * dy) / len2));
        const ex = px - u * dx;
        const ey = py - u * dy;
        d2 = ex * ex + ey * ey;
      }
      if (d2 > wd) {
        wd = d2;
        worst = i;
      }
    }
    if (worst > 0) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

const t10 = (v: number) => Math.round(v * 10);
const f10 = (n: number) => {
  // n tenths of a pixel -> shortest decimal text ("12.3", "-0.4", "7")
  const s = (Math.abs(n) / 10).toString();
  return (n < 0 ? "-" : "") + (s.startsWith("0.") ? s.slice(1) : s);
};
/** Joins two numbers; a minus sign separates them by itself. */
const join = (a: string, b: string) => (a && !b.startsWith("-") ? a + " " + b : a + b);
const pair = (a: number, b: number) => join(f10(a), f10(b));

/**
 * Compact SVG path data for pixel polylines: simplified, 0.1 px precision, relative moves. Each
 * polyline starts with an absolute "M"; `close` appends "Z" to each.
 */
export function pxPath(polys: Px[][], tol = TOL_PX, close = false): string {
  let d = "";
  for (const poly of polys) {
    const pts = simplifyPx(poly, tol);
    if (!pts.length) continue;
    let px = t10(pts[0][0]);
    let py = t10(pts[0][1]);
    d += "M" + pair(px, py);
    let seg = "";
    for (let i = 1; i < pts.length; i++) {
      const x = t10(pts[i][0]);
      const y = t10(pts[i][1]);
      if (x === px && y === py) continue;
      const p = pair(x - px, y - py);
      seg = join(seg, p);
      px = x;
      py = y;
    }
    if (seg) d += "l" + seg;
    if (close) d += "Z";
  }
  return d;
}

/** Polyline path through (xs[i], ys[i]) for xs within [lo, hi] (inclusive). */
export function linePath(xs: number[], ys: number[], sx: Scale, sy: Scale, lo = -Infinity, hi = Infinity): string {
  const pts: Px[] = [];
  for (let i = 0; i < xs.length; i++) {
    if (xs[i] < lo || xs[i] > hi) continue;
    pts.push([sx(xs[i]), sy(ys[i])]);
  }
  return pxPath([pts]);
}

/** Closed band between lower and upper series. */
export function bandPath(xs: number[], lo: number[], hi: number[], sx: Scale, sy: Scale, tMin = -Infinity, tMax = Infinity): string {
  const idx = xs.map((_, i) => i).filter((i) => xs[i] >= tMin && xs[i] <= tMax);
  if (idx.length < 2) return "";
  // Simplify each edge on its own, so the band's ends stay exact.
  const top = simplifyPx(idx.map((i) => [sx(xs[i]), sy(hi[i])] as Px));
  const bot = simplifyPx(idx.slice().reverse().map((i) => [sx(xs[i]), sy(lo[i])] as Px));
  return pxPath([[...top, ...bot]], 0, true);
}

/** Linear interpolation in an ascending series. */
export function lerpAt(xs: number[], ys: number[], x: number): number {
  if (x <= xs[0]) return ys[0];
  const n = xs.length;
  if (x >= xs[n - 1]) return ys[n - 1];
  let i = 0;
  while (xs[i + 1] < x) i++;
  const w = (x - xs[i]) / (xs[i + 1] - xs[i]);
  return ys[i] + w * (ys[i + 1] - ys[i]);
}

/** Tick label: fixed decimals, true minus, no "-0". */
export function num(v: number, d = 0): string {
  const s = Math.abs(v).toFixed(d);
  return (v < 0 && Number(s) !== 0 ? MINUS : "") + s;
}

/** Element-wise helpers for mean ± std bands. */
export const plus = (a: number[], b: number[], k = 1) => a.map((v, i) => v + k * b[i]);
export const minus = (a: number[], b: number[], k = 1) => a.map((v, i) => v - k * b[i]);
