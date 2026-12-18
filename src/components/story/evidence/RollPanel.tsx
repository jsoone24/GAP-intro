// V1 fast path (paper Fig. 3): the applied gyro bias step, the roll rate the controller sees and the
// true roll rate, and the roll angle, with the UAV seen from behind rolling in step with a time
// cursor. Recorded means only (roll is the logged ground truth, not an integration).
import { useEffect, useId, useRef } from "react";
import type { SharedClock } from "../../../lib/gap/clock";
import { NBSP } from "../../../lib/gap/format";
import {
  bandPath,
  lerpAt,
  linePath,
  minus,
  num,
  plus,
  scale,
} from "../../motivation/lib";
import { FIG3, GYRO_BIAS, SNAPS, V1_T0, V1_T1, v1Time } from "./data";
import { frame, T, UNPLAYED } from "./shared";

const deg = (v: number) => `${num(v, 1)}°`;
/** Width of the widest live readout ("roll −38.0° at 9.0 s", 13px), for centring the glyph group. */
const READ_W = 110;

/** Quadcopter seen from behind, level; the caller rotates it (right wing down positive). */
export function Airframe({ half, ghost = false }: { half: number; ghost?: boolean }) {
  const rotor = half * 0.46;
  const cls = ghost ? "stroke-gap-rule fill-none" : "stroke-foreground";
  return (
    <g className={cls}>
      <line
        x1={-half}
        x2={half}
        y1={0}
        y2={0}
        strokeWidth={ghost ? 1 : 3}
        strokeLinecap="round"
      />
      {!ghost && (
        <rect
          x={-7}
          y={-4}
          width={14}
          height={10}
          rx={1.5}
          className="fill-foreground"
          strokeWidth={0}
        />
      )}
      {[-half, half].map((cx) => (
        <g key={cx}>
          <line x1={cx} x2={cx} y1={0} y2={-6} strokeWidth={ghost ? 1 : 2} />
          <line
            x1={cx - rotor}
            x2={cx + rotor}
            y1={-7}
            y2={-7}
            strokeWidth={ghost ? 1 : 2.5}
            strokeLinecap="round"
          />
        </g>
      ))}
    </g>
  );
}

export interface PanelProps {
  w: number;
  h: number;
  /** Paint from this clock (measured render); null = server render at the rest frame. */
  clock: SharedClock | null;
  active: boolean;
}

export function RollKey() {
  const item = "inline-flex items-center gap-2";
  return (
    <p className="text-foreground m-0 mb-2 flex flex-wrap gap-x-5 gap-y-1 text-base leading-5">
      <span className={item}>
        <svg width="20" height="10" aria-hidden="true">
          <path
            d="M0 8H8V2H20"
            className="stroke-gap-computed fill-none stroke-2"
          />
        </svg>
        Applied gyro bias, 0.06{NBSP}rad/s
      </span>
      <span className={item}>
        <svg width="20" height="10" aria-hidden="true">
          <line
            x1="0"
            x2="20"
            y1="5"
            y2="5"
            className="stroke-gap-believed stroke-2"
          />
        </svg>
        Autopilot’s belief (rate seen)
      </span>
      <span className={item}>
        <svg width="20" height="10" aria-hidden="true">
          <line
            x1="0"
            x2="20"
            y1="5"
            y2="5"
            className="stroke-foreground stroke-[2.5]"
          />
        </svg>
        Ground truth (true rate & roll)
      </span>
    </p>
  );
}

export function RollPanel({ w, h, clock, active }: PanelProps) {
  const uid = "v1" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const narrow = w < 760;
  const half = narrow ? 24 : 32;
  // The rear-view glyph and its live readout sit in their own region outside the plot, so the
  // time cursor never crosses them: a band above the charts on phones, a column to the right on
  // wider stages.
  const band = narrow ? 64 : 0;
  const col = narrow ? 0 : Math.round(w * .44);
  const L = 50;
  const R = narrow ? 12 : 12 + col;
  const rateTop = band + 22;
  const rateBottom = rateTop + Math.round((h - band) * 0.34);
  const rollTop = rateBottom + 46;
  const rollBottom = h - 36;
  const sx = scale(V1_T0, V1_T1, L, w - R);
  const sr = scale(-0.45, 0.2, rateBottom, rateTop);
  const sa = scale(-50, 5, rollBottom, rollTop);
  const t = FIG3.t_s;
  const est = FIG3.roll_rate_estimated_radps.mean;
  const gt = FIG3.roll_rate_groundtruth_radps.mean;
  const roll = FIG3.roll_groundtruth_deg.mean;
  const rollSd = FIG3.roll_groundtruth_deg.std;
  const xTicks = narrow ? [0, 3, 6, 9] : [-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  // Glyph centre, and the text beside (phone) or under (column) it. Phone: the glyph (with its
  // horizon line) and the text form one group centred in the drawing. Column: the group is centred
  // in the free column and vertically across both plots, its text centred under the glyph.
  const glyphW = half + 14;
  const gx = narrow
    ? Math.round((w - (2 * glyphW + 12 + READ_W)) / 2) + glyphW
    : w - col/2;
  const gy = narrow ? band / 2 + 2 : h - 75;
  const tx = narrow ? gx + glyphW + 12 : gx;
  // Column: the live readout keeps a fixed left edge (centred at its widest, the rest frame) so it
  // does not jitter sideways as digits and the minus sign come and go.
  const readX = narrow ? tx : gx;
  const anchor = narrow ? "start" : "middle";
  const capY = narrow ? gy - 6 : gy - half - 20;
  const readY = narrow ? gy + 14 : gy + half + 30;

  const series = (
    <>
      <path
        d={`M${sx(V1_T0)} ${sr(0)}H${sx(0)}V${sr(GYRO_BIAS)}H${sx(V1_T1)}`}
        className="stroke-gap-computed fill-none stroke-2"
      />
      <path
        d={linePath(t, est, sx, sr, V1_T0, V1_T1)}
        className="stroke-gap-believed fill-none stroke-[1.75] [stroke-linejoin:round]"
      />
      <path
        d={linePath(t, gt, sx, sr, V1_T0, V1_T1)}
        className="stroke-foreground fill-none stroke-2 [stroke-linejoin:round]"
      />
      <path
        d={bandPath(
          t,
          minus(roll, rollSd),
          plus(roll, rollSd),
          sx,
          sa,
          V1_T0,
          V1_T1,
        )}
        className="fill-foreground/10"
      />
      <path
        d={linePath(t, roll, sx, sa, V1_T0, V1_T1)}
        className="stroke-foreground fill-none stroke-[2.5] [stroke-linejoin:round]"
      />
    </>
  );

  const zoom = useRef<SVGLineElement>(null);
  const phase=useRef<SVGGElement>(null);
  const zx = scale(-.02,.10,narrow ? 49 : w-col+46,w-22);
  const compactLabels = zx(.1)-zx(-.02)<335;
  const zy = scale(-.10,.10,narrow ? h+175 : capY-42,narrow ? h+50 : 56);
  const clip = useRef<SVGRectElement | null>(null);
  const cursor = useRef<SVGLineElement | null>(null);
  const body = useRef<SVGGElement | null>(null);
  const dot = useRef<SVGCircleElement | null>(null);
  const read = useRef<SVGTextElement | null>(null);
  const paint = (td: number) => {
    const x = sx(td);
    const position = String(zx(Math.max(-.02, Math.min(.1, td))));
    const step = td<0 ? -1 : td<.02 ? 0 : td<.04 ? 1 : td<.1 ? 2 : 3;
    if(phase.current && phase.current.dataset.step !== String(step)){
      phase.current.dataset.step = String(step);
      // Inherit the tab panel’s visibility. Explicit SVG visibility="visible"
      // overrides the hidden panel and leaks these labels onto V2 and V3.
      Array.from(phase.current.children).forEach((el, i) => {
        if (step === 3 || i === step) el.removeAttribute("visibility");
        else el.setAttribute("visibility", "hidden");
      });
    }
    zoom.current?.setAttribute("x1",position);
    zoom.current?.setAttribute("x2",position);
    const r = lerpAt(t, roll, td);
    clip.current?.setAttribute("width", String(Math.max(0, x - sx.r0 + 1)));
    cursor.current?.setAttribute("x1", String(x));
    cursor.current?.setAttribute("x2", String(x));
    body.current?.setAttribute(
      "transform",
      `translate(${gx} ${gy}) rotate(${r.toFixed(2)})`,
    );
    dot.current?.setAttribute("cx", String(x));
    dot.current?.setAttribute("cy", String(sa(r)));
    if (read.current)
      read.current.textContent = `roll ${deg(r)} at ${num(td, 1)}${NBSP}s`;
  };
  useEffect(() => {
    if (!clock || !active) return;
    const fn = (c: number) => paint(v1Time(c));
    fn(clock.t);
    return clock.subscribe(fn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clock, active, w, h]);

  const rest = V1_T1;
  const restRoll = lerpAt(t, roll, rest);
  return (
    <svg {...frame(w, h+(narrow ? 236 : 0), !clock)} aria-hidden="true">
      <g>
        <text x={narrow ? 0 : w-col+8} y={narrow?h+29:27} className="text-base font-semibold fill-foreground">First 100 ms · roll rate (rad/s)</text>
        {[-.1,0,.1].map(value=><g key={value}>
          <line x1={zx(-.02)} x2={zx(.10)} y1={zy(value)} y2={zy(value)} className="stroke-gap-rule"/>
          <text x={zx(-.02)-6} y={zy(value)+5} textAnchor="end" className={T.tick}>{value}</text>
        </g>)}
        {[0,.02,.04,.06,.08,.1].map(value=><text key={value} x={zx(value)} y={zy(-.1)+22} textAnchor="middle" className={T.tick}>{Math.round(1000*value)}</text>)}
        <path d={`M${zx(-.02)} ${zy(0)}H${zx(0)}V${zy(GYRO_BIAS)}H${zx(.10)}`} className="fill-none stroke-gap-computed stroke-2"/>
        {[est,gt].map((values,j)=><path key={j} d={linePath(t,values,zx,zy,-.02,.10)} className={j?"fill-none stroke-foreground stroke-2":"fill-none stroke-gap-believed stroke-2"}/>)}
        <line ref={zoom} x1={zx(.10)} x2={zx(.10)} y1={zy(.1)} y2={zy(-.1)} stroke="var(--gap-target)" strokeWidth="2.5"/>
        <g ref={phase}>
          {[
            {label:"Injection · 0 ms", at:0, value:GYRO_BIAS, color:"var(--gap-computed)"},
            {label:compactLabels ? "Spike · 20 ms" : "Reported spike · 20 ms", at:.02, value:lerpAt(t,est,.02), color:"var(--gap-believed)"},
            {label:"Actual roll · 40 ms", at:.04, value:lerpAt(t,gt,.04), color:"var(--foreground)"},
          ].map(({at,label,value,color},i)=>{
            const x=zx(at),y=zy(value), textY=zy(i===2?-.086:.085);
            const labelX = i===0 ? zx(-.02) : i===1 ? zx(.1) : x;
            const endX = i===1 ? zx(.052) : x;
            return <g key={at}>
              <circle cx={x} cy={y} r={11} fill={color} opacity=".18"/>
              <path d={"M"+x+" "+y+"L"+endX+" "+textY} fill="none" stroke={color} strokeWidth={1.6}/>
              <circle cx={x} cy={y} r={5} fill={color} stroke="var(--background)" strokeWidth={2}/>
              <text x={labelX} y={textY+5} textAnchor={i===0?"start":i===1?"end":"middle"} className="text-xs font-semibold" fill={color} stroke="var(--background)" strokeWidth="5" paintOrder="stroke">{label}</text>
            </g>
          })}
        </g>
      </g>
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
      {/* rate chart */}
      <text x={0} y={band + 12} className={T.tick}>
        Roll rate (rad/s)
      </text>
      {[-0.4, -0.2, 0, 0.2].map((v) => (
        <g key={v}>
          <line
            x1={sx.r0}
            x2={sx.r1}
            y1={sr(v)}
            y2={sr(v)}
            className={T.grid}
          />
          <text x={L - 6} y={sr(v) + 4} textAnchor="end" className={T.tick}>
            {num(v, 1)}
          </text>
        </g>
      ))}
      {/* roll chart */}
      <text x={0} y={rollTop - 12} className={T.tick}>
        Roll angle (°)
      </text>
      {[0, -20, -40].map((v) => (
        <g key={v}>
          <line
            x1={sx.r0}
            x2={sx.r1}
            y1={sa(v)}
            y2={sa(v)}
            className={T.grid}
          />
          <text x={L - 6} y={sa(v) + 4} textAnchor="end" className={T.tick}>
            {num(v)}
          </text>
        </g>
      ))}
      {xTicks.map((v) => (
        <text
          key={v}
          x={sx(v)}
          y={rollBottom + 16}
          textAnchor="middle"
          className={T.tick}
        >
          {num(v)}
        </text>
      ))}
      <text x={sx.r1} y={rollBottom + 32} textAnchor="end" className={T.tick}>
        Time since attack start (s)
      </text>
      {/* the paper's snapshot times (step stops) */}
      {SNAPS.map((s) => (
        <line
          key={s.t}
          x1={sx(s.t)}
          x2={sx(s.t)}
          y1={rollBottom}
          y2={rollBottom + 5}
          className={T.axis}
        />
      ))}
      {/* bias applied at t = 0 */}
      <line
        x1={sx(0)}
        x2={sx(0)}
        y1={rateTop - 4}
        y2={rollBottom}
        className={T.axis}
      />

      <g className={UNPLAYED}>{series}</g>
      <g clipPath={`url(#${uid}-c)`}>{series}</g>

      {/* printed result */}
      <circle
        cx={sx(9)}
        cy={sa(-38)}
        r={3.5}
        className="fill-foreground stroke-background stroke-2"
      />
      <text
        x={narrow ? sx(5) : sx(9) - 12}
        y={sa(-38) + (narrow ? 4 : 20)}
        textAnchor="end"
        className={T.label + " font-medium " + T.halo}
      >
        {deg(-38.0)} at 9{NBSP}s
      </text>

      {/* cursor */}
      <line
        ref={cursor}
        x1={sx(rest)}
        x2={sx(rest)}
        y1={rateTop - 4}
        y2={rollBottom}
        className="stroke-foreground stroke-1"
      />
      <circle
        ref={dot}
        cx={sx(rest)}
        cy={sa(restRoll)}
        r={4}
        className="fill-foreground stroke-background stroke-2"
      />

      {/* the UAV seen from behind */}
      <g transform={`translate(${gx} ${gy})`}>
        <line
          x1={-half - 14}
          x2={half + 14}
          y1={0}
          y2={0}
          className="stroke-gap-rule stroke-1"
        />
      </g>
      <g
        ref={body}
        transform={`translate(${gx} ${gy}) rotate(${restRoll.toFixed(2)})`}
      >
        <Airframe half={half} />
      </g>
      <text textAnchor={anchor} ref={read} x={readX} y={readY} className={T.label}>
        {`roll ${deg(restRoll)} at ${num(rest, 1)}${NBSP}s`}
      </text>
      <text x={tx} y={capY} textAnchor={anchor} className={T.value}>
        Seen from behind
      </text>
    </svg>
  );
}
