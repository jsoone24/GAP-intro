// Shared pieces of the 02 Evidence figures (Hypotheses, PredictableDrift): class strings that
// mirror Figure.astro's grammar (takeaway title, drawing, transport 16px under it, caption, source),
// and two small SVG helpers.
import type { Scale } from "../../motivation/lib";

/** Takeaway title, caption and source, as in Figure.astro. */
export const FIG_TITLE =
  "m-0 mb-4 max-w-[48rem] text-xl leading-7 font-semibold text-balance text-foreground";
export const FIG_TEXT =
  "block text-sm leading-[1.3125rem] text-muted-foreground text-pretty";
export const FIG_SOURCE = "mt-1 block text-xs leading-4 text-muted-foreground";

/** SVG text roles. */
export const T = {
  tick: "text-xs fill-muted-foreground",
  label: "text-xs fill-foreground",
  value: "text-xs fill-muted-foreground",
  halo: "[paint-order:stroke] stroke-background stroke-[4px] [stroke-linejoin:round]",
  grid: "stroke-gap-rule stroke-1",
  axis: "stroke-muted-foreground stroke-1",
};

/** SVG box: exact size when measured; at first paint (server render) full width, fixed height, scaled to fit. */
export function frame(w: number, h: number, fluid: boolean) {
  return {
    width: fluid ? "100%" : w,
    height: h,
    viewBox: `0 0 ${w} ${h}`,
    preserveAspectRatio: "xMinYMin meet",
    className: "block overflow-visible tabular-nums",
  };
}

/** Reveal: the unplayed part of a series stays visible at low emphasis. */
export const UNPLAYED = "opacity-25 dark:opacity-40";

/** Step path through samples held until the next one (estimates published at intervals). */
export function stepPath(
  xs: number[],
  ys: number[],
  sx: Scale,
  sy: Scale,
  hi = Infinity,
): string {
  let d = "";
  let lastY = 0;
  for (let i = 0; i < xs.length; i++) {
    if (xs[i] > hi) break;
    const x = sx(xs[i]);
    const y = sy(ys[i]);
    if (!d) d = `M${x} ${y}`;
    else d += `H${x}V${y}`;
    lastY = y;
  }
  void lastY;
  return d;
}

/** Four-point star centred at (x, y), outer radius r: the page's mark for a measured threshold crossing. */
export function starPath(x: number, y: number, r: number): string {
  const i = r * 0.32;
  const p = (a: number, rr: number) =>
    `${(x + rr * Math.sin(a)).toFixed(1)} ${(y - rr * Math.cos(a)).toFixed(1)}`;
  const pts: string[] = [];
  for (let k = 0; k < 8; k++) pts.push(p((k * Math.PI) / 4, k % 2 ? i : r));
  return "M" + pts.join("L") + "Z";
}

/** Reads ?v= and ?t= on the lab page only (a pause at a chosen frame for screenshots). */
export function labQuery(): { v: string | null; t: number | null } {
  if (typeof location === "undefined" || !location.pathname.includes("/lab/"))
    return { v: null, t: null };
  const q = new URLSearchParams(location.search);
  const t = q.get("t");
  return { v: q.get("v"), t: t === null ? null : Number(t) };
}
