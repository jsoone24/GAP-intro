// Text roles shared by the evaluation figures (section 05). Every figure: a takeaway title (one
// line, its key word in the semantic colour that marks the same thing in the drawing), the drawing,
// a transport row only where there is time, a one-sentence caption, and a muted provenance line.

/** Takeaway title above a figure or a figure panel. */
export const FIG_TITLE = "m-0 text-base leading-snug font-semibold text-foreground text-pretty";

/** Chart axes, one style for every chart (RQ1-RQ6, training curves). */
export const AXIS_TICK = "text-xs leading-4 text-muted-foreground tabular-nums whitespace-nowrap";
export const AXIS_TITLE = "text-xs leading-4 text-muted-foreground";
export const AXIS_LINE = "border-gap-rule";
export const GRID = "bg-gap-rule";
export const AXIS_SVG = { fontSize: 12, fill: "var(--muted-foreground)" } as const;
export const TICK_SVG = { stroke: "var(--gap-rule)", len: 4 } as const;

/** Muted provenance line under a figure title or above a drawing (RQ1). The line under a caption
 *  uses CAPTION_SOURCE (ui.ts), the caption's own 68ch measure. */
export const FIG_SOURCE = "m-0 mt-1 text-xs leading-normal text-muted-foreground max-w-[68ch]";
/** Key words in a title (same colour as the marks they name). */
export const KEY = {
  target: "text-gap-target",
  computed: "text-gap-computed",
  estimate: "text-gap-estimate",
} as const;
/** Native range input used as a scrubber in the evaluation figures. */
export const RANGE =
  "h-11 w-full min-w-0 cursor-pointer accent-[var(--foreground)] " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-accent focus-visible:outline-solid";

/** `?t=0..1` on the lab page freezes every evaluation figure at that fraction of its clock. */
export function frozenFraction(): number | null {
  if (typeof location === "undefined") return null;
  const v = new URLSearchParams(location.search).get("t");
  if (v === null) return null;
  const f = Number(v);
  return Number.isFinite(f) ? Math.min(1, Math.max(0, f)) : null;
}
