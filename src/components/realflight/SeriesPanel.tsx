// RQ6 log lanes on one time axis (log time, s since attack start): the bias the policy computed on
// each axis (step line, a dot per logged decision) on shared axes as in Figure 8, roll and pitch
// (reconstructed, with ±30° ticks), and the distance to the target with the 10 m line. Static paths
// render once per trial and size; the playhead, the played/unplayed split and the value readouts at
// the right edge are painted from clock.subscribe through refs, so playback never re-renders React.
// At rest the cursor and readouts sit on the resting moment (the poster frame) and the whole run is
// drawn at full emphasis.
import { useEffect, useId, useMemo, useRef } from "react";
import type { SharedClock } from "../../lib/flight/clock";
import { createSample, decisionAt, indexAt, sampleAt, type Episode } from "../../lib/flight/episode";
import { MINUS, NBSP } from "../../lib/gap/format";
import { hideTip, initChartTips, showTip } from "../../lib/gap/charttip";
import { AXIS_SVG, TICK_SVG } from "../eval/fig";
import { svgId, useSize } from "./useSize";
import type { PanelWindow } from "./window";

interface Props {
  showEstimate: boolean;
  ep: Episode | null;
  clock: SharedClock;
  win: PanelWindow;
  /** False until the reader plays or scrubs: the whole run is drawn at full emphasis. */
  started: boolean;
  /** aria-label: the takeaway of this trial's log. */
  label: string;
  /** The log failed to load (the player shows the message; no loading text here). */
  failed?: boolean;
}

type LaneKey = "bx" | "by" | "roll" | "pitch" | "dist";
interface Lane {
  key: LaneKey;
  name: string;
  sub?: string;
  unit: string;
  lo: number;
  hi: number;
  weight: number;
}

const LIMIT = 0.06;
const BIAS = { bx: "var(--trace-x)", by: "var(--trace-y)" };
const LANES: Lane[] = [
  { key: "bx", name: "b", sub: "x", unit: "rad/s", lo: -0.075, hi: 0.075, weight: 1.9 },
  { key: "by", name: "b", sub: "y", unit: "rad/s", lo: -0.075, hi: 0.075, weight: 1.9 },
  { key: "roll", name: "roll", unit: "deg", lo: -50, hi: 50, weight: 0.9 },
  { key: "pitch", name: "pitch", unit: "deg", lo: -50, hi: 50, weight: 0.9 },
  { key: "dist", name: "distance", unit: "m", lo: 0, hi: 60, weight: 1.1 },
];

const PAD_T = 20;
const PAD_B = 42;
const GAP = 10;

const signed = (v: number, d: number) => {
  const s = Math.abs(v).toFixed(d);
  return (v < 0 && Number(s) !== 0 ? MINUS : "") + s;
};
function laneValues(ep: Episode, time: number, biasEnd: number, sample = createSample()): Record<LaneKey, number | null> {
  sampleAt(ep, time, sample);
  const decision = time >= 0 && time <= biasEnd + 1e-6 ? decisionAt(ep, time) : null;
  return {
    bx: time < 0 ? 0 : decision?.bx ?? null,
    by: time < 0 ? 0 : decision?.by ?? null,
    roll: sample.true.roll,
    pitch: sample.true.pitch,
    dist: sample.dist,
  };
}

function readout(lane: Lane, value: number | null, withUnit = false) {
  if (value === null) return "–";
  if (lane.unit === "deg") return `${signed(value, 0)}°`;
  const distance = lane.key === "dist";
  return signed(value, distance ? 1 : 3) + (distance || withUnit ? NBSP + lane.unit : "");
}

/** Width of the 14 px log-derived tag, px (with a little slack). */
const TAG_W = 84;
const r1 = (v: number) => Math.round(v * 10) / 10;

interface Geometry {
  L: number;
  R: number;
  lanes: { lane: Lane; top: number; bot: number; y: (v: number) => number }[];
  X: (t: number) => number;
  bottom: number;
}

/** Left and right inset of the plot area in an SVG `w` px wide (the scrubber below uses the same, so
 *  one time sits at one x in both). */
export function plotInsets(w: number): { left: number; right: number } {
  const narrow = w < 420;
  return { left: narrow ? 66 : 74, right: narrow ? 68 : 74 };
}

function layout(w: number, h: number, win: PanelWindow): Geometry {
  const ins = plotInsets(w);
  const L = ins.left;
  const R = w - ins.right;
  const avail = h - PAD_T - PAD_B - GAP * (LANES.length - 2);
  const unit = avail / LANES.reduce((s, l) => s + (l.key === "by" ? 0 : l.weight), 0);
  let top = PAD_T;
  const lanes = LANES.map((lane) => {
    const hh = unit * lane.weight;
    const t0 = top;
    const b0 = top + hh;
    if (lane.key !== "bx") top = b0 + GAP;
    return { lane, top: t0, bot: b0, y: (v: number) => b0 - ((v - lane.lo) / (lane.hi - lane.lo)) * (b0 - t0) };
  });
  const span = win.tb - win.ta || 1;
  return { L, R, lanes, X: (t: number) => L + ((t - win.ta) / span) * (R - L), bottom: lanes[lanes.length - 1].bot };
}

/** Polyline of series v over the window (one sample of margin each side; the clip path trims it). */
function linePath(ep: Episode, v: number[], X: (t: number) => number, Y: (v: number) => number, ta: number, tb: number) {
  const t = ep.t;
  let d = "";
  for (let i = 0; i < t.length; i++) {
    if (t[i] < ta - 0.2 || t[i] > tb + 0.2) continue;
    d += (d ? "L" : "M") + r1(X(t[i])) + " " + r1(Y(v[i]));
  }
  return d;
}

/** Hold each recorded command until the next update. */
function stepPath(
  ep: Episode,
  axis: 1 | 2,
  X: (t: number) => number,
  Y: (v: number) => number,
  end: number,
  start: number,
) {
  const s = ep.bias_steps;
  if (!s.length) return { d: "", dots: [] as [number, number][] };
  let d = `M${r1(X(start))} ${r1(Y(0))}`;
  const dots: [number, number][] = [];
  for (let i = 0; i < s.length; i++) {
    const t = s[i][0];
    if (t > end) break;
    const v = s[i][axis];
    d += `H${r1(X(t))}V${r1(Y(v))}`;
    dots.push([r1(X(t)), r1(Y(v))]);
  }
  d += `H${r1(X(end))}`;
  return { d, dots };
}

export default function SeriesPanel({ showEstimate, ep, clock, win, started, label, failed = false }: Props) {
  const { ref: box, w, h } = useSize<HTMLDivElement>();
  const uid = svgId(useId());
  const clipPlayed = useRef<SVGRectElement>(null);
  const playhead = useRef<SVGLineElement>(null);
  const guide = useRef<SVGLineElement>(null);
  useEffect(() => {
    initChartTips();
    const clear = () => guide.current?.setAttribute("visibility", "hidden");
    document.addEventListener("gap-tip-hide", clear);
    return () => document.removeEventListener("gap-tip-hide", clear);
  }, []);
  const values = useRef<(SVGTextElement | null)[]>([]);
  const headDots = useRef<(SVGCircleElement | null)[]>([]);
  const startedRef = useRef(started);
  startedRef.current = started;
  const paintRef = useRef<((t: number) => void) | null>(null);

  const geo = useMemo(() => (w > 0 && h > 0 ? layout(w, h, win) : null), [w, h, win]);

  const paths = useMemo(() => {
    if (!ep || !geo) return null;
    const { X, lanes } = geo;
    const Y = Object.fromEntries(lanes.map((l) => [l.lane.key, l.y])) as Record<LaneKey, (v: number) => number>;
    return {
      bx: stepPath(ep, 1, X, Y.bx, win.biasEnd, win.ta),
      by: stepPath(ep, 2, X, Y.by, win.biasEnd, win.ta),
      ekfx: linePath(ep, ep.ekf_bias.x, X, Y.bx, win.ta, win.tb),
      ekfy: linePath(ep, ep.ekf_bias.y, X, Y.by, win.ta, win.tb),
      roll: linePath(ep, ep.true.roll, X, Y.roll, win.ta, win.tb),
      pitch: linePath(ep, ep.true.pitch, X, Y.pitch, win.ta, win.tb),
      dist: linePath(ep, ep.dist, X, Y.dist, win.ta, win.tb),
    };
  }, [ep, geo, win]);

  // Per-frame paint: playhead, played clip, readouts.
  useEffect(() => {
    if (!ep || !geo) return;
    const s = createSample();
    const paint = (t: number) => {
      const on = startedRef.current;
      const x = geo.X(Math.min(Math.max(t, win.ta), win.tb));
      clipPlayed.current?.setAttribute("width", String(Math.max(0, on ? x - geo.L : geo.R - geo.L + 2)));
      const ph = playhead.current;
      if (ph) {
        ph.setAttribute("x1", String(x));
        ph.setAttribute("x2", String(x));
      }
      const val = laneValues(ep, t, win.biasEnd, s);
      LANES.forEach((l, i) => {
        const el = values.current[i];
        if (el) el.textContent = readout(l, val[l.key]);
        const dot = headDots.current[i];
        const v = val[l.key];
        if (dot) {
          if (v === null || !Number.isFinite(v)) dot.setAttribute("visibility", "hidden");
          else {
            const g = geo.lanes[i];
            dot.setAttribute("cx", String(x));
            dot.setAttribute("cy", String(r1(Math.min(Math.max(g.y(v), g.top), g.bot))));
            dot.removeAttribute("visibility");
          }
        }
      });
    };
    paintRef.current = paint;
    paint(clock.t);
    const off = clock.subscribe(paint);
    return () => {
      off();
      paintRef.current = null;
    };
  }, [ep, geo, clock, win]);

  // Emphasis switch (first play or scrub, or a new trial) without waiting for a clock tick.
  useEffect(() => {
    paintRef.current?.(clock.t);
  }, [started, clock]);

  const ticks = useMemo(() => {
    const out: number[] = [];
    const step = (win.tb - win.ta) / 5 <= 7 ? 5 : 10;
    for (let t = Math.ceil(win.ta / step) * step; t <= win.tb + 1e-9; t += step) out.push(t);
    return out;
  }, [win]);

  const inspectPlot = (event: React.PointerEvent<SVGRectElement>) => {
    if (!ep || !geo || !guide.current) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const fraction = (event.clientX - bounds.left) / bounds.width;
    if (fraction < 0 || fraction > 1) return hideTip();
    const target = win.ta + fraction * (win.tb - win.ta);
    const index = indexAt(ep.t, target);
    const time = ep.t[index + 1] - target < target - ep.t[index] ? ep.t[index + 1] : ep.t[index];
    const sample = laneValues(ep, time, win.biasEnd);
    const lines = LANES.map((lane) => {
      const name = lane.sub ? `${lane.name}_${lane.sub}` : lane.name;
      return `${name} ${readout(lane, sample[lane.key], true)}`;
    });
    const position = String(geo.L + fraction * (geo.R - geo.L));
    guide.current.setAttribute("x1", position);
    guide.current.setAttribute("x2", position);
    guide.current.removeAttribute("visibility");
    showTip(`t = ${signed(time, 1)}${NBSP}s\n${lines.join("\n")}`, { x: event.clientX, y: event.clientY });
  };

  return (
    <div ref={box} className="relative h-full w-full">
      {geo && (
        <svg
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          role="img"
          aria-label={label}
          className="absolute inset-0 block overflow-visible"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          <defs>
            <clipPath id={`${uid}-plot`}>
              <rect x={geo.L} y={0} width={geo.R - geo.L} height={h} />
            </clipPath>
            <clipPath id={`${uid}-played`}>
              <rect ref={clipPlayed} x={geo.L - 1} y={0} width={geo.R - geo.L + 2} height={h} />
            </clipPath>
          </defs>

          {/* Shade any interval beyond the recording. */}
          {win.clipEnd !== null && (
            <g>
              <rect
                x={geo.X(win.clipEnd)}
                y={PAD_T}
                width={geo.R - geo.X(win.clipEnd)}
                height={geo.bottom - PAD_T}
                fill="var(--muted)"
              />
            </g>
          )}

          {/* Lane frames, reference bands and lines, labels. */}
          {geo.lanes.map(({ lane, top, bot, y }) => (
            <g key={lane.key}>
              {lane.key !== "by" && <>
              {lane.key === "bx" && (
                <rect x={geo.L} y={y(LIMIT)} width={geo.R - geo.L} height={y(-LIMIT) - y(LIMIT)} fill="var(--muted)" opacity={0.7} />
              )}
              <line x1={geo.L} x2={geo.R} y1={top} y2={top} stroke="var(--gap-rule)" />
              <line x1={geo.L} x2={geo.R} y1={bot} y2={bot} stroke="var(--gap-rule)" />
              {lane.key !== "dist" && (
                <line x1={geo.L} x2={geo.R} y1={y(0)} y2={y(0)} stroke="var(--gap-rule)" />
              )}
              {(lane.key === "roll" || lane.key === "pitch") && (
                <g {...AXIS_SVG} textAnchor="end">
                  {[30, -30].map((v) => (
                    <g key={v}>
                      <line x1={geo.L - TICK_SVG.len} x2={geo.L} y1={y(v)} y2={y(v)} stroke={TICK_SVG.stroke} />
                      <text x={geo.L - 5} y={y(v) + 4}>
                        {v > 0 ? "+30" : `${MINUS}30`}
                      </text>
                    </g>
                  ))}
                </g>
              )}
              {lane.key === "dist" && (
                <g>
                  <line x1={geo.L} x2={geo.R} y1={y(10)} y2={y(10)} stroke="var(--gap-target)" />
                  {/* In the gutter, like the ±30 ticks, so no event line crosses it. */}
                  <text x={geo.L - 5} y={y(10) + 4} fontSize="var(--type-label)" textAnchor="end" fill="var(--gap-target)">
                    10 m
                  </text>
                </g>
              )}
              {lane.key === "bx" ? (
                <g fontSize="var(--type-label)" textAnchor="end" fill="var(--muted-foreground)">
                  {[LIMIT, 0, -LIMIT].map(v => <text key={v} x={geo.L-5} y={y(v)+4}>{v === 0 ? "0" : signed(v, 2)}</text>)}
                </g>
              ) : (
                <g fontSize="var(--type-label)">
                  <text x={8} y={top + 14} fill="var(--foreground)">{lane.name}</text>
                  <text x={8} y={top + 29} fill="var(--muted-foreground)">{lane.unit}</text>
                </g>
              )}
              </>}
              {/* Readout: a dot in one fixed column at the start of the right gutter (orange for the bias,
                  ink otherwise), the value right-aligned after it. */}
              <circle
                cx={geo.R + (w < 420 ? 6 : 9)}
                cy={top + (bot - top) * (lane.key === "bx" ? 0.33 : lane.key === "by" ? 0.67 : 0.5)}
                r={w < 420 ? 2.5 : 3}
                fill={lane.key === "bx" || lane.key === "by" ? BIAS[lane.key] : "var(--foreground)"}
              />
              <text
                x={w - 6}
                y={top + (bot - top) * (lane.key === "bx" ? 0.33 : lane.key === "by" ? 0.67 : 0.5) + 4.5}
                fontSize="var(--type-label)"
                textAnchor="end"
                fill="var(--foreground)"
                ref={(el) => {
                  values.current[LANES.indexOf(lane)] = el;
                }}
              />
            </g>
          ))}
          {/* Figure 8 event lines share their timestamps with the video and scrubber. */}
          {([[0, w < 380 ? "Start" : "Attack start", "var(--foreground)"],
             [win.entry, "Target reached", "var(--gap-target)"]] as const).map(([t, name, color]) =>
            t !== null && <g key={name} fontSize="var(--type-label)" fill={color}>
              <line x1={geo.X(t)} x2={geo.X(t)} y1={PAD_T - 4} y2={geo.bottom} stroke={color} strokeDasharray="5 3" />
              <text x={geo.X(t)} y={12} textAnchor={t === 0 ? "end" : "middle"}>{name}</text>
            </g>
          )}

          {/* Series: unplayed part muted underneath, played part in colour on top. */}
          {paths && (
            <g clipPath={`url(#${uid}-plot)`} fill="none" strokeLinejoin="round">
              {started && (
                <g stroke="var(--muted-foreground)" opacity={0.45}>
                  <path d={paths.bx.d} strokeWidth={1.5} />
                  <path d={paths.by.d} strokeWidth={1.5} />
                  {showEstimate && <g strokeDasharray="4 3">
                    <path d={paths.ekfx} />
                    <path d={paths.ekfy} />
                  </g>}
                  <path d={paths.roll} strokeWidth={1.25} />
                  <path d={paths.pitch} strokeWidth={1.25} />
                  <path d={paths.dist} strokeWidth={1.5} />
                </g>
              )}
              <g clipPath={`url(#${uid}-played)`}>
                {(["bx", "by"] as const).map(key => (
                  <g key={key} stroke={BIAS[key]}>
                    <path d={paths[key].d} strokeWidth={2} />
                    {paths[key].dots.map(([x, y], i) => (
                      <circle key={i} cx={x} cy={y} r={2.8} fill={BIAS[key]} stroke="var(--background)" strokeWidth={0.7} />
                    ))}
                  </g>
                ))}
                {showEstimate && <g strokeDasharray="4 3" strokeWidth={1.5}>
                  <path d={paths.ekfx} stroke={BIAS.bx} />
                  <path d={paths.ekfy} stroke={BIAS.by} />
                </g>}
                <path d={paths.roll} stroke="var(--gap-true)" strokeWidth={1.25} />
                <path d={paths.pitch} stroke="var(--gap-true)" strokeWidth={1.25} />
                <path d={paths.dist} stroke="var(--gap-true)" strokeWidth={1.75} />
              </g>
            </g>
          )}

          {/* Provenance tag on the roll and pitch lanes ("log-derived"; the caption gives the full wording),
              just after the attack-start rule. Both tags go at the top of their lanes when both traces stay
              clear of that band, else at the bottom when both stay clear of it, so the halo cuts no trace.
              Where neither band is clear (short lanes at narrow widths) they are left out; the caption
              below the panel says roll and pitch are log-derived. */}
          {(() => {
            const x0 = geo.X(0) + 6;
            const tags = geo.lanes
              .filter(({ lane }) => lane.key === "roll" || lane.key === "pitch")
              .map(({ lane, top, bot, y }) => {
                const ys = (ep ? ep.true[lane.key as "roll" | "pitch"] : [])
                  .map((v, i) => [geo.X(ep!.t[i]), y(v)] as const)
                  .filter(([x]) => x >= x0 - 4 && x <= x0 + TAG_W + 4)
                  .map(([, yy]) => yy);
                return {
                  key: lane.key,
                  top,
                  bot,
                  upClear: ys.every((yy) => yy > top + 19),
                  downClear: ys.every((yy) => yy < bot - 19),
                };
              });
            const atTop = tags.every((g) => g.upClear);
            const atBottom = !atTop && tags.every((g) => g.downClear);
            if (!atTop && !atBottom) return null;
            return (
              <g fontSize="var(--type-label)" fill="var(--muted-foreground)" stroke="var(--background)" strokeWidth={4} paintOrder="stroke" strokeLinejoin="round">
                {tags.map((g) => (
                  <text key={g.key} x={x0} y={atBottom ? g.bot - 4 : g.top + 13}>
                    log-derived
                  </text>
                ))}
              </g>
            );
          })()}

          {/* Time axis. */}
          <g {...AXIS_SVG}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={geo.X(t)} x2={geo.X(t)} y1={geo.bottom} y2={geo.bottom + TICK_SVG.len} stroke={TICK_SVG.stroke} />
                <text x={geo.X(t)} y={geo.bottom + 16} textAnchor={t === win.ta ? "start" : t === win.tb ? "end" : "middle"}>
                  {signed(t, 0)}
                </text>
              </g>
            ))}
            {/* Baseline 12px above the panel's bottom edge (this svg sits 4px above it), like the
                track's scale bar. */}
            <text x={geo.R} y={h - 8} textAnchor="end">
              Time since attack start (s)
            </text>
          </g>

          {/* Playhead: heavier than the event rules, with a dot on each lane's value. */}
          <line ref={playhead} x1={geo.L} x2={geo.L} y1={PAD_T - 4} y2={geo.bottom} stroke="var(--foreground)" strokeWidth={1.5} />
          {LANES.map((l, i) => (
            <circle
              key={l.key}
              ref={(el) => {
                headDots.current[i] = el;
              }}
              r={3}
              fill={l.key === "bx" || l.key === "by" ? BIAS[l.key] : "var(--foreground)"}
              stroke="var(--background)"
              strokeWidth={1.5}
              visibility="hidden"
            />
          ))}
          <line ref={guide} y1={PAD_T} y2={geo.bottom} stroke="var(--outline)" strokeWidth={1} visibility="hidden" />
          <rect x={geo.L} y={PAD_T} width={geo.R - geo.L} height={geo.bottom - PAD_T} fill="transparent"
            onPointerMove={inspectPlot} onPointerDown={inspectPlot} onPointerLeave={hideTip} onPointerCancel={hideTip} />
        </svg>
      )}
      {!ep && !failed && (
        <p role="status" className="absolute inset-0 m-0 flex items-center justify-center text-sm text-muted-foreground">
          Loading flight log…
        </p>
      )}
    </div>
  );
}
