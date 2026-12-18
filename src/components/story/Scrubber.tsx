import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { useClock, type SharedClock } from "../../lib/gap/clock";
import { NBSP } from "../../lib/gap/format";
import { BTN, BTN_PRIMARY, RANGE } from "../../lib/gap/ui";
import { inspect, userSeek, userToggle } from "./useFigureClock";

export interface ScrubberProps {
  clock: SharedClock;
  label: string;
  what: string;
  min?: number;
  max?: number;
  preroll?: number;
  toData?: (time: number) => number;
  fromData?: (seconds: number) => number;
  format?: (seconds: number) => string;
  ticks?: { t: number; label?: string; strong?: boolean }[];
  steps?: {
    prev(): void;
    next(): void;
    canPrev: boolean;
    canNext: boolean;
    label: string;
    hidden?: boolean;
  };
  onSeek?: (time: number) => void;
  onToggle?: () => void;
  playing?: boolean;
  playKeyShortcuts?: string;
  afterPlay?: ReactNode;
  stackOnMobile?: boolean;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  disabled?: boolean;
  framed?: boolean;
  className?: string;
  children?: ReactNode;
}

const identity = (time: number) => time;
const decimal = (seconds: number) => seconds.toFixed(1).replace("-", "−");
const readout = (value: string, total: string) => `t${NBSP}=${NBSP}${value}${NBSP}s / ${total}${NBSP}s`;
const valueText = (value: string, total: string) => `${value} seconds of ${total}`;

export default function Scrubber({
  clock, label, what, min, max, preroll = 0, toData = identity, fromData = identity, format = decimal,
  ticks, steps, onSeek = (time) => userSeek(clock, time), onToggle = () => userToggle(clock),
  playing, playKeyShortcuts, afterPlay, stackOnMobile, onDragStart, onDragEnd, disabled, framed, className = "", children,
}: ScrubberProps) {
  const { t0, t1 } = useClock(clock, { time: false });
  const start = (min ?? t0) + preroll;
  const end = max ?? t1;
  const total = format(toData(end));
  const first = format(toData(start));
  // Widest readout, digits as 0 (tabular): an invisible sizer under the live text reserves exactly
  // that width, so the row never shifts while the time changes.
  const widest = readout((first.length > total.length ? first : total).replace(/\d/g, "0"), total);
  const position = (time: number) => end > start && time >= start ? `${100 * (time - start) / (end - start)}%` : "0%";
  const action = (time: number) => (playing ?? clock.playing) ? "Pause" : time >= end ? "Replay" : "Play";
  const button = useRef<HTMLButtonElement>(null);
  const range = useRef<HTMLInputElement>(null);
  const played = useRef<HTMLDivElement>(null);
  const output = useRef<HTMLSpanElement>(null);
  const dragging = useRef(false);

  useEffect(() => {
    const paint = (time: number) => {
      const value = format(toData(time));
      if (range.current) {
        if (!dragging.current) range.current.value = String(time);
        range.current.setAttribute("aria-valuetext", valueText(value, total));
      }
      if (played.current) played.current.style.width = position(time);
      if (output.current) output.current.textContent = readout(value, total);
      const verb = action(time);
      if (button.current && button.current.textContent !== verb) {
        button.current.textContent = verb;
        button.current.setAttribute("aria-label", `${verb} ${what}`);
      }
    };
    paint(clock.t);
    return clock.subscribe(paint);
  }, [clock, start, end, toData, format, total, what, playing]);

  const finishDrag = () => {
    if (!dragging.current) return;
    dragging.current = false;
    if (range.current) range.current.value = String(clock.t);
    onDragEnd?.();
  };
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    const step = event.shiftKey ? 5 : 1;
    let delta: number;
    switch (event.key) {
      case " ": case "k":
        event.preventDefault();
        return onToggle();
      case "Home": case "End":
        event.preventDefault();
        return onSeek(event.key === "Home" ? start : end);
      case "ArrowRight": case "ArrowUp": delta = step; break;
      case "ArrowLeft": case "ArrowDown": delta = -step; break;
      case "PageUp": delta = 5; break;
      case "PageDown": delta = -5; break;
      default: return;
    }
    event.preventDefault();
    onSeek(Math.max(start, Math.min(end, fromData(toData(clock.t) + delta))));
  };

  return (
    <div className={`gap-scrubber @container/scrub flex flex-wrap items-center gap-x-3 gap-y-2 ${framed ? "border-t border-gap-rule px-3 py-2" : "mt-4"} ${className}`}>
      <button
        ref={button}
        type="button"
        className={BTN_PRIMARY + " aria-disabled:cursor-not-allowed aria-disabled:opacity-40"}
        onClick={disabled ? undefined : onToggle}
        aria-disabled={disabled}
        aria-keyshortcuts={playKeyShortcuts}
        aria-label={`${action(clock.t)} ${what}`}
      >
        {action(clock.t)}
      </button>
      {afterPlay}
      {steps && (
        <span
          className={"inline-flex gap-3" + (steps.hidden ? " invisible" : "")}
          role="group"
          aria-label={steps.label}
          aria-hidden={steps.hidden || undefined}
          inert={steps.hidden || undefined}
        >
          <button type="button" className={BTN} onClick={steps.prev} disabled={disabled || !steps.canPrev} aria-label={`Previous ${steps.label}`}>
            <span aria-hidden="true">‹</span>
            <span className="sr-only @min-[28rem]/scrub:not-sr-only">Previous</span>
          </button>
          <button type="button" className={BTN} onClick={steps.next} disabled={disabled || !steps.canNext} aria-label={`Next ${steps.label}`}>
            <span className="sr-only @min-[28rem]/scrub:not-sr-only">Next</span>
            <span aria-hidden="true">›</span>
          </button>
        </span>
      )}
      <div className={`group/slider relative order-1 basis-full ${stackOnMobile ? "sm:@min-[20rem]/scrub:order-none sm:@min-[20rem]/scrub:min-w-28 sm:@min-[20rem]/scrub:flex-1" : "@min-[20rem]/scrub:order-none @min-[20rem]/scrub:min-w-28 @min-[20rem]/scrub:flex-1"}`}>
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-1.5 top-1/2 h-0.5 -translate-y-1/2 bg-gap-rule">
          {ticks?.map((tick) => (
            <span
              key={tick.t}
              className={`absolute top-1/2 h-2 w-0.5 -translate-1/2 ${tick.strong ? "bg-foreground" : "bg-muted-foreground"}`}
              style={{ left: position(tick.t) }}
            />
          ))}
          <div ref={played} className="relative h-full bg-foreground" style={{ width: position(clock.t) }}>
            <span className="absolute top-1/2 left-full size-3 -translate-1/2 rounded-full bg-foreground transition-[width,height] duration-(--motion-fast) ease-(--motion-ease) group-hover/slider:size-3.5 group-active/slider:size-3.5 motion-reduce:transition-none" />
          </div>
        </div>
        <input
          ref={range}
          type="range"
          className={RANGE}
          min={start}
          max={end}
          step="any"
          disabled={disabled}
          defaultValue={clock.t}
          aria-label={label}
          aria-valuetext={valueText(format(toData(clock.t)), total)}
          onKeyDown={onKey}
          onPointerDown={(event) => {
            if (disabled || !event.isPrimary || event.button !== 0) return;
            dragging.current = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            onDragStart?.();
            inspect(clock);
          }}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onLostPointerCapture={finishDrag}
          onInput={(event) => onSeek(event.currentTarget.valueAsNumber)}
        />
      </div>
      <span aria-hidden="true" className="ml-auto inline-grid shrink-0 text-sm whitespace-nowrap text-muted-foreground tabular-nums">
        <span className="invisible col-start-1 row-start-1">{widest}</span>
        <span ref={output} className="col-start-1 row-start-1 text-right">
          {readout(format(toData(clock.t)), total)}
        </span>
      </span>
      {/* Narrow rows: buttons and readout, then the slider on its own line, then the extras. */}
      {children && (
        <div className={`order-2 flex flex-wrap items-center gap-3 ${stackOnMobile ? "sm:@min-[32rem]/scrub:order-none" : "@min-[32rem]/scrub:order-none"}`}>
          {children}
        </div>
      )}
    </div>
  );
}
