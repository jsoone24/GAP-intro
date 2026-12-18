// 02 Evidence, predictable drift (paper Fig. 5, Table 2): 50 simulated hovers per gyro-bias axis,
// seen from above, drawn over time beside the spread of the 50 flights. The spread stays under
// 10 m until 17.2 s (x-axis bias) and 14.4 s (y-axis bias); a marker per axis (x circle, y square,
// each in its own hue) marks those crossings and is ringed while the clock sits on it.
//
// Timing. The spread curve is measured (0.25 s steps). The flight paths in the data are simplified
// polylines without timestamps (the logs are not in the repo), so each bundle is revealed by a clip
// edge that follows its mean position at time t, interpolated through the logged mean positions at
// 5, 10 and 15 s and the divergence point (linear in the cube root of distance, which these points
// follow closely). Each path ends at its own position at divergence, so the reveal is exact there.
// After divergence the fan of later paths fades in rather than being drawn.
//
// Data: ../motivation/data/hover-trajectories.json (same as HoverTrajectories.tsx).
// Place in MDX:  <div class="gap-wide"><PredictableDrift client:visible /></div>
import { useCallback, useEffect, useId, useRef, useState } from "react";
import data from "../motivation/data/hover-trajectories.json";
import { NBSP } from "../../lib/gap/format";
import {
  BTN,
  SEG_BTN,
  SEG_GROUP,
  SEG_LABEL,
} from "../../lib/gap/ui";
import {
  num,
  PHONE_W,
  pxPath,
  scale,
  useMeasuredWidth,
  type Px,
  type Scale,
} from "../motivation/lib";
import { useFigureClock, userSeek } from "./useFigureClock";
import { FIG_TITLE, frame, T, UNPLAYED } from "./evidence/shared";
import Scrubber from "./Scrubber";

type Pt = [number, number];
type Axis = "x" | "y";
interface AxisData {
  pre: Pt[][];
  post: Pt[][][];
  atDivergence: Pt[];
  ticks: { t: number; x: number; y: number }[];
  spread: { t0: number; dt: number; m: number[] };
}
const AX = data.axes as unknown as Record<Axis, AxisData>;
const PAPER = data.paper as Record<
  Axis,
  { t: number; x: number; y: number; std: number }
>;
const LIMIT = data.divergenceStdM; // 10 m
const T_END = 25;

/** Mean drift distance along the bundle's axis at time t (m), through the logged anchors. */
function makeAlong(a: Axis) {
  const anchors: [number, number][] = [[0, 0]];
  for (const k of AX[a].ticks) anchors.push([k.t, a === "x" ? -k.x : k.y]);
  anchors.push([PAPER[a].t, a === "x" ? -PAPER[a].x : PAPER[a].y]);
  anchors.sort((p, q) => p[0] - q[0]);
  const cb = anchors.map(
    ([t, d]) => [t, Math.cbrt(Math.max(0, d))] as [number, number],
  );
  return (t: number) => {
    if (t <= 0) return 0;
    let i = 0;
    while (i < cb.length - 2 && cb[i + 1][0] < t) i++;
    const [t0, c0] = cb[i];
    const [t1, c1] = cb[i + 1];
    const c = c0 + ((t - t0) / (t1 - t0)) * (c1 - c0);
    return Math.max(0, c) ** 3;
  };
}
const ALONG: Record<Axis, (t: number) => number> = {
  x: makeAlong("x"),
  y: makeAlong("y"),
};

/** Mean path of a bundle: the 50 paths resampled by arc-length fraction and averaged. */
function meanPath(paths: Pt[][], n = 60): Pt[] {
  const res = paths.map((p) => {
    const cum = [0];
    for (let i = 1; i < p.length; i++)
      cum.push(
        cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]),
      );
    const L = cum[cum.length - 1] || 1;
    return Array.from({ length: n + 1 }, (_, k) => {
      const s = (k / n) * L;
      let i = 0;
      while (i < cum.length - 2 && cum[i + 1] < s) i++;
      const f = cum[i + 1] > cum[i] ? (s - cum[i]) / (cum[i + 1] - cum[i]) : 0;
      return [
        p[i][0] + f * (p[i + 1][0] - p[i][0]),
        p[i][1] + f * (p[i + 1][1] - p[i][1]),
      ] as Pt;
    });
  });
  return Array.from({ length: n + 1 }, (_, k) => {
    let x = 0;
    let y = 0;
    for (const r of res) {
      x += r[k][0];
      y += r[k][1];
    }
    return [x / res.length, y / res.length] as Pt;
  });
}
const MEAN: Record<Axis, Pt[]> = {
  x: meanPath(AX.x.pre),
  y: meanPath(AX.y.pre),
};

type Show = "both" | Axis;

/**
 * Series hues for the two bias axes (outside the reserved orange, teal, crimson and grey), as CSS
 * variables set on the figure: --pd-x / --pd-y for lines and markers, --pd-x-text / --pd-y-text
 * for the labels (one step darker in light, lighter in dark, so 13px text clears AA, 4.5:1).
 */
const PD_VARS =
  "[--pd-x:#1d4ed8] [--pd-x-text:#1e40af] [--pd-y:#4d7c0f] [--pd-y-text:#3f6212] " +
  "dark:[--pd-x:#60a5fa] dark:[--pd-x-text:#93c5fd] dark:[--pd-y:#a3e635] dark:[--pd-y-text:#bef264]";
const HUE: Record<
  Axis,
  { stroke: string; fill: string; faint: string; text: { fill: string } }
> = {
  x: {
    stroke: "stroke-(--pd-x)",
    fill: "fill-(--pd-x)",
    faint: "stroke-(--pd-x)/45",
    // Inline so it wins over the ink fill in T.label.
    text: { fill: "var(--pd-x-text)" },
  },
  y: {
    stroke: "stroke-(--pd-y)",
    fill: "fill-(--pd-y)",
    faint: "stroke-(--pd-y)/45",
    text: { fill: "var(--pd-y-text)" },
  },
};
/** Within this distance (s) of a crossing time the clock counts as sitting on it. */
const ON_CROSSING = 0.06;
const onCrossing = (a: Axis, t: number) =>
  Math.abs(t - PAPER[a].t) < ON_CROSSING;

/**
 * Crossing marker: circle for the x-axis series, square for the y-axis series. Drawn as a full-
 * contrast outline at all times; the fill (`fillRef`) appears once the clock reaches the crossing.
 */
function Marker({
  a,
  x,
  y,
  r,
  fillRef,
  filled = true,
}: {
  a: Axis;
  x: number;
  y: number;
  r: number;
  fillRef?: (el: SVGElement | null) => void;
  filled?: boolean;
}) {
  const shape = (
    cls: string,
    ref?: (el: SVGElement | null) => void,
    opacity?: number,
  ) =>
    a === "x" ? (
      <circle ref={ref} cx={x} cy={y} r={r} className={cls} opacity={opacity} />
    ) : (
      <rect
        ref={ref}
        x={x - r * 0.9}
        y={y - r * 0.9}
        width={r * 1.8}
        height={r * 1.8}
        className={cls}
        opacity={opacity}
      />
    );
  return (
    <g>
      {shape("fill-background " + HUE[a].stroke + " stroke-[1.75]")}
      {shape(
        HUE[a].fill + " " + HUE[a].stroke + " stroke-[1.75]",
        fillRef,
        filled ? 1 : 0,
      )}
    </g>
  );
}
/** Ring drawn round a marker while the clock sits on its crossing. */
function Ring({ a, x, y, r }: { a: Axis; x: number; y: number; r: number }) {
  return a === "x" ? (
    <circle
      cx={x}
      cy={y}
      r={r}
      className={HUE[a].stroke + " fill-none stroke-2"}
    />
  ) : (
    <rect
      x={x - r * 0.9}
      y={y - r * 0.9}
      width={r * 1.8}
      height={r * 1.8}
      className={HUE[a].stroke + " fill-none stroke-2"}
    />
  );
}

interface DrawProps {
  w: number;
  h: number;
  live: boolean;
  show: Show;
  clockT: () => number;
  subscribe: ((fn: (t: number) => void) => () => void) | null;
}

function TrackMap({ w, h, live, show, clockT, subscribe }: DrawProps) {
  const uid = "pd" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const narrow = w < 480;
  const [x0, x1] = narrow ? [-330, 40] : (data.view.x as [number, number]);
  const [y0, y1] = data.view.y as [number, number];
  const L = 40;
  const R = 6;
  const Tp = 22;
  const B = 36;
  const pw = w - L - R;
  const ph = h - Tp - B;
  const k = Math.min(pw / (x1 - x0), ph / (y1 - y0));
  const cx = L + pw / 2 - (k * (x0 + x1)) / 2;
  const cy = Tp + ph / 2 + (k * (y0 + y1)) / 2;
  const sx = scale(0, 1, cx, cx + k) as Scale;
  const sy = scale(0, 1, cy, cy - k) as Scale;
  const toPx = (polys: Pt[][], tol: number) =>
    pxPath(
      polys.map((p) => p.map(([x, y]) => [sx(x), sy(y)] as Px)),
      tol,
    );
  // The frame fills the plot box (same top, bottom and axis-title baseline as the spread chart);
  // the equal-scale view stays centred in it and shows a little more ground on the slack axis.
  const left = L;
  const right = L + pw;
  const topY = Tp;
  const botY = Tp + ph;
  // One label column just east of the start for "Start", the y-axis time ticks and the y-axis
  // crossing time, clear of the crossing ring (radius 11).
  const labX =
    Math.max(sx(PAPER.y.x), sx(0), ...AX.y.ticks.map((m) => sx(m.x))) + 12;

  const pre = { x: toPx(AX.x.pre, 0.5), y: toPx(AX.y.pre, 0.5) };
  const post = { x: toPx(AX.x.post.flat(), 1), y: toPx(AX.y.post.flat(), 1) };
  const mean = { x: toPx([MEAN.x], 0.3), y: toPx([MEAN.y], 0.3) };

  const clipX = useRef<SVGRectElement | null>(null);
  const clipY = useRef<SVGRectElement | null>(null);
  const postX = useRef<SVGPathElement | null>(null);
  const postY = useRef<SVGPathElement | null>(null);
  const divX = useRef<SVGGElement | null>(null);
  const divY = useRef<SVGGElement | null>(null);
  const ringX = useRef<SVGGElement | null>(null);
  const ringY = useRef<SVGGElement | null>(null);
  const fillX = useRef<SVGElement | null>(null);
  const fillY = useRef<SVGElement | null>(null);
  const tickRefs = useRef<(SVGTextElement | null)[]>([]);
  const ticks = [...AX.x.ticks, ...AX.y.ticks].filter((m) => m.t >= 10);

  useEffect(() => {
    if (!live || !subscribe) return;
    const paint = (t: number) => {
      const ax = sx(-ALONG.x(t)) - 3;
      clipX.current?.setAttribute("x", String(Math.min(ax, right)));
      clipX.current?.setAttribute(
        "width",
        String(Math.max(0, right + 20 - Math.min(ax, right))),
      );
      const ay = sy(ALONG.y(t)) - 3;
      clipY.current?.setAttribute("y", String(Math.min(ay, botY)));
      clipY.current?.setAttribute(
        "height",
        String(Math.max(0, botY + 20 - Math.min(ay, botY))),
      );
      for (const [a, el] of [
        ["x", postX.current],
        ["y", postY.current],
      ] as const) {
        el?.setAttribute(
          "opacity",
          String(Math.min(1, Math.max(0, (t - PAPER[a].t) / 4))),
        );
      }
      // Only the 50 positions at divergence wait for the clock; the marker outline and its
      // time label stay at full contrast, and the marker fills in once the crossing is reached.
      divX.current?.setAttribute("opacity", t >= PAPER.x.t - 0.01 ? "1" : "0");
      divY.current?.setAttribute("opacity", t >= PAPER.y.t - 0.01 ? "1" : "0");
      fillX.current?.setAttribute("opacity", t >= PAPER.x.t - 0.01 ? "1" : "0");
      fillY.current?.setAttribute("opacity", t >= PAPER.y.t - 0.01 ? "1" : "0");
      ringX.current?.setAttribute("opacity", onCrossing("x", t) ? "1" : "0");
      ringY.current?.setAttribute("opacity", onCrossing("y", t) ? "1" : "0");
      ticks.forEach((m, i) =>
        tickRefs.current[i]?.setAttribute("opacity", t >= m.t ? "1" : "0"),
      );
    };
    paint(clockT());
    return subscribe(paint);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, subscribe, w, h]);

  const dim = (a: Axis) => (show === "both" || show === a ? 1 : 0.12);
  const star = (
    a: Axis,
    ref: typeof divX,
    ring: typeof ringX,
    fill: typeof fillX,
  ) => {
    const p = PAPER[a];
    const sx0 = sx(p.x);
    const sy0 = sy(p.y);
    return (
      <g opacity={dim(a)}>
        <g ref={ref}>
          {AX[a].atDivergence.map(([x, y], i) => (
            <circle
              key={i}
              cx={sx(x)}
              cy={sy(y)}
              r={1.6}
              className="fill-foreground"
            />
          ))}
        </g>
        <g>
          <g ref={ring} opacity={0}>
            <Ring a={a} x={sx0} y={sy0} r={11} />
          </g>
          <Marker
            a={a}
            x={sx0}
            y={sy0}
            r={6}
            fillRef={(el) => {
              fill.current = el;
            }}
          />
          <text
            x={a === "x" ? sx0 : labX}
            y={a === "x" ? sy0 - 14 : sy0 + 5}
            textAnchor={a === "x" ? "middle" : "start"}
            className={T.label + " font-medium " + T.halo}
            style={HUE[a].text}
          >
            {`${num(p.t, 1)}${NBSP}s`}
          </text>
        </g>
      </g>
    );
  };
  const xt = narrow ? [-300, -200, -100, 0] : [-400, -300, -200, -100, 0, 100];
  return (
    <svg {...frame(w, h, !live)} aria-hidden="true">
      <defs>
        <clipPath id={`${uid}-f`}>
          <rect x={left} y={topY} width={right - left} height={botY - topY} />
        </clipPath>
        <clipPath id={`${uid}-x`}>
          <rect
            ref={clipX}
            x={left - 20}
            y={topY - 20}
            width={right - left + 40}
            height={botY - topY + 40}
          />
        </clipPath>
        <clipPath id={`${uid}-y`}>
          <rect
            ref={clipY}
            x={left - 20}
            y={topY - 20}
            width={right - left + 40}
            height={botY - topY + 40}
          />
        </clipPath>
      </defs>
      <text x={0} y={12} className={T.tick}>
        North (m)
      </text>
      {xt.map((v) => (
        <g key={`x${v}`}>
          <line x1={sx(v)} x2={sx(v)} y1={topY} y2={botY} className={T.grid} />
          <text x={sx(v)} y={botY + 16} textAnchor="middle" className={T.tick}>
            {num(v)}
          </text>
        </g>
      ))}
      {[0, 100].map((v) => (
        <g key={`y${v}`}>
          <line x1={left} x2={right} y1={sy(v)} y2={sy(v)} className={T.grid} />
          <text x={left - 6} y={sy(v) + 4} textAnchor="end" className={T.tick}>
            {num(v)}
          </text>
        </g>
      ))}
      <text x={right} y={botY + 32} textAnchor="end" className={T.tick}>
        {narrow
          ? "East (m), equal scale"
          : "East of the hover point (m), equal scale"}
      </text>

      <g clipPath={`url(#${uid}-f)`}>
        {(["x", "y"] as const).map((a) => (
          <g key={a} opacity={dim(a)}>
            <path
              ref={a === "x" ? postX : postY}
              d={post[a]}
              className="stroke-muted-foreground/40 fill-none stroke-[0.75] [stroke-linejoin:round]"
            />
            <g className="opacity-30">
              <path
                d={pre[a]}
                className={HUE[a].faint + " fill-none stroke-1"}
              />
            </g>
            <g clipPath={`url(#${uid}-${a})`}>
              <path
                d={pre[a]}
                className={
                  HUE[a].faint + " fill-none stroke-1 [stroke-linejoin:round]"
                }
              />
              <path
                d={mean[a]}
                className={
                  HUE[a].stroke +
                  " fill-none stroke-[2.5] [stroke-linejoin:round]"
                }
              />
            </g>
          </g>
        ))}
      </g>
      {ticks.map((m, i) => {
        const along = m.y > 30;
        return (
          <g key={i} opacity={dim(along ? "y" : "x")}>
            <text
              ref={(el) => {
                tickRefs.current[i] = el;
              }}
              x={along ? labX : sx(m.x)}
              y={along ? sy(m.y) + 4 : sy(m.y) + 18}
              textAnchor={along ? "start" : "middle"}
              className={T.tick + " " + T.halo}
            >
              {`${num(m.t)}${NBSP}s`}
            </text>
          </g>
        );
      })}
      {star("x", divX, ringX, fillX)}
      {star("y", divY, ringY, fillY)}
      <circle cx={sx(0)} cy={sy(0)} r={3.5} className="fill-foreground" />
      <text x={labX} y={sy(0) + 16} className={T.label + " " + T.halo}>
        Start
      </text>
      <text
        x={sx(narrow ? -150 : -140)}
        y={sy(0) - 22}
        textAnchor="middle"
        className={T.label + " font-medium " + T.halo}
        style={HUE.x.text}
        opacity={dim("x")}
      >
        x-axis bias
      </text>
      <text
        x={sx(0) - 10}
        y={sy(100)}
        textAnchor="end"
        className={T.label + " font-medium " + T.halo}
        style={HUE.y.text}
        opacity={dim("y")}
      >
        y-axis bias
      </text>
    </svg>
  );
}

function SpreadChart({ w, h, live, show, clockT, subscribe }: DrawProps) {
  const uid = "ps" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const L = 34;
  const R = 74;
  const Tp = 22;
  const B = h - 36;
  const sx = scale(0, T_END, L, w - R);
  const sy = scale(0, 80, B, Tp);
  const line = (a: Axis) => {
    const s = AX[a].spread;
    const pts: Px[] = [];
    s.m.forEach((v, i) => {
      const t = s.t0 + i * s.dt;
      if (t <= T_END + 1e-9) pts.push([sx(t), sy(Math.min(v, 80))]);
    });
    return pxPath([pts]);
  };
  const endOf = (a: Axis) => {
    const s = AX[a].spread;
    return Math.min(80, s.m[Math.round((T_END - s.t0) / s.dt)]);
  };
  const clip = useRef<SVGRectElement | null>(null);
  const cursor = useRef<SVGLineElement | null>(null);
  const stars = useRef<(SVGElement | null)[]>([]);
  const rings = useRef<(SVGGElement | null)[]>([]);
  useEffect(() => {
    if (!live || !subscribe) return;
    const paint = (t: number) => {
      const x = sx(t);
      clip.current?.setAttribute("width", String(Math.max(0, x - sx.r0 + 1)));
      cursor.current?.setAttribute("x1", String(x));
      cursor.current?.setAttribute("x2", String(x));
      // Markers and their labels stay at full contrast; only the fill waits for the crossing.
      (["x", "y"] as const).forEach((a, i) =>
        stars.current[i]?.setAttribute(
          "opacity",
          t >= PAPER[a].t - 0.01 ? "1" : "0",
        ),
      );
      (["x", "y"] as const).forEach((a, i) =>
        rings.current[i]?.setAttribute("opacity", onCrossing(a, t) ? "1" : "0"),
      );
    };
    paint(clockT());
    return subscribe(paint);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, subscribe, w, h]);
  const dim = (a: Axis) => (show === "both" || show === a ? 1 : 0.12);
  const cls: Record<Axis, string> = {
    x: "fill-none stroke-2 [stroke-linejoin:round] " + HUE.x.stroke,
    y: "fill-none stroke-2 [stroke-linejoin:round] " + HUE.y.stroke,
  };
  const series = (["y", "x"] as const).map((a) => (
    <path key={a} d={line(a)} className={cls[a]} opacity={dim(a)} />
  ));
  // end labels: keep them apart
  const ex = endOf("x");
  const ey = endOf("y");
  const yx = sy(ex);
  const yy = Math.abs(sy(ey) - yx) < 16 ? yx + (ey < ex ? 16 : -16) : sy(ey);
  return (
    <svg {...frame(w, h, !live)} aria-hidden="true">
      <defs>
        <clipPath id={`${uid}-c`}>
          <rect
            ref={clip}
            x={sx.r0 - 1}
            y={0}
            width={sx.r1 - sx.r0 + 2}
            height={h}
          />
        </clipPath>
      </defs>
      <text x={0} y={12} className={T.tick}>
        Spread of the 50 flights (m)
      </text>
      {[0, 20, 40, 60, 80].map((v) => (
        <g key={v}>
          <line
            x1={sx.r0}
            x2={sx.r1}
            y1={sy(v)}
            y2={sy(v)}
            className={T.grid}
          />
          <text x={L - 6} y={sy(v) + 4} textAnchor="end" className={T.tick}>
            {num(v)}
          </text>
        </g>
      ))}
      {[0, 5, 10, 15, 20, 25].map((t) => (
        <text
          key={t}
          x={sx(t)}
          y={B + 16}
          textAnchor="middle"
          className={T.tick}
        >
          {num(t)}
        </text>
      ))}
      <text x={sx.r1} y={B + 32} textAnchor="end" className={T.tick}>
        Time since attack start (s)
      </text>
      <line
        x1={sx.r0}
        x2={sx.r1}
        y1={sy(LIMIT)}
        y2={sy(LIMIT)}
        className="stroke-muted-foreground stroke-1"
      />
      {/* Time cursor sits under the haloed labels, so it never strikes through their text. */}
      <line
        ref={cursor}
        x1={sx(T_END)}
        x2={sx(T_END)}
        y1={Tp - 4}
        y2={B}
        className="stroke-foreground stroke-1"
      />
      <text x={sx.r0 + 8} y={sy(LIMIT) - (w<465?35:8)} className={T.value + " " + T.halo}>
        {`10${NBSP}m spread`}
      </text>
      <g className={UNPLAYED}>{series}</g>
      <g clipPath={`url(#${uid}-c)`}>{series}</g>
      {(["x", "y"] as const).map((a, i) => (
        <g key={a} opacity={dim(a)}>
          <g>
            <g
              ref={(el) => {
                rings.current[i] = el;
              }}
              opacity={0}
            >
              <Ring a={a} x={sx(PAPER[a].t)} y={sy(LIMIT)} r={10} />
            </g>
            <Marker
              a={a}
              x={sx(PAPER[a].t)}
              y={sy(LIMIT)}
              r={5}
              fillRef={(el) => {
                stars.current[i] = el;
              }}
            />
            <text
              x={sx(PAPER[a].t) + (a === "x" ? 8 : -8)}
              y={a === "x" ? sy(LIMIT) + 18 : sy(LIMIT) - 10}
              textAnchor={a === "x" ? "start" : "end"}
              className={T.label + " font-medium " + T.halo}
              style={HUE[a].text}
            >
              {`${num(PAPER[a].t, 1)}${NBSP}s`}
            </text>
          </g>
        </g>
      ))}
      <text
        x={sx.r1 + 6}
        y={yx + 4}
        className={T.label}
        style={HUE.x.text}
        opacity={dim("x")}
      >
        x-axis bias
      </text>
      <text
        x={sx.r1 + 6}
        y={yy + 4}
        className={T.label}
        style={HUE.y.text}
        opacity={dim("y")}
      >
        y-axis bias
      </text>
    </svg>
  );
}

/** Figure width from which the map and the spread chart sit side by side. */
const TWO_COL = 820;
const GAP = 32;
const mapW = (W: number) => Math.round((W - GAP) * 0.57);

export default function PredictableDrift() {
  const ref = useRef<HTMLDivElement | null>(null);
  const measure = useRef<HTMLDivElement | null>(null);
  const W = useMeasuredWidth(measure);
  const lab = useRef<number | null>(null);
  if (
    lab.current === null &&
    typeof location !== "undefined" &&
    location.pathname.includes("/lab/")
  ) {
    const d = new URLSearchParams(location.search).get("d");
    lab.current = d === null ? NaN : Number(d);
  }
  const labT =
    lab.current !== null && !Number.isNaN(lab.current) ? lab.current : null;
  const clock = useFigureClock(ref, T_END, {
    speed: 2.5,
    noAutoplay: labT !== null,
  });
  const [show, setShow] = useState<Show>("both");
  const [lit, setLit] = useState<Axis | null>(null);
  useEffect(() => {
    const fn = (t: number) =>
      setLit(onCrossing("y", t) ? "y" : onCrossing("x", t) ? "x" : null);
    fn(clock.t);
    return clock.subscribe(fn);
  }, [clock]);
  useEffect(() => {
    if (labT !== null) {
      clock.pause();
      clock.seek(labT);
    }
  }, [clock, labT]);

  const subscribe = useCallback(
    (fn: (t: number) => void) => clock.subscribe(fn),
    [clock],
  );
  const clockT = useCallback(() => clock.t, [clock]);
  const inspect = (t: number) => userSeek(clock, t);

  const draw = (w: number, live: boolean) => {
    const two = w >= TWO_COL;
    const mw = two ? mapW(w) : w;
    const swd = two ? w - GAP - mw : w;
    const props = { live, show, clockT, subscribe: live ? subscribe : null };
    return (
      <div className={two ? "flex gap-8" : "flex flex-col gap-6"}>
        <div className="min-w-0" style={two ? { width: mw } : undefined}>
          <TrackMap w={mw} h={two ? 310 : 220} {...props} />
        </div>
        <div className="min-w-0 flex-1">
          <SpreadChart w={swd} h={two ? 310 : 210} {...props} />
        </div>
      </div>
    );
  };

  const aria =
    `Top-down view of 50 simulated hovers per gyro-bias axis, drawn over 25 seconds, beside the spread of the 50 flights. ` +
    `With an x-axis bias every flight drifts west along almost the same path, with a y-axis bias north. The spread stays under 10 metres ` +
    `until ${PAPER.x.t} seconds for the x axis, at about 260 metres from the start, and ${PAPER.y.t} seconds for the y axis, at about 156 metres; after that the flights fan out.`;

  return (
    <figure
      className={"gap-stage not-prose @container/pd my-8 " + PD_VARS}
      aria-labelledby="pd-title"
    >
      <p id="pd-title" className={FIG_TITLE}>
        The flights stay close together for 14.4 to 17.2{NBSP}s, then spread
        apart
      </p>
      <div ref={ref}>
        <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border pb-4">
          <span className={SEG_LABEL} id="pd-show">
            Bias axis
          </span>
          <div className={SEG_GROUP} role="group" aria-labelledby="pd-show">
            {(
              [
                ["both", "Both"],
                ["x", "x axis"],
                ["y", "y axis"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={SEG_BTN}
                aria-pressed={show === k}
                onClick={() => setShow(k)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div ref={measure} className="w-full" />
        <div role="img" aria-label={aria}>
          {W === null ? (
            <>
              <div className="@min-[51.25rem]/pd:hidden">
                {draw(PHONE_W, false)}
              </div>
              <div className="hidden @min-[51.25rem]/pd:block">
                {draw(1152, false)}
              </div>
            </>
          ) : (
            draw(W, true)
          )}
        </div>
        <Scrubber
          clock={clock}
          ticks={[{ t: PAPER.y.t }, { t: PAPER.x.t }]}
          label="Time since attack start"
          what="the flights"
        >
          <span
            className="inline-flex gap-3"
            role="group"
            aria-label="Jump to a 10 m crossing"
          >
            {(["y", "x"] as const).map((a) => (
              <button
                key={a}
                type="button"
                className={
                  BTN + " aria-pressed:bg-muted aria-pressed:font-semibold"
                }
                aria-pressed={lit === a}
                onClick={() => inspect(PAPER[a].t)}
                aria-label={`${a} axis ${num(PAPER[a].t, 1)} s: show where the ${a}-axis spread passes 10 m`}
              >
                <svg
                  width={10}
                  height={10}
                  viewBox="0 0 10 10"
                  aria-hidden="true"
                >
                  <Marker a={a} x={5} y={5} r={4.5} />
                </svg>
                {`${a}${NBSP}axis ${num(PAPER[a].t, 1)}${NBSP}s`}
              </button>
            ))}
          </span>
        </Scrubber>
      </div>
    </figure>
  );
}
