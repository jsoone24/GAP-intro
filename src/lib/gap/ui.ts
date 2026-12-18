// Shared class strings for every interactive control and text role on the page. Components import
// these instead of writing their own, so a tab, a segmented choice or a button looks the same in
// every section. Tailwind sees the full strings here, so they are safe to concatenate.

export const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-accent focus-visible:outline-solid";

export const MOTION_CTRL = "transition-[color,background-color,border-color,text-decoration-color,transform] duration-(--motion-fast) ease-(--motion-ease) active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100";

/** Joined segmented control (speed, platform, filter). Wrap buttons in SEG_GROUP; mark the chosen one with aria-pressed.
 *  Buttons are 42px tall so the group, with its 1px frame, is 44px outside like every other control.
 *  The chosen button is muted with a 2px ink underline (an inset rule, not a shadow), so the solid ink fill stays
 *  unique to BTN_PRIMARY (play / pause). Hover on the others only tints the text toward ink. */
export const SEG_GROUP = "inline-flex border border-control-border";
export const SEG_BTN =
  "min-h-[42px] min-w-11 cursor-pointer border-l border-control-border px-3 text-sm tabular-nums first:border-l-0 " +
  "aria-pressed:bg-muted aria-pressed:font-semibold aria-pressed:text-foreground aria-pressed:shadow-[inset_0_-2px_0_var(--foreground)] " +
  "not-aria-pressed:text-muted-foreground not-aria-pressed:hover:bg-muted/50 not-aria-pressed:hover:text-foreground " +
  "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-accent focus-visible:outline-solid " + MOTION_CTRL;
/** Small text label placed before a SEG_GROUP. */
export const SEG_LABEL = "text-sm text-muted-foreground";

/** Underline tabs (role="tablist" / role="tab"; selection via aria-selected). */
export const TAB_LIST = "flex flex-wrap border-b border-border";
/** Tab list of an unframed figure: the first tab label starts flush with the figure edge. Framed
 *  figures (console) keep TAB_LIST, whose first tab sits on the frame's inset. */
export const TAB_LIST_FLUSH = TAB_LIST + " [&>[role=tab]:first-child]:pl-0";
export const TAB_BTN =
  "-mb-px min-h-11 cursor-pointer border-b-2 border-transparent px-4 text-base text-muted-foreground hover:text-foreground " +
  "aria-selected:border-foreground aria-selected:font-semibold aria-selected:text-foreground " +
  "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-accent focus-visible:outline-solid " + MOTION_CTRL;

/** Bordered secondary button. */
export const BTN =
  "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2 border border-control-border bg-background px-3 text-sm text-foreground hover:bg-muted " +
  "aria-disabled:cursor-not-allowed aria-disabled:opacity-40 disabled:cursor-not-allowed disabled:opacity-40 " +
  FOCUS + " " + MOTION_CTRL;
/** Filled ink button, for the single primary action of a block. */
export const BTN_PRIMARY =
  "inline-flex min-h-11 min-w-24 cursor-pointer items-center justify-center gap-2 border border-foreground bg-foreground px-4 text-sm font-semibold text-background " +
  "hover:bg-foreground/85 hover:border-foreground/85 " + FOCUS + " " + MOTION_CTRL;
export const RANGE =
  "relative block h-11 w-full min-w-0 cursor-pointer appearance-none bg-transparent disabled:cursor-not-allowed " +
  "[&::-webkit-slider-runnable-track]:h-3 [&::-webkit-slider-runnable-track]:bg-transparent " +
  "[&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:bg-transparent " +
  "[&::-moz-range-track]:h-3 [&::-moz-range-track]:bg-transparent " +
  "[&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-transparent " +
  FOCUS;
/** Underlined text button for minor actions. */
export const LINK_BTN =
  "inline-flex min-h-11 cursor-pointer items-center px-1.5 text-sm text-foreground underline decoration-muted-foreground underline-offset-4 hover:decoration-foreground " +
  FOCUS + " " + MOTION_CTRL;

/** Text roles outside `.prose` (inside `not-prose`). Body matches the prose paragraph colour. */
export const TEXT_BODY = "text-lg leading-[1.6] text-(--tw-prose-body)";
export const TEXT_SECONDARY = "text-sm leading-normal text-muted-foreground";
export const TEXT_LABEL = "text-sm font-medium text-foreground";
/** Figure caption below a chart or diagram, aligned to the figure's left edge. */
export const CAPTION = "mt-3 text-sm leading-normal text-muted-foreground";
/** Source / provenance line under a caption: 4px below it. */
export const CAPTION_SOURCE = "mt-1 block text-sm leading-normal text-muted-foreground";
