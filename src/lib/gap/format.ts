// Shared number formatting. One style everywhere: "85.1%" (no space, like the paper), a
// non-breaking space between a number and its unit ("10 m", "16.0 s") so they never split across
// lines, and a true minus sign for negatives.

export const NBSP = " ";
export const MINUS = "−";

const signed = (v: number, d: number) => (v < 0 ? MINUS : "") + Math.abs(v).toFixed(d);

/** 85.1 -> "85.1%" */
export const pct = (v: number, d = 1): string => `${v.toFixed(d)}%`;

/** k of n as a percentage, e.g. (20, 24) -> "83.3%"; "n/a" when n is 0. */
export const pctOf = (k: number, n: number, d = 1): string => (n > 0 ? pct((100 * k) / n, d) : "n/a");

/** Number plus unit joined by a non-breaking space: (10, "m", 0) -> "10 m". */
export const unit = (v: number, u: string, d = 1): string => `${signed(v, d)}${NBSP}${u}`;

export const sec = (v: number, d = 1): string => unit(Math.abs(v) < 0.5 * 10 ** -d ? 0 : v, "s", d);
export const metres = (v: number, d = 1): string => unit(v, "m", d);
export const rads = (v: number, d = 3): string => unit(v, "rad/s", d);

/** Thousands separator: 1200 -> "1,200". */
export const count = (n: number): string => n.toLocaleString("en-US");
