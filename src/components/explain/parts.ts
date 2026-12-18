// Small helpers shared by the explanatory diagrams (console/LoopDiagram.tsx, ControlPipeline,
// ThreatModel). Geometry only; styling lives in ./diagram.css.
import { MINUS, NBSP } from "../../lib/gap/format";

export type Dir = "right" | "left" | "up" | "down";

/** Filled arrowhead with its tip at (x, y), pointing `dir`. Length 6, half-width 3.25. */
export function head(x: number, y: number, dir: Dir, len = 6, half = 3.25): string {
  switch (dir) {
    case "right":
      return `M${x} ${y}L${x - len} ${y - half}L${x - len} ${y + half}Z`;
    case "left":
      return `M${x} ${y}L${x + len} ${y - half}L${x + len} ${y + half}Z`;
    case "up":
      return `M${x} ${y}L${x - half} ${y + len}L${x + half} ${y + len}Z`;
    case "down":
      return `M${x} ${y}L${x - half} ${y - len}L${x + half} ${y - len}Z`;
  }
}

/** Signed number with a true minus and an explicit plus: 0.052 -> "+0.052", -0.06 -> "−0.060". */
export function signed(v: number, d = 3): string {
  const r = Number(v.toFixed(d));
  if (r === 0) return (0).toFixed(d);
  return (r < 0 ? MINUS : "+") + Math.abs(r).toFixed(d);
}

/** Degrees without decimals: 41.8 -> "42°". */
export function deg(v: number): string {
  const r = Math.round(v);
  return (r < 0 ? MINUS : "") + Math.abs(r) + "°";
}

/** Value and unit joined by a non-breaking space. */
export function withUnit(v: string, u: string): string {
  return v + NBSP + u;
}

/** Clamp to [lo, hi]. */
export const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
