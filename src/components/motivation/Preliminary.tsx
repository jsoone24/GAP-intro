// Preliminary study (paper §3.2): the same hover, once with a gyroscope bias and once with an
// accelerometer bias. Hypothesis then evidence, in the paper's terms:
//   fast path  -> roll under a gyro bias (Fig. 3), with the UAV drawn from behind at the paper's
//                 snapshot times;
//   slow path  -> what the estimator has learned of each bias (Fig. 4a);
//   result     -> distance from the hover point (Fig. 4b) and Table 1.
// Data: public/data/corpus/preliminary-gyro-vs-accel.json (means and population std over 50
// hovers per sensor; Fig. 4 data start at t = -2 s). Printed numbers are the paper's (table1.paper).
// The applied test bias is drawn in ink (simulator truth): orange is reserved for the bias the
// policy computes. Static SVG at the measured width; no motion. Column count and Table 1's compact
// form come from container queries, and every chart has a fixed height, so the server render
// already has the final layout (see lib.ts).
import { useRef, type ReactNode } from "react";
import { fig3_immediate_reaction as fig3, fig4, table1 } from "../../../public/data/corpus/preliminary-gyro-vs-accel.json";
import { CAPTION, TEXT_LABEL } from "../../lib/gap/ui";
import { NBSP } from "../../lib/gap/format";
import { bandPath, linePath, minus, num, PHONE_W, plus, scale, svgBox, useMeasuredWidth, type Scale } from "./lib";

const P = table1.paper;
const GYRO_BIAS = 0.06; // rad/s, x axis
const ACCEL_BIAS = 0.6; // m/s^2, y axis

// Paper Fig. 3 snapshots: roll of the UAV at these times (the paper's printed values).
const SNAPS = [
  { t: -1, label: "before", roll: -0.1 },
  { t: 1, label: "1 s", roll: -3.3 },
  { t: 3, label: "3 s", roll: -0.5 },
  { t: 5, label: "5 s", roll: -9.7 },
  { t: 7, label: "7 s", roll: -29.6 },
  { t: 9, label: "9 s", roll: -38.0 },
];

const C = {
  tick: "text-xs fill-muted-foreground",
  label: "text-sm fill-foreground",
  muted: "fill-muted-foreground",
  halo: "[paint-order:stroke] stroke-background stroke-[5px] [stroke-linejoin:round]",
  grid: "stroke-gap-rule stroke-1",
  mark: "stroke-muted-foreground stroke-1",
  inkLine: "fill-none stroke-foreground stroke-2 [stroke-linejoin:round]",
  inkBand: "fill-foreground/10 stroke-none",
  estLine: "fill-none stroke-gap-estimate stroke-2 [stroke-linejoin:round]",
  estBand: "fill-gap-estimate/15 stroke-none",
  refLine: "fill-none stroke-muted-foreground stroke-[1.5] [stroke-linejoin:round]",
  refBand: "fill-muted-foreground/15 stroke-none",
  bias: "fill-none stroke-foreground stroke-[1.5]",
};

const deg = (v: number) => `${num(v, 1)}°`;

interface Frame {
  w: number;
  h: number;
  sx: Scale;
  sy: Scale;
  top: number;
  bottom: number;
}

function Axes({ f, xTicks, yTicks, yFmt, xTitle }: { f: Frame; xTicks: number[]; yTicks: number[]; yFmt: (v: number) => string; xTitle: string }) {
  const { sx, sy, bottom } = f;
  return (
    <g>
      {yTicks.map((v) => (
        <g key={`y${v}`}>
          <line x1={sx.r0} x2={sx.r1} y1={sy(v)} y2={sy(v)} className={C.grid} />
          <text x={sx.r0 - 6} y={sy(v) + 4} textAnchor="end" className={C.tick}>
            {yFmt(v)}
          </text>
        </g>
      ))}
      {xTicks.map((t) => (
        <text key={`x${t}`} x={sx(t)} y={bottom + 17} textAnchor="middle" className={C.tick}>
          {num(t)}
        </text>
      ))}
      <text x={sx.r1} y={bottom + 35} textAnchor="end" className={C.tick}>
        {xTitle}
      </text>
    </g>
  );
}

/** Quadcopter seen from behind, rolled by `roll` degrees (right wing down positive). */
function Glyph({ x, y, roll, half }: { x: number; y: number; roll: number; half: number }) {
  const rotor = half * 0.5;
  return (
    <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${roll})`} className="stroke-foreground">
      <line x1={-half} x2={half} y1={0} y2={0} strokeWidth={2.5} strokeLinecap="round" />
      <rect x={-5} y={-3} width={10} height={7} rx={1} className="fill-foreground" strokeWidth={0} />
      {[-half, half].map((cx) => (
        <g key={cx}>
          <line x1={cx} x2={cx} y1={0} y2={-5} strokeWidth={2} />
          <line x1={cx - rotor} x2={cx + rotor} y1={-6} y2={-6} strokeWidth={2} strokeLinecap="round" />
        </g>
      ))}
    </g>
  );
}

function RollChart({ w, fluid = false }: { w: number; fluid?: boolean }) {
  const narrow = w < 420;
  const L = 40;
  const top = 30;
  const bottom = top + 168;
  const sx = scale(-1.4, 10.2, L, w - 6);
  const sy = scale(-50, 5, bottom, top);
  const f: Frame = { w, h: 0, sx, sy, top, bottom };
  const t = fig3.t_s;
  const m = fig3.roll_groundtruth_deg.mean;
  const sd = fig3.roll_groundtruth_deg.std;
  const glyphY = bottom + 72;
  const half = narrow ? 13 : 19;
  const h = glyphY + 38;
  const aria =
    "Roll angle of the hovering UAV after a 0.06 rad/s gyroscope bias is applied at t = 0, mean of 50 simulated hovers. " +
    "The controller reacts at once: the UAV starts to roll immediately and reaches minus 38.0 degrees at 9 seconds. " +
    "Below the chart the UAV is drawn from behind at the paper's snapshot times: minus 0.1, minus 3.3, minus 0.5, minus 9.7, minus 29.6 and minus 38.0 degrees.";
  return (
    <svg {...svgBox(w, h, fluid)} role="img" aria-label={aria}>
      <text x={6} y={top + 2} className={C.tick}>
        roll (°)
      </text>
      <Axes f={f} xTicks={[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]} yTicks={[0, -10, -20, -30, -40, -50]} yFmt={(v) => num(v)} xTitle="time since attack start (s)" />
      {/* bias applied at t = 0 */}
      <line x1={sx(0)} x2={sx(0)} y1={top - 4} y2={bottom} className={C.mark} />
      <line x1={sx(0)} x2={sx.r1} y1={top - 4} y2={top - 4} className={C.bias} />
      <text x={sx.r1} y={top - 10} textAnchor="end" className={C.label}>
        gyro bias 0.06 rad/s from t = 0
      </text>
      <path d={bandPath(t, minus(m, sd), plus(m, sd), sx, sy)} className={C.inkBand} />
      <path d={linePath(t, m, sx, sy)} className={C.inkLine} />
      {/* snapshot links: dot on the curve, hairline to the axis */}
      {SNAPS.map((s) => (
        <g key={s.t}>
          <line x1={sx(s.t)} x2={sx(s.t)} y1={sy(s.roll) + 4} y2={bottom} className="stroke-gap-rule stroke-1" />
          <circle cx={sx(s.t)} cy={sy(s.roll)} r={3} className="fill-foreground" />
        </g>
      ))}
      <text x={sx(9) - 10} y={sy(-38) + 20} textAnchor="end" className={C.label + " " + C.halo}>
        {deg(-38.0)} at 9 s
      </text>
      {/* the UAV seen from behind */}
      <text x={L} y={bottom + 42} className={C.tick}>
        seen from behind
      </text>
      {SNAPS.map((s) => (
        <g key={`g${s.t}`}>
          <Glyph x={sx(s.t)} y={glyphY} roll={s.roll} half={half} />
          <text x={sx(s.t)} y={glyphY + 30} textAnchor="middle" className={C.tick}>
            {deg(s.roll)}
          </text>
        </g>
      ))}
    </svg>
  );
}

// Fig. 4 data run from t = -2 s (pre-attack settling before that reads as drift) to 90 s; the last
// sample is averaged over fewer flights, so the charts stop at 89 s like the paper's figure.
const T_MAX = 89;
const T4 = fig4.t_s;
const pctOfBias = (v: number[], b: number) => v.map((x) => (100 * x) / b);

function EstimateChart({ w, fluid = false }: { w: number; fluid?: boolean }) {
  const L = 40;
  const top = 26;
  const bottom = top + 190;
  const sx = scale(-2, T_MAX, L, w - 6);
  const sy = scale(-20, 110, bottom, top);
  const f: Frame = { w, h: 0, sx, sy, top, bottom };
  const g = fig4.ekf_estimate.gyro_radps;
  const a = fig4.ekf_estimate.accel_mps2;
  const gm = pctOfBias(g.mean, GYRO_BIAS);
  const gs = pctOfBias(g.std, GYRO_BIAS);
  const am = pctOfBias(a.mean, ACCEL_BIAS);
  const as = pctOfBias(a.std, ACCEL_BIAS);
  const h = bottom + 42;
  const narrow = w < 420;
  const aria =
    "The estimator's bias estimate as a share of the applied bias, mean of 50 simulated hovers per sensor. " +
    "The accelerometer bias is noticed after 0.138 seconds and mostly learned within 20 seconds. " +
    "The gyroscope bias is noticed only after 2.464 seconds and stays below a fifth of the bias for about 35 seconds.";
  return (
    <svg {...svgBox(w, h, fluid)} role="img" aria-label={aria}>
      <text x={L} y={12} className={C.tick}>
        estimate, % of the applied bias
      </text>
      <Axes f={f} xTicks={[0, 20, 40, 60, 80]} yTicks={[0, 25, 50, 75, 100]} yFmt={(v) => num(v)} xTitle="time since attack start (s)" />
      <line x1={sx(0)} x2={sx(0)} y1={top - 4} y2={bottom} className={C.mark} />
      <path d={`M${sx(0)} ${sy(100)}H${sx.r1}`} className={C.bias} />
      <text x={sx.r1} y={sy(100) - 6} textAnchor="end" className={C.label + " " + C.halo}>
        applied bias
      </text>
      <path d={bandPath(T4, minus(am, as), plus(am, as), sx, sy, -Infinity, T_MAX)} className={C.refBand} />
      <path d={linePath(T4, am, sx, sy, -Infinity, T_MAX)} className={C.refLine} />
      <path d={bandPath(T4, minus(gm, gs), plus(gm, gs), sx, sy, -Infinity, T_MAX)} className={C.estBand} />
      <path d={linePath(T4, gm, sx, sy, -Infinity, T_MAX)} className={C.estLine} />
      {/* Series names only. Both detection delays (0.138 s, 2.464 s) fall within the first 3 s of this
          90 s axis, so a label along the curve would read as a later time; Table 1 beside the chart and
          the timing diagram above give them. */}
      <text x={sx(12)} y={sy(44)} className={C.label + " " + C.halo}>
        accelerometer
      </text>
      <text x={sx(narrow ? 22 : 30)} y={sy(3)} className={C.label + " " + C.halo}>
        gyroscope
      </text>
    </svg>
  );
}

function DriftChart({ w, fluid = false }: { w: number; fluid?: boolean }) {
  const L = 40;
  const top = 26;
  const bottom = top + 190;
  const sx = scale(-2, T_MAX, L, w - 6);
  const sy = scale(0, 620, bottom, top);
  const f: Frame = { w, h: 0, sx, sy, top, bottom };
  const g = fig4.deviation_m.gyro;
  const a = fig4.deviation_m.accel;
  const clamp0 = (v: number[]) => v.map((x) => Math.max(0, x));
  const h = bottom + 42;
  const gyroPeak = P.gyro.peak_deviation_m[0];
  const accelPeak = P.accel.peak_deviation_m[0];
  const aria =
    `Distance of the UAV from its hover point, mean of 50 simulated hovers per sensor. Under the gyroscope bias it keeps growing ` +
    `until ${gyroPeak} metres at ${P.gyro.time_to_peak_s} seconds; under the accelerometer bias it peaks at ${accelPeak} metres after ${P.accel.time_to_peak_s} seconds.`;
  return (
    <svg {...svgBox(w, h, fluid)} role="img" aria-label={aria}>
      <text x={L} y={12} className={C.tick}>
        distance from the hover point (m)
      </text>
      <Axes f={f} xTicks={[0, 20, 40, 60, 80]} yTicks={[0, 200, 400, 600]} yFmt={(v) => num(v)} xTitle="time since attack start (s)" />
      <line x1={sx(0)} x2={sx(0)} y1={top - 4} y2={bottom} className={C.mark} />
      <path d={bandPath(T4, clamp0(minus(a.mean, a.std)), plus(a.mean, a.std), sx, sy, -Infinity, T_MAX)} className={C.refBand} />
      <path d={linePath(T4, a.mean, sx, sy, -Infinity, T_MAX)} className={C.refLine} />
      <path d={bandPath(T4, clamp0(minus(g.mean, g.std)), plus(g.mean, g.std), sx, sy, -Infinity, T_MAX)} className={C.inkBand} />
      <path d={linePath(T4, g.mean, sx, sy, -Infinity, T_MAX)} className={C.inkLine} />
      {/* peak of the mean curve (Table 1): dot, hairline down to the time axis, label just above the
          dot, between the 400 m and 600 m gridlines */}
      {/* the hairline stops above the accelerometer label where the two would cross (narrow screens);
          the label runs about 200 px left of the right edge */}
      <line
        x1={sx(P.gyro.time_to_peak_s)}
        x2={sx(P.gyro.time_to_peak_s)}
        y1={sy(gyroPeak)}
        y2={sx(P.gyro.time_to_peak_s) > sx.r1 - 200 ? sy(0) - 26 : bottom}
        className={C.mark}
      />
      <circle cx={sx(P.gyro.time_to_peak_s)} cy={sy(gyroPeak)} r={3.5} className="fill-foreground" />
      <text x={sx(P.gyro.time_to_peak_s)} y={sy(gyroPeak) - 12} textAnchor="middle" className={C.label}>
        <tspan>gyroscope </tspan>
        <tspan className={C.muted}>{` ${num(gyroPeak, 1)}${NBSP}m at ${num(P.gyro.time_to_peak_s)}${NBSP}s`}</tspan>
      </text>
      <text x={sx.r1} y={sy(0) - 8} textAnchor="end" className={C.label + " " + C.halo}>
        <tspan>accelerometer </tspan>
        <tspan className={C.muted}>{` ${num(accelPeak, 1)}${NBSP}m at ${num(P.accel.time_to_peak_s)}${NBSP}s`}</tspan>
      </text>
    </svg>
  );
}

// "404.5 ± 125.4 m": the line may break only before "±" (narrow screens).
const pm = (v: number[], d: number, dSd: number, u: string) => `${num(v[0], d)} ±${NBSP}${num(v[1], dSd)}${NBSP}${u}`;

/** Paper Table 1. In a cell under 30rem (container query) the relative difference moves under the metric name. */
export function Table1() {
  const rows = [
    { metric: "Detection delay", gyro: pm(P.gyro.detection_delay_s, 3, 3, "s"), accel: pm(P.accel.detection_delay_s, 3, 1, "s"), diff: "17.9× longer" },
    { metric: "Peak deviation", gyro: pm(P.gyro.peak_deviation_m, 1, 1, "m"), accel: pm(P.accel.peak_deviation_m, 1, 1, "m"), diff: "184× larger" },
    { metric: "Time to peak deviation", gyro: `${num(P.gyro.time_to_peak_s, 1)}${NBSP}s`, accel: `${num(P.accel.time_to_peak_s, 1)}${NBSP}s`, diff: "16.3× longer" },
  ];
  const th = "py-2 pr-3 text-left align-bottom font-medium text-foreground";
  const td = "py-2 pr-3 align-top text-foreground";
  // Wide cell: four columns. Narrow cell: the "Difference" column is hidden and its value is shown
  // under the metric name instead. Each copy is display:none at the other width, so screen readers
  // meet the value once at any width.
  const wideOnly = "hidden @min-[30rem]:table-cell";
  return (
    <table className="w-full border-collapse text-sm tabular-nums">
      <caption className="pb-2 text-left text-sm text-muted-foreground">
        Mean{NBSP}±{NBSP}standard deviation over 50 hovers per sensor.
      </caption>
      <thead>
        <tr className="border-b border-gap-rule">
          <th scope="col" className={th}>
            <span className="sr-only">Metric</span>
          </th>
          <th scope="col" className={th}>
            Gyroscope
          </th>
          <th scope="col" className={th + " pr-0 @min-[30rem]:pr-3"}>
            <abbr title="Accelerometer" className="no-underline @min-[30rem]:hidden">
              Accel.
            </abbr>
            <span className="hidden @min-[30rem]:inline">Accelerometer</span>
          </th>
          <th scope="col" className={th + " pr-0 " + wideOnly}>
            Difference
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.metric} className="border-b border-gap-rule">
            <th scope="row" className={td + " text-left font-normal text-muted-foreground"}>
              {r.metric}
              <span className="block text-foreground @min-[30rem]:hidden">
                {r.diff}
              </span>
            </th>
            <td className={td}>{r.gyro}</td>
            <td className={td + " pr-0 @min-[30rem]:pr-3"}>{r.accel}</td>
            <td className={td + " pr-0 " + wideOnly}>{r.diff}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-0 @container">
      <p className={TEXT_LABEL + " m-0 mb-2"}>{title}</p>
      {children}
    </div>
  );
}

/** Chart width of the desktop first-paint variant: one of two columns in the 72rem band. */
const DESKTOP_CELL_W = 560;

/**
 * A chart at the measured cell width, or (first paint) a phone and a desktop variant, chosen by
 * the cell's width with a container query, each filling the cell at the chart's fixed height.
 */
function Responsive({ cw, chart }: { cw: number | null; chart: (w: number, fluid: boolean) => ReactNode }) {
  if (cw !== null) return <>{chart(cw, false)}</>;
  return (
    <>
      <div className="@min-[30rem]:hidden">{chart(PHONE_W, true)}</div>
      <div className="hidden @min-[30rem]:block">{chart(DESKTOP_CELL_W, true)}</div>
    </>
  );
}

export default function Preliminary() {
  const ref = useRef<HTMLDivElement | null>(null);
  const W = useMeasuredWidth(ref);
  // Two columns from 45rem (720px), the same breakpoint as the grid's container query.
  const cw = W === null ? null : W >= 720 ? Math.floor((W - 32) / 2) : W;
  return (
    <figure className="not-prose my-10 @container">
      <div ref={ref} className="grid w-full grid-cols-1 gap-x-8 gap-y-10 @min-[45rem]:grid-cols-2">
        <Panel title="Gyro bias: the UAV rolls to −38.0° in 9 s">
          <Responsive cw={cw} chart={(w, fluid) => <RollChart w={w} fluid={fluid} />} />
        </Panel>
        <Panel title="The estimator learns a gyro bias far later than an accelerometer bias">
          <Responsive cw={cw} chart={(w, fluid) => <EstimateChart w={w} fluid={fluid} />} />
        </Panel>
        <Panel title="Result: the UAV drifts 404.5 m instead of 2.2 m">
          <Responsive cw={cw} chart={(w, fluid) => <DriftChart w={w} fluid={fluid} />} />
        </Panel>
        <Panel title="Table 1 of the paper">
          <div className="overflow-x-auto">
            <Table1 />
          </div>
        </Panel>
      </div>
      <figcaption className={CAPTION}>
        Means of 50 simulated hovers per sensor at 60{NBSP}m (PX4 v1.15.4, jMAVSim; paper Figs.{NBSP}3–4): a 0.06{NBSP}rad/s
        gyroscope bias on the x axis or a 0.6{NBSP}m/s² accelerometer bias on the y axis, applied at t{NBSP}={NBSP}0; bands show
        ±1 standard deviation. Roll is shown for the gyroscope bias only, as in the paper.
      </figcaption>
    </figure>
  );
}
