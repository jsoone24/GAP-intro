// The console's primary readouts, beside the 3-D view (desktop) or under the transport (phones):
// distance to target, altitude, ground speed, and the outcome line. Values are painted from the
// shared clock through refs. Rendered before the episode loads too (labels and dashes), so the
// console keeps its height when the data arrives.
import { useEffect, useMemo, useRef } from "react";
import type { SharedClock } from "../../lib/flight/clock";
import { createSample, sampleAt, type Episode } from "../../lib/flight/episode";
import { metres, sec, unit } from "../../lib/gap/format";
import { closestApproach, entryPrintTime, entryMarkTime, isReal } from "./parts/info";

interface Props {
  ep: Episode | null;
  clock: SharedClock;
  compact?: boolean;
}

/**
 * Outcome line and the replay time from which it counts as reached (target colour from then on).
 * Before that time the line reads as the logged result still ahead (`pre`, muted), so it never
 * claims an entry while the UAV is still far from the target.
 */
function outcome(ep: Episode): { text: string; pre: string; at: number; hit: boolean } {
  const e = entryPrintTime(ep);
  if (ep.outcome === "success" && e)
    return {
      text: `Target entered at ${sec(e.t)}`,
      pre: `Recorded result: enters at ${sec(e.t)}`,
      at: entryMarkTime(ep) ?? e.t,
      hit: true,
    };
  const c = closestApproach(ep);
  return {
    text: `Target not reached · closest ${metres(c.d, 1)}`,
    pre: `Recorded result: misses, closest ${metres(c.d, 1)}`,
    at: c.t,
    hit: false,
  };
}

export default function FlightSummary({ ep, clock, compact = false }: Props) {
  const refs = useRef<(HTMLElement | null)[]>([]);
  const outRef = useRef<HTMLParagraphElement>(null);
  const o = useMemo(() => (ep ? outcome(ep) : null), [ep]);

  useEffect(() => {
    if (!ep) return;
    const s = createSample();
    const paint = (t: number) => {
      sampleAt(ep, t, s);
      const vals = [metres(s.dist), metres(s.true.alt), unit(Math.hypot(s.true.ve, s.true.vn), "m/s")];
      for (let i = 0; i < vals.length; i++) {
        const el = refs.current[i];
        if (el && el.textContent !== vals[i]) el.textContent = vals[i];
      }
      const el = outRef.current;
      if (el && o) {
        const state = t >= o.at - 1e-6 ? "done" : "ahead";
        if (el.dataset.state !== state) el.dataset.state = state;
      }
    };
    paint(clock.t);
    return clock.subscribe(paint);
  }, [ep, clock, o]);

  const set = (i: number) => (el: HTMLElement | null) => {
    refs.current[i] = el;
  };
  const real = ep ? isReal(ep) : false;
  // Each label / value pair is two rows of one shared grid (the wrapper is display: contents), so the
  // three labels share a top line and the three values share a baseline.
  const item = (i: number, name: string, big = false) => (
    <div className="contents">
      <dt className="text-muted-foreground row-start-1 min-w-0 self-start text-sm leading-5" style={{ gridColumn: i + 1 }}>
        {name}
      </dt>
      <dd
        ref={set(i)}
        style={{ gridColumn: i + 1 }}
        className={
          "text-foreground row-start-2 m-0 min-w-0 font-medium tabular-nums " +
          (big && !compact ? "text-2xl leading-8" : "text-lg leading-7")
        }
      >
        –
      </dd>
    </div>
  );

  return (
    <section
      aria-label="Current readouts"
      className={"flex h-full flex-col justify-between gap-2 px-3 " + (compact ? "py-2" : "py-3")}
    >
      <dl className="m-0 grid grid-cols-[1.25fr_1fr_1fr] grid-rows-[auto_auto] items-baseline gap-x-3">
        {item(0, compact ? "To target" : "Distance to target", true)}
        {item(1, real ? "Altitude (GPS)" : "Altitude")}
        {/* Phones: one-word label, so the 320 px row keeps its height and the outcome line shows. */}
        {item(2, compact ? "Speed" : "Ground speed")}
      </dl>
      <p
        ref={outRef}
        data-state="ahead"
        className={
          "group m-0 flex items-center gap-2 text-sm leading-5 " +
          (o?.hit
            ? "data-[state=ahead]:text-muted-foreground data-[state=done]:text-gap-target data-[state=done]:font-medium"
            : "text-muted-foreground data-[state=done]:text-foreground")
        }
      >
        <svg width="10" height="10" aria-hidden="true" className="shrink-0">
          <circle cx="5" cy="5" r="4" fill="none" stroke="var(--gap-target)" strokeWidth="1.5" />
        </svg>
        {o ? (
          <>
            <span className="group-data-[state=done]:hidden">{o.pre}</span>
            <span className="group-data-[state=ahead]:hidden">{o.text}</span>
          </>
        ) : (
          <span>{"\u00a0"}</span>
        )}
      </p>
    </section>
  );
}
