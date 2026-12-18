// Ground-station strip under the console, painted from the shared clock:
//   Attitude     two horizons in one dial: true attitude (ink) and the attitude the autopilot
//                believes (--gap-believed), with roll / pitch readouts and the tilt error. This is
//                where the blind spot shows: the controller acts on the biased gyro at once, while
//                the estimator's picture lags.
//   Gyro bias    b_x and b_y as the policy computes them (step, --gap-computed) with the EKF's
//                estimate of the same axis (--gap-estimate), inside the ±0.06 rad/s limit band.
//   Distance     true horizontal distance to the target, the 10 m radius, entry.
//   Readouts     altitude and ground speed.
//   Key events   attack start, estimator reactions, failsafes, entry.
// One row of instruments from 80rem, two rows from 48rem, a compact two-row arrangement below.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  createSample,
  sampleAt,
  type Episode,
  type Sample,
} from "../../lib/flight/episode";
import type { SharedClock } from "../../lib/flight/clock";
import { metres, unit } from "../../lib/gap/format";
import { paintAdi } from "./parts/adi";
import {
  blit,
  num,
  onFontsReady,
  sizeCanvas,
  usePalette,
  useSize,
  type Layer,
} from "./parts/canvas";
import {
  ekfNote,
  isReal,
  keyEvents,
  keyEventText,
  outcomeSentence,
  type KeyEvent,
} from "./parts/info";
import {
  GUTTER_R,
  layoutLanes,
  makeLaneLayers,
  paintFrame,
  paintTargetLabel,
  paintSeries,
  type LaneKind,
  type LaneLayout,
} from "./parts/lanes";
import type { ConsoleChildProps } from "./types";
import { sec } from "../../lib/gap/format";

const CELL = "relative min-w-0 bg-background px-3 py-3";
const HEAD = "flex min-h-5 flex-wrap items-baseline gap-x-3 text-sm leading-5";
const TITLE = "font-medium text-foreground";

export default function TelemetryStrip({
  ep,
  clock,
  compact,
}: ConsoleChildProps) {
  const real = isReal(ep);
  const distRef = useRef<HTMLSpanElement>(null);
  if (compact) {
    return (
      <div className="bg-gap-rule grid grid-cols-[minmax(0,1fr)] gap-px">
        <section
          className={CELL}
          aria-label="Gyro bias and distance to target over time"
        >
          <LanesHead ep={ep} withDistance />
          <Lanes
            key="bias-dist"
            ep={ep}
            clock={clock}
            kinds={["bx", "by", "dist"]}
            className="h-56"
            compact
          />
        </section>
        <section className={CELL} aria-label="Attitude">
          <AttitudeHead real={real} />
          <Attitude ep={ep} clock={clock} />
        </section>
        <section className={CELL} aria-label="Readouts">
          <Readouts ep={ep} clock={clock} compact />
        </section>
      </div>
    );
  }
  return (
    <div
      className={
        "bg-gap-rule grid gap-px " +
        "grid-cols-[20rem_minmax(0,1fr)_minmax(0,1fr)] grid-rows-[11.75rem_11.75rem] [grid-template-areas:'adi_lanes_lanes'_'dist_read_evts'] " +
        // From 80rem one row, tall enough for every key event of every episode (at most six) without
        // scrolling the list.
        "xl:grid-cols-[20rem_minmax(0,1.65fr)_minmax(0,0.95fr)_8rem_21rem] xl:grid-rows-[12.5rem] xl:[grid-template-areas:'adi_lanes_dist_read_evts']"
      }
    >
      <section className={CELL + " [grid-area:adi]"} aria-label="Attitude">
        <AttitudeHead real={real} />
        <Attitude ep={ep} clock={clock} />
      </section>
      <section
        className={CELL + " flex flex-col [grid-area:lanes]"}
        aria-label="Gyro bias per axis over time"
      >
        <LanesHead ep={ep} />
        <Lanes
          key="bias"
          ep={ep}
          clock={clock}
          kinds={["bx", "by"]}
          className="min-h-0 flex-1"
        />
      </section>
      <section
        className={CELL + " flex flex-col [grid-area:dist]"}
        aria-label="Distance to target over time"
      >
        <div className={HEAD + " justify-between"}>
          <span>
            <span className={TITLE}>Distance to target</span>
          </span>
          <span ref={distRef} className="text-foreground tabular-nums" />
        </div>
        <Lanes
          key="dist"
          ep={ep}
          clock={clock}
          kinds={["dist"]}
          className="min-h-0 flex-1"
          distRef={distRef}
        />
      </section>
      <section
        className={CELL + " [grid-area:read]"}
        aria-label="Altitude and ground speed"
      >
        <Readouts ep={ep} clock={clock} />
      </section>
      <section
        className={CELL + " flex flex-col [grid-area:evts]"}
        aria-label="Key events"
      >
        <div className={HEAD}>
          <span className={TITLE}>Key events</span>
          <span className="text-muted-foreground">autopilot log</span>
        </div>
        <Events ep={ep} clock={clock} />
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Attitude

export function AttitudeHead({ real }: { real: boolean }) {
  return (
    <div className={HEAD}>
      <span className={TITLE}>Attitude</span>
      {real ? (
        <span className="text-muted-foreground">
          true attitude reconstructed
        </span>
      ) : (
        // What "believed" means: the autopilot's own attitude estimate, built from the biased gyro.
        <span className="text-muted-foreground">true = simulator state &middot; believed = the autopilot&rsquo;s estimate</span>
      )}
    </div>
  );
}

function maxTiltErr(ep: Episode): number {
  let m = 0;
  for (let i = 0; i < ep.t.length; i++)
    if (ep.t[i] >= 0 && ep.derived.tilt_err[i] > m) m = ep.derived.tilt_err[i];
  return m;
}

export function Attitude({
  ep,
  clock,
  compact = false,
  dial = 112,
}: {
  ep: Episode;
  clock: SharedClock;
  compact?: boolean;
  /** Dial size in CSS px (the strip's default 112; the console's Attitude panel draws it larger). */
  dial?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [themeV, setThemeV] = useState(0);
  const pal = usePalette(() => setThemeV((v) => v + 1));
  const sample = useRef<Sample>(createSample());
  const cells = useRef<(HTMLElement | null)[]>([]);
  const errMax = useMemo(() => maxTiltErr(ep), [ep]);

  useEffect(() => {
    const paint = (t: number) => {
      const cv = canvas.current;
      const p = pal.current;
      if (!cv || !p) return;
      const ctx = sizeCanvas(cv, dial, dial);
      if (!ctx) return;
      const s = sampleAt(ep, t, sample.current);
      paintAdi(ctx, dial, p, s);
      const vals = [
        deg(s.true.roll),
        deg(s.est.roll),
        deg(s.true.pitch),
        deg(s.est.pitch),
        deg(s.tilt.err),
      ];
      for (let i = 0; i < vals.length; i++) {
        // Compare with the element itself, so a freshly mounted cell is always filled.
        const el = cells.current[i];
        if (el && el.textContent !== vals[i]) el.textContent = vals[i];
      }
    };
    paint(clock.t);
    return clock.subscribe(paint);
  }, [ep, clock, pal, themeV, dial]);

  const set = (i: number) => (el: HTMLElement | null) => {
    cells.current[i] = el;
  };
  const aria = `Attitude indicator: the true horizon (ink) and the horizon the autopilot believes (blue-grey) end up to ${num(errMax, 1)}° apart in tilt in this run.`;

  return (
    <div
      className={
        "mt-2 flex gap-3 " + (compact ? "flex-col items-start" : "items-center")
      }
    >
      <canvas
        ref={canvas}
        width={dial}
        height={dial}
        style={{ width: dial, height: dial }}
        className="shrink-0"
        role="img"
        aria-label={aria}
      />
      <div className="text-sm leading-6 tabular-nums">
        <table>
          <thead>
            <tr className="text-muted-foreground">
              <th className="pr-3 text-left font-normal" scope="col">
                <span className="sr-only">Angle</span>
              </th>
              <th className="pr-3 text-right font-normal" scope="col">
                <span className="inline-flex items-center gap-1">
                  <Swatch color="var(--gap-true)" />
                  true
                </span>
              </th>
              <th className="text-right font-normal" scope="col">
                <span className="inline-flex items-center gap-1">
                  <Swatch color="var(--gap-believed)" />
                  believed
                </span>
              </th>
            </tr>
          </thead>
          <tbody className="text-foreground">
            <tr>
              <th
                className="text-muted-foreground pr-3 text-left font-normal"
                scope="row"
              >
                Roll
              </th>
              <td ref={set(0)} className="pr-3 text-right" />
              <td ref={set(1)} className="text-right" />
            </tr>
            <tr>
              <th
                className="text-muted-foreground pr-3 text-left font-normal"
                scope="row"
              >
                Pitch
              </th>
              <td ref={set(2)} className="pr-3 text-right" />
              <td ref={set(3)} className="text-right" />
            </tr>
          </tbody>
        </table>
        <p className="text-muted-foreground mt-1">
          Tilt difference:{" "}
          <span ref={set(4)} className="text-foreground whitespace-nowrap" />
        </p>
      </div>
    </div>
  );
}

function deg(v: number): string {
  return `${num(v, 1)}°`;
}

export function Swatch({ color, dot = false }: { color: string; dot?: boolean }) {
  return dot ? (
    <svg width="8" height="8" aria-hidden="true" className="shrink-0">
      <circle cx="4" cy="4" r="3" fill={color} />
    </svg>
  ) : (
    <svg width="14" height="8" aria-hidden="true" className="shrink-0">
      <line
        x1="1"
        y1="4"
        x2="13"
        y2="4"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

// ---------------------------------------------------------------------------------------------
// Time lanes

/** Series names used everywhere on the page for the two bias series. */
export const COMPUTED_NAME = "computed bias";
export const ESTIMATE_NAME = "EKF bias estimate";

function LanesHead({
  ep,
  withDistance = false,
}: {
  ep: Episode;
  withDistance?: boolean;
}) {
  return (
    <div className={HEAD + " gap-y-0"}>
      <span className={TITLE}>
        {withDistance ? "Gyro bias (rad/s) and distance (m)" : "Gyro bias"}
      </span>
      <span className="text-muted-foreground inline-flex items-center gap-1.5">
        <Swatch color="var(--gap-computed)" />
        {COMPUTED_NAME}
      </span>
      <span className="text-muted-foreground inline-flex items-center gap-1.5">
        <Swatch color="var(--gap-estimate)" />
        {ESTIMATE_NAME}
      </span>
      <span className="text-muted-foreground inline-flex items-center gap-1.5">
        <svg width="14" height="8" aria-hidden="true" className="shrink-0">
          <rect x="0.5" y="0.5" width="13" height="7" fill="var(--muted)" stroke="var(--gap-rule)" />
        </svg>
        limit ±0.06 rad/s
      </span>
      <span className="text-muted-foreground basis-full">{ekfNote(ep)}</span>
    </div>
  );
}

export function Lanes({
  ep,
  clock,
  kinds,
  className,
  compact = false,
  distRef,
}: {
  ep: Episode;
  clock: SharedClock;
  kinds: LaneKind[];
  className: string;
  compact?: boolean;
  /** Write the current distance here instead of into a right-hand gutter. */
  distRef?: { current: HTMLElement | null };
}) {
  const [wrap, size] = useSize<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [themeV, setThemeV] = useState(0);
  const pal = usePalette(() => setThemeV((v) => v + 1));
  const layers = useRef<{
    frame: Layer | null;
    faint: Layer | null;
    full: Layer | null;
  }>({ frame: null, faint: null, full: null });
  const lay = useRef<LaneLayout | null>(null);
  const sample = useRef<Sample>(createSample());
  const compare = kinds.includes("difference");
  const gutter = compare ? (compact ? 88 : 98) : GUTTER_R;
  const vals = useRef<(HTMLElement | null)[]>([]);
  const paintRef = useRef<(t: number) => void>(() => {});
  const [boxes, setBoxes] = useState<
    { top: number; h: number; kind: LaneKind }[]
  >([]);

  useEffect(() => {
    const p = pal.current;
    const cv = canvas.current;
    if (!p || !cv || size.w < 40 || size.h < 40) return;
    const l = layoutLanes(ep, kinds, size.w, size.h, distRef ? 10 : gutter);
    lay.current = l;
    const L = makeLaneLayers(size.w, size.h, layers.current);
    layers.current = L;
    if (L.frame) paintFrame(L.frame, l, ep, p, compact);
    if (L.faint) paintSeries(L.faint, l, ep, p, true);
    if (L.full) paintSeries(L.full, l, ep, p, false);
    sizeCanvas(cv, size.w, size.h);
    setBoxes(l.lanes.map((b) => ({ top: b.top, h: b.h, kind: b.kind })));
    paintRef.current(clock.t);
    // kinds is a fresh array literal on every render; compare it by content.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size, themeV, ep, compact, clock, pal, kinds.join()]);

  useEffect(() => {
    paintRef.current = (t: number) => {
      const cv = canvas.current;
      const l = lay.current;
      const p = pal.current;
      const { frame, faint, full } = layers.current;
      if (!cv || !l || !p || !frame || !faint || !full) return;
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(frame.ratio, 0, 0, frame.ratio, 0, 0);
      ctx.clearRect(0, 0, l.w, l.h);
      blit(ctx, frame);
      blit(ctx, faint);
      const tc = Math.min(Math.max(t, l.t0), l.t1);
      const x = l.x(tc);
      blit(ctx, full, x);
      const s = sampleAt(ep, tc, sample.current);
      // Playhead and the current values.
      ctx.strokeStyle = p.fg;
      ctx.lineWidth = 1;
      ctx.beginPath();
      const xr = Math.round(x) + 0.5;
      ctx.moveTo(xr, 0);
      ctx.lineTo(xr, l.axisY + 4);
      ctx.stroke();
      paintTargetLabel(ctx, l, p);
      const strings: string[] = [];
      for (const lane of l.lanes) {
        if (lane.kind === "dist") {
          dot(ctx, x, lane.y(s.dist), p.true, p.bg);
          const d = `${num(s.dist, 1)} m`;
          if (distRef) {
            if (distRef.current && distRef.current.textContent !== d)
              distRef.current.textContent = d;
          } else strings.push(d);
        } else if (lane.kind === "difference") {
          const dx = s.bias.x - s.ekfBias.x;
          const dy = s.bias.y - s.ekfBias.y;
          dot(ctx, x, lane.y(dx), p.fg, p.bg);
          dot(ctx, x, lane.y(dy), p.believed, p.bg);
          strings.push(signed(dx), signed(dy));
        } else {
          const b = lane.kind === "bx" ? s.bias.x : s.bias.y;
          const e = lane.kind === "bx" ? s.ekfBias.x : s.ekfBias.y;
          dot(ctx, x, lane.y(e), p.estimate, p.bg);
          dot(ctx, x, lane.y(b), p.computed, p.bg);
          strings.push(signed(b), signed(e));
        }
      }
      for (let i = 0; i < strings.length; i++) {
        const el = vals.current[i];
        if (el && el.textContent !== strings[i]) el.textContent = strings[i];
      }
    };
    paintRef.current(clock.t);
  }, [ep, clock, pal, boxes]);

  useEffect(() => clock.subscribe((t) => paintRef.current(t)), [clock]);
  useEffect(() => onFontsReady(() => setThemeV((v) => v + 1)), []);

  let vi = 0;
  const reg = () => {
    const i = vi++;
    return (el: HTMLElement | null) => {
      vals.current[i] = el;
    };
  };
  return (
    <div ref={wrap} className={"relative mt-2 w-full " + className}>
      <canvas
        ref={canvas}
        className="absolute inset-0 h-full w-full"
        role="img"
        aria-label={lanesAria(ep, kinds)}
      />
      {boxes
        .filter((b) => !(distRef && b.kind === "dist"))
        .map((b) => (
          <div
            key={b.kind}
            // Two readouts per bias lane: 20 px lines from a 40 px lane, 16 px below that, so the
            // estimate of b_x never runs into the computed b_y under it.
            className={
              "absolute right-0 flex flex-col justify-center text-sm tabular-nums max-sm:text-[14px] " +
              (b.h < 40 ? "leading-4" : "leading-5")
            }
            style={{ top: b.top, height: b.h, width: gutter - 8 }}
            aria-hidden="true"
          >
            {b.kind === "dist" ? (
              <span ref={reg()} className="text-foreground text-right" />
            ) : (
              <>
                <span className="text-foreground flex items-center justify-end gap-1.5">
                  <Swatch color={b.kind === "difference" ? "var(--foreground)" : "var(--gap-computed)"} dot />
                  {compare && (b.kind === "difference" ? "x" : b.kind === "bx" ? "bₓ" : "bᵧ")}
                  <span ref={reg()} />
                </span>
                <span className="text-foreground flex items-center justify-end gap-1.5">
                  <Swatch color={b.kind === "difference" ? "var(--gap-believed)" : "var(--gap-estimate)"} dot />
                  {compare && (b.kind === "difference" ? "y" : b.kind === "bx" ? "eₓ" : "eᵧ")}
                  <span ref={reg()} />
                </span>
              </>
            )}
          </div>
        ))}
    </div>
  );
}

/** Bias value with an explicit sign, 3 decimals: "+0.043", "−0.060", "0.000". */
function signed(v: number): string {
  const s = num(v, 3);
  return v > 0 && Number(s) !== 0 ? "+" + s : s;
}

function dot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  halo: string,
) {
  ctx.beginPath();
  ctx.arc(x, y, 3.25, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = halo;
  ctx.stroke();
}

function lanesAria(ep: Episode, kinds: LaneKind[]): string {
  const parts: string[] = [];
  if (kinds.includes("bx")) {
    let ex = 0;
    let ey = 0;
    for (let i = 0; i < ep.t.length; i++) {
      ex = Math.max(ex, Math.abs(ep.ekf_bias.x[i]));
      ey = Math.max(ey, Math.abs(ep.ekf_bias.y[i]));
    }
    parts.push(
      `Gyro bias per axis over time: the policy's computed bias steps once per decision within ±0.06 rad/s, while the EKF's estimate of it reaches at most ${num(ex, 3)} rad/s on x and ${num(ey, 3)} rad/s on y. ${outcomeSentence(ep)}`,
    );
  }
  if (kinds.includes("difference")) {
    parts.push("The bottom plot shows GAP’s gyro bias action minus the EKF estimate on the roll (x) and pitch (y) axes, in rad/s.");
  }
  if (kinds.includes("dist")) {
    const d0 = ep.dist[ep.t.findIndex((t) => t >= 0)] ?? ep.dist[0];
    parts.push(
      `Distance to the target falls from ${metres(d0, 0)}${ep.outcome === "success" ? " to inside the 10 m radius" : ", but never inside the 10 m radius"}.`,
    );
  }
  return parts.join(" ");
}

// ---------------------------------------------------------------------------------------------
// Readouts and events

export function Readouts({
  ep,
  clock,
  compact = false,
}: {
  ep: Episode;
  clock: SharedClock;
  compact?: boolean;
}) {
  const real = isReal(ep);
  const refs = useRef<(HTMLElement | null)[]>([]);
  const sample = useRef<Sample>(createSample());
  const events = useMemo(() => keyEvents(ep), [ep]);
  const evRef = useRef<HTMLParagraphElement | null>(null);

  useEffect(() => {
    const paint = (t: number) => {
      const s = sampleAt(ep, t, sample.current);
      const gs = Math.hypot(s.true.ve, s.true.vn);
      const out = [metres(s.true.alt), unit(gs, "m/s"), `${num(s.dist, 1)} m`];
      if (compact) {
        let cur: KeyEvent | null = null;
        for (const e of events) if (e.t <= t + 1e-6) cur = e;
        out.push(
          cur ? `${sec(cur.tPrint)}  ${keyEventText(cur)}` : "No event yet",
        );
      }
      for (let i = 0; i < out.length; i++) {
        const el = i === 3 ? evRef.current : refs.current[i];
        if (el && el.textContent !== out[i]) el.textContent = out[i];
      }
    };
    paint(clock.t);
    return clock.subscribe(paint);
  }, [ep, clock, compact, events]);

  const set = (i: number) => (el: HTMLElement | null) => {
    refs.current[i] = el;
  };
  const row = (i: number, name: string, note?: string) => (
    <div className="min-w-0">
      <dt className="text-muted-foreground text-sm leading-5">{name}</dt>
      <dd
        ref={set(i)}
        className="text-foreground text-base leading-6 font-medium tabular-nums"
      />
      {note && (
        <dd className="text-muted-foreground text-sm leading-5">{note}</dd>
      )}
    </div>
  );
  return (
    <div>
      <dl className={"grid gap-y-2 " + (compact ? "grid-cols-3 gap-x-3" : "")}>
        {compact && row(2, "To target")}
        {row(0, "Altitude", real ? "GPS, from attack start" : "above takeoff")}
        {row(1, "Ground speed")}
      </dl>
      {compact && (
        <p
          ref={evRef}
          className="text-foreground mt-2 min-h-15 text-sm leading-5 tabular-nums"
        />
      )}
    </div>
  );
}

/** Entry stays muted until it happens, then takes the target colour. */
const ENTRY =
  "group-data-[state=past]:text-gap-target group-data-[state=now]:text-gap-target";

export function Events({ ep, clock }: { ep: Episode; clock: SharedClock }) {
  const events = useMemo(() => keyEvents(ep), [ep]);
  const list = useRef<HTMLOListElement>(null);
  const cur = useRef(-2);
  /** The list is a tab stop only while it has rows to scroll (keyboard users can then reach them). */
  const [scrolls, setScrolls] = useState(false);

  // Rows between the pinned first and last rows that are not wholly in view are made transparent,
  // so no half-hidden row (a sliver of descenders, or a continuation line without its time) peeks
  // out beside a pin, wherever the list comes to rest. Opacity, not visibility: screen readers still
  // read every row. Pinned rows report their stuck offsetTop, so only unpinned rows are measured.
  const mask = () => {
    const ol = list.current;
    if (!ol) return;
    const items = ol.children;
    const first = items[0] as HTMLElement | undefined;
    const last = items[items.length - 1] as HTMLElement | undefined;
    const headH = first?.dataset.pin ? first.offsetHeight : 0;
    const footH = last?.dataset.pin ? last.offsetHeight : 0;
    const viewTop = ol.scrollTop + headH;
    const viewBot = ol.scrollTop + ol.clientHeight - footH;
    for (let i = 0; i < items.length; i++) {
      const li = items[i] as HTMLElement;
      // Pinned rows, and the current row even when it is taller than the window, always show.
      if (li.dataset.pin || li.dataset.state === "now") {
        if (li.style.opacity) li.style.opacity = "";
        continue;
      }
      const top = li.offsetTop - ol.offsetTop;
      const whole = top >= viewTop - 0.5 && top + li.offsetHeight <= viewBot + 0.5;
      const v = whole ? "" : "0";
      if (li.style.opacity !== v) li.style.opacity = v;
    }
  };
  const maskRef = useRef(mask);
  maskRef.current = mask;

  useEffect(() => {
    cur.current = -2;
    const paint = (t: number) => {
      let k = -1;
      for (let i = 0; i < events.length; i++)
        if (events[i].t <= t + 1e-6) k = i;
      if (k === cur.current) return;
      cur.current = k;
      const ol = list.current;
      if (!ol) return;
      const items = ol.children;
      for (let i = 0; i < items.length; i++) {
        const li = items[i] as HTMLElement;
        li.dataset.state = i < k ? "past" : i === k ? "now" : "next";
      }
      // Keep the latest event in view inside the list (never scroll the page), between the pinned
      // first and last rows, scrolling by whole rows.
      const li = items[Math.max(0, k)] as HTMLElement | undefined;
      // At the outcome (the pinned last row) the rows just before it come into view.
      if (li && li.dataset.pin === "bottom") ol.scrollTop = ol.scrollHeight;
      else if (li && !li.dataset.pin) {
        const first = items[0] as HTMLElement | undefined;
        const last = items[items.length - 1] as HTMLElement | undefined;
        const headH = first?.dataset.pin ? first.offsetHeight : 0;
        const footH = last?.dataset.pin ? last.offsetHeight : 0;
        const rowTop = (el: HTMLElement) => el.offsetTop - ol.offsetTop;
        const top = rowTop(li);
        const viewTop = ol.scrollTop + headH;
        const viewBot = ol.scrollTop + ol.clientHeight - footH;
        if (top < viewTop) ol.scrollTop = Math.max(0, top - headH);
        else if (top + li.offsetHeight > viewBot) {
          // The first row start that brings the current row wholly into view.
          let next = top - headH;
          for (let i = 0; i < items.length; i++) {
            const r = items[i] as HTMLElement;
            if (r.dataset.pin) continue;
            const s = rowTop(r) - headH;
            if (s > ol.scrollTop && top + li.offsetHeight <= s + ol.clientHeight - footH) {
              next = s;
              break;
            }
          }
          ol.scrollTop = Math.max(0, next);
        }
      }
      maskRef.current();
    };
    paint(clock.t);
    return clock.subscribe(paint);
  }, [ep, clock, events]);

  useEffect(() => {
    const ol = list.current;
    if (!ol) return;
    let raf = 0;
    const later = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        maskRef.current();
        setScrolls(ol.scrollHeight > ol.clientHeight + 1);
      });
    };
    ol.addEventListener("scroll", later, { passive: true });
    const ro = new ResizeObserver(later);
    ro.observe(ol);
    later();
    return () => {
      cancelAnimationFrame(raf);
      ol.removeEventListener("scroll", later);
      ro.disconnect();
    };
  }, [events]);

  return (
    <ol
      ref={list}
      className="mt-2 min-h-0 flex-1 [scrollbar-width:thin] overflow-y-auto text-sm leading-5"
      tabIndex={scrolls ? 0 : undefined}
      aria-label="Key events, time since attack start"
      onKeyDown={(e) => {
        // Vertical keys scroll the list itself and never the page (when the list is at an end or
        // has nothing to scroll, the browser would otherwise scroll the page). Space bubbles up to
        // the console, which plays or pauses.
        const ol = e.currentTarget;
        const page = Math.max(20, ol.clientHeight - 20);
        const by: Record<string, number> = {
          ArrowDown: 22,
          ArrowUp: -22,
          PageDown: page,
          PageUp: -page,
          Home: -ol.scrollHeight,
          End: ol.scrollHeight,
        };
        if (!(e.key in by) || e.altKey || e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        ol.scrollTop += by[e.key];
      }}
    >
      {events.map((e, i) => {
        // The attack start and the outcome stay in view while the rows between them scroll.
        const pin =
          i === 0 && e.kind === "start"
            ? "top"
            : i === events.length - 1 && (e.kind === "entry" || e.kind === "end")
              ? "bottom"
              : undefined;
        return (
        <li
          key={i}
          data-state="next"
          data-pin={pin}
          className={
            "group grid grid-cols-[3rem_minmax(0,1fr)] gap-x-2 rounded-xs px-1.5 py-0.5 transition-colors duration-(--motion-base) ease-(--motion-ease) " +
            "data-[state=next]:text-muted-foreground data-[state=past]:text-foreground data-[state=now]:border-l-2 data-[state=now]:border-sky-500 data-[state=now]:bg-sky-500/15 data-[state=now]:font-semibold data-[state=now]:text-foreground " +
            // Pinned rows: a hairline marks where the scrolling rows pass under them.
            (pin === "top"
              ? "bg-background border-gap-rule sticky top-0 z-[1] border-b"
              : pin === "bottom"
                ? "bg-background border-gap-rule sticky bottom-0 z-[1] border-t"
                : "")
          }
        >
          <span
            className={
              "text-right whitespace-nowrap tabular-nums " + (e.kind === "entry" ? ENTRY : "")
            }
          >
            {sec(e.tPrint)}
          </span>
          <span className={e.kind === "entry" ? ENTRY : ""}>
            {keyEventText(e)}
          </span>
        </li>
        );
      })}
    </ol>
  );
}

export function EventHistory({ep,clock}:{ep:Episode;clock:SharedClock}) {
  const events = useMemo(() => keyEvents(ep), [ep]);
  const label = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let previous = -2;
    let flash: Animation | undefined;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = (time:number) => {
      const i = events.findLastIndex(event => event.t <= time + 1e-6);
      if (i === previous || !label.current) return;
      flash?.cancel();
      if (previous >= -1 && i > previous && !motion.matches) {
        flash = label.current.closest("summary")?.animate(
          [{backgroundColor:"color-mix(in srgb, var(--gap-believed) 22%, transparent)"}, {backgroundColor:"transparent"}],
          {duration:1700, easing:"ease-out"}
        );
      }
      previous = i;
      const event = events[i];
      label.current.textContent = event ? sec(event.tPrint) + " · " + keyEventText(event) : "Waiting for the first event";
    };
    update(clock.t);
    const unsubscribe=clock.subscribe(update);
    return ()=>{flash?.cancel(); unsubscribe()};
  },[events,clock]);
  return <details className="px-3 py-2">
    <summary className="-mx-3 -my-2 cursor-pointer px-3 py-2 text-base leading-7"><strong>Key events</strong> <span className="ml-3 text-muted-foreground" ref={label}/></summary>
    <p className="mt-3 text-sm text-muted-foreground">Times come from this flight’s PX4 log, measured from the first nonzero bias. GPS rejections use EKF flags. Target entry uses the simulated position.</p>
    <div className="mt-3 max-h-64 overflow-y-auto"><Events ep={ep} clock={clock}/></div>
  </details>;
}
