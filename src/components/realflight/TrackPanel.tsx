// Field map and raw GPS share a north-up frame centred on the target.
// The marker follows the aircraft until entry, then stays at that fix.
import { useEffect, useMemo, useRef } from "react";
import type { SharedClock } from "../../lib/flight/clock";
import { flightDataUrl, createSample, sampleAt, type Episode } from "../../lib/flight/episode";
import { lastAtOrBefore, useSize } from "./useSize";
import type { PanelWindow } from "./window";

interface Props {
  ep: Episode | null;
  clock: SharedClock;
  win: PanelWindow;
  started: boolean;
  /** Faint tracks of the other trials, [x, y] m. */
  others: [number, number][][];
  label: string;
}

/** Frame every trial must fit, m (all seven tracks over their panel windows); the grid then
 *  extends to fill the cell. */
const EXT = { xmin: -50, xmax: 30, ymin: -40, ymax: 20 };
/** The panel's title and "other trials" key are an HTML header above this drawing (RealFlightPlayer),
 *  shared in height with the series panel's legend; the grid starts PAD.t under it, the same as the
 *  series lanes (SeriesPanel PAD_T), and the scale bar's baseline sits 12px above the bottom edge. */
const PAD = { t: 20, b: 30, l: 12, r: 12 };

const r1 = (v: number) => Math.round(v * 10) / 10;
/** Background-coloured outline under labels that sit on the grid. */
const HALO = { stroke: "var(--background)", strokeWidth: 3, paintOrder: "stroke" as const, strokeLinejoin: "round" as const };

export default function TrackPanel({ ep, clock, win, started, others, label }: Props) {
  const { ref: box, w, h } = useSize<HTMLDivElement>();
  const played = useRef<SVGPathElement>(null);
  const after = useRef<SVGPathElement>(null);
  const uav = useRef<SVGCircleElement>(null);
  const startedRef = useRef(started);
  startedRef.current = started;
  const paintRef = useRef<((t: number) => void) | null>(null);

  // Fit the fixed content frame, then widen the grid to fill the cell (equal aspect, north up).
  const map = useMemo(() => {
    if (w <= 0 || h <= 0) return null;
    const sw = EXT.xmax - EXT.xmin;
    const sh = EXT.ymax - EXT.ymin;
    const aw = w - PAD.l - PAD.r;
    const ah = h - PAD.t - PAD.b;
    const k = Math.max(0.5, Math.min(aw / sw, ah / sh));
    const cx = (EXT.xmin + EXT.xmax) / 2;
    const cy = (EXT.ymin + EXT.ymax) / 2;
    const halfW = aw / k / 2;
    const halfH = ah / k / 2;
    const X = (x: number) => PAD.l + aw / 2 + (x - cx) * k;
    const Y = (y: number) => PAD.t + ah / 2 - (y - cy) * k;
    return {
      k,
      X,
      Y,
      ext: { xmin: cx - halfW, xmax: cx + halfW, ymin: cy - halfH, ymax: cy + halfH },
      left: PAD.l,
      right: PAD.l + aw,
      top: PAD.t,
      bottom: PAD.t + ah,
    };
  }, [w, h]);

  // Insert the event itself between grid samples so the two strokes meet
  // at precisely the point where the marker stops, even on a backward seek.
  const sel = useMemo(() => {
    if (!ep || !map) return null;
    const entry = win.entry ?? win.tb;
    const segment = (begin: number, end: number) => {
      const times = [begin, ...ep.t.filter(t => t > begin && t < end), end];
      const sample = createSample();
      const lengths: number[] = [];
      let px = 0, py = 0, total = 0;
      const d = times.map((t, i) => {
        sampleAt(ep, t, sample);
        const x = r1(map.X(sample.true.x)), y = r1(map.Y(sample.true.y));
        if (i) total += Math.hypot(x - px, y - py);
        lengths.push(total);
        px = x;
        py = y;
        return (i ? "L" : "M") + x + " " + y;
      }).join("");
      const reveal = (path: SVGPathElement | null, t: number) => {
        if (!path) return;
        if (t >= end) {
          path.style.strokeDasharray = "none";
          return;
        }
        const i = lastAtOrBefore(times, t);
        const f = Math.max(0, (t - times[i]) / (times[i + 1] - times[i]));
        const length = lengths[i] + f * (lengths[i + 1] - lengths[i]);
        path.style.strokeDasharray = length + " " + (total + 1);
      };
      return { d, reveal };
    };
    const s0 = sampleAt(ep, 0);
    return { entry, approach: segment(win.ta, entry), exit: segment(entry, win.tb),
      start: [map.X(s0.true.x), map.Y(s0.true.y)] };
  }, [ep, map, win]);

  useEffect(() => {
    if (!ep || !map || !sel) return;
    const s = createSample();
    const paint = (t: number) => {
      const progress = startedRef.current ? t : win.tb;
      sel.approach.reveal(played.current, progress);
      sel.exit.reveal(after.current, progress);
      const marker = uav.current;
      if (!marker) return;
      const reached = t >= sel.entry;
      sampleAt(ep, Math.min(t, sel.entry), s);
      marker.setAttribute("cx", String(r1(map.X(s.true.x))));
      marker.setAttribute("cy", String(r1(map.Y(s.true.y))));
      marker.setAttribute("fill", reached ? "var(--gap-target)" : "var(--gap-true)");
      marker.setAttribute("r", reached ? "5.5" : "4.5");
      marker.removeAttribute("visibility");
    };
    paintRef.current = paint;
    paint(clock.t);
    const off = clock.subscribe(paint);
    return () => {
      off();
      paintRef.current = null;
    };
  }, [ep, map, sel, clock, win.tb]);

  // Emphasis switch (first play or scrub, or a new trial) without waiting for a clock tick.
  useEffect(() => {
    paintRef.current?.(clock.t);
  }, [started, clock]);

  const grid = useMemo(() => {
    if (!map) return null;
    const xs: number[] = [];
    const ys: number[] = [];
    for (let x = Math.ceil(map.ext.xmin / 10) * 10; x <= map.ext.xmax; x += 10) xs.push(x);
    for (let y = Math.ceil(map.ext.ymin / 10) * 10; y <= map.ext.ymax; y += 10) ys.push(y);
    return { xs, ys };
  }, [map]);

  const compact = w < 280;

  const otherPaths = useMemo(
    () => (map ? others.map((tr) => tr.map(([x, y], i) => (i ? "L" : "M") + r1(map.X(x)) + " " + r1(map.Y(y))).join("")) : []),
    [map, others],
  );

  return (
    <div ref={box} className="relative h-full w-full">
      {map && grid && (
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label} className="absolute inset-0 block">
          {/* The site extract spans 128 m on each side of the GPS target. */}
          <svg x={map.left} y={map.top} width={map.right-map.left} height={map.bottom-map.top} overflow="hidden">
            <image href={flightDataUrl("geo/field.svg")}
              x={map.X(-128) - map.left} y={map.Y(128) - map.top}
              width={256 * map.k} height={256 * map.k} className="dark:invert" />
          </svg>
          {/* 10 m grid. */}
          <g stroke="var(--gap-rule)" strokeWidth={1} opacity={0.55}>
            {grid.xs.map((x) => (
              <line key={`gx${x}`} x1={map.X(x)} x2={map.X(x)} y1={map.top} y2={map.bottom} />
            ))}
            {grid.ys.map((y) => (
              <line key={`gy${y}`} x1={map.left} x2={map.right} y1={map.Y(y)} y2={map.Y(y)} />
            ))}
          </g>

          {/* Target: 10 m radius around the origin. */}
          <circle cx={map.X(0)} cy={map.Y(0)} r={10 * map.k} fill="var(--gap-target)" fillOpacity={0.12} stroke="var(--gap-target)" strokeWidth={1.5} />
          <circle cx={map.X(0)} cy={map.Y(0)} r={1} fill="var(--gap-target)" />
          {/* Up-right of the circle; on a small panel centred above it, clear of the north arrow and
              of the tracks, which reach the circle from below. */}
          <text
            x={compact ? map.X(0) : map.X(0) + 10 * map.k * 0.74 + 3}
            y={compact ? map.Y(0) - 10 * map.k - 4 : map.Y(0) - 10 * map.k * 0.74 - 3}
            textAnchor={compact ? "middle" : "start"}
            fontSize="var(--type-label)"
            fill="var(--gap-target)"
            {...HALO}
          >
            {compact ? "target" : "target, 10 m"}
          </text>

          {/* Other trials, start to entry. */}
          <g fill="none" stroke="var(--muted-foreground)" strokeWidth={1} opacity={0.45} strokeLinejoin="round">
            {otherPaths.map((d, i) => (
              <path key={i} d={d} />
            ))}
          </g>

          {/* Selected trial. */}
          {sel && (
            <g fill="none" strokeLinejoin="round" strokeLinecap="round">
              {started && <path d={sel.approach.d} stroke="var(--muted-foreground)" strokeWidth={1.5} opacity={0.4} />}
              <path ref={after} d={sel.exit.d} stroke="#9298a0" strokeWidth={2} opacity={0.74} />
              <path ref={played} d={sel.approach.d} stroke="var(--gap-true)" strokeWidth={2} />
              <circle cx={sel.start[0]} cy={sel.start[1]} r={3} stroke="var(--muted-foreground)" fill="var(--background)" />
              <text x={sel.start[0]} y={sel.start[1] + 18} fontSize="var(--type-label)" textAnchor="middle" fill="var(--foreground)" {...HALO}>
                start
              </text>
            </g>
          )}
          <circle ref={uav} visibility="hidden" r={4.5} stroke="var(--background)" strokeWidth={1.5} />

          {/* North arrow, scale bar, key. */}
          <g transform={`translate(${map.right - 10}, ${map.top + 8})`} fill="var(--foreground)">
            <path d="M0 -2 L4 9 L0 6.5 L-4 9 Z" />
            <text y={22} fontSize="var(--type-label)" textAnchor="middle" {...HALO}>
              N
            </text>
          </g>
          <g transform={`translate(${map.left}, ${h - 12})`}>
            <path d={`M0 -6V0H${10 * map.k}V-6`} fill="none" stroke="var(--foreground)" strokeWidth={1.25} />
            <text x={10 * map.k + 6} y={0} fontSize="var(--type-label)" fill="var(--muted-foreground)">
              10 m
            </text>
          </g>
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            <text x={map.right} y={h - 12} fontSize={11} textAnchor="end" fill="var(--muted-foreground)">© OpenStreetMap</text>
          </a>
        </svg>
      )}
    </div>
  );
}
