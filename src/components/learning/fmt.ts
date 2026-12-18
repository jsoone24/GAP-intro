// Local number helpers for the learning figures (format.ts has no signed / plus-sign variant).
import { MINUS, NBSP } from "../../lib/gap/format";

/** Fixed decimals with a true minus; "+" for positives when `plus`. Rounds -0 to 0. */
export function num(v: number, d = 1, plus = false): string {
  const r = Number(v.toFixed(d));
  if (r === 0) return (0).toFixed(d);
  return (r < 0 ? MINUS : plus ? "+" : "") + Math.abs(r).toFixed(d);
}

/** Number and unit joined by a non-breaking space. */
export function withUnit(v: number, u: string, d = 1, plus = false): string {
  return `${num(v, d, plus)}${NBSP}${u}`;
}

/** Thousands separator: 16750 -> "16,750". */
export const thousands = (n: number): string => n.toLocaleString("en-US");
