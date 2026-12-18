// V2 slow path (paper Fig. 4a, Table 1): when the EKF first notices each bias (printed delays on a
// 0-3 s ruler, played in real time), then its bias estimate over the whole 89 s as a share of the
// applied bias. The plot connects mean samples (the series is sampled once per second).
import { useEffect, useId, useRef } from "react";
import { NBSP } from "../../../lib/gap/format";
import { linePath, bandPath, minus, num, plus, scale } from "../../motivation/lib";
import {
  ACCEL_BIAS,
  FIG4,
  GYRO_BIAS,
  P,
  REAL_END,
  T4_MAX,
  v23Time,
} from "./data";
import type { PanelProps } from "./RollPanel";
import { frame, T, UNPLAYED } from "./shared";

const pctOf = (v: number[], b: number) => v.map((x) => (100 * x) / b);

export function EstimatePanel({ w, h, clock, active }: PanelProps) {
  const uid = "v2" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const narrow = w < 640;
  const L = 44;
  const R = narrow ? 6 : 12;
  // Side-by-side on desktop (left: 0-3 s first detectable change; right: 0-89 s EKF response)
  const leftEnd = narrow ? w - R : Math.round(w * 0.38);
  const cLeft = narrow ? L : leftEnd + 54;
  const cBottom = h - 36;
  const rTop = narrow ? 20 : 26;
  const rAxis = narrow ? rTop + 34 + 42 + 26 : cBottom;
  const rowA = narrow ? rTop + 34 : Math.round(rTop + (rAxis - rTop) * 0.34);
  const rowG = narrow ? rowA + 42 : Math.round(rTop + (rAxis - rTop) * 0.68);
  const sr = scale(0, REAL_END, L, leftEnd);
  const dA = P.accel.detection_delay_s[0];
  const dG = P.gyro.detection_delay_s[0];
  // full response (right column on desktop, bottom on narrow)
  const cTop = narrow ? rAxis + 64 : 26;
  const sx = scale(-2, T4_MAX, cLeft, w - R);
  const sy = scale(-20, 110, cBottom, cTop);
  const t4 = FIG4.t_s;
  const g = FIG4.ekf_estimate.gyro_radps;
  const a = FIG4.ekf_estimate.accel_mps2;
  const gm = pctOf(g.mean, GYRO_BIAS);
  const gs = pctOf(g.std, GYRO_BIAS);
  const am = pctOf(a.mean, ACCEL_BIAS);
  const as = pctOf(a.std, ACCEL_BIAS);

  const series = (
    <>
      <path
        d={bandPath(t4, minus(am, as), plus(am, as), sx, sy, -Infinity, T4_MAX)}
        className="fill-gap-accel/15"
      />
      <path
        d={bandPath(t4, minus(gm, gs), plus(gm, gs), sx, sy, -Infinity, T4_MAX)}
        className="fill-gap-estimate/15"
      />
      <path
        d={linePath(t4, am, sx, sy, -Infinity,T4_MAX)}
        className="stroke-gap-accel fill-none stroke-2"
      />
      <path
        d={linePath(t4, gm, sx, sy, -Infinity,T4_MAX)}
        className="stroke-gap-estimate fill-none stroke-[2.5]"
      />
    </>
  );

  const clip = useRef<SVGRectElement | null>(null);
  const cursor = useRef<SVGLineElement | null>(null);
  const needle = useRef<SVGLineElement | null>(null);
  const mA = useRef<SVGGElement | null>(null);
  const mG = useRef<SVGGElement | null>(null);
  const paint = (td: number) => {
    const x = sx(Math.min(td, T4_MAX));
    clip.current?.setAttribute("width", String(Math.max(0, x - sx.r0 + 1)));
    cursor.current?.setAttribute("x1", String(x));
    cursor.current?.setAttribute("x2", String(x));
    const nx = sr(Math.min(td, REAL_END));
    needle.current?.setAttribute("x1", String(nx));
    needle.current?.setAttribute("x2", String(nx));
    mA.current?.setAttribute("opacity", td >= dA ? "1" : "0.25");
    mG.current?.setAttribute("opacity", td >= dG ? "1" : "0.25");
  };
  useEffect(() => {
    if (!clock || !active) return;
    const fn = (c: number) => paint(v23Time(c));
    fn(clock.t);
    return clock.subscribe(fn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clock, active, w, h]);

  const lbl = (s: string, d: number) => `${s} ${num(d, 3)}${NBSP}s`;
  return (
    <svg {...frame(w, h, !clock)} aria-hidden="true">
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

      {/* ruler: first detectable change */}
      <text x={0} y={12} className={T.tick}>
        Detection delay · first 3{NBSP}s in real time
      </text>
      {[0, 1, 2, 3].map((v) => (
        <g key={v}>
          <line
            x1={sr(v)}
            x2={sr(v)}
            y1={narrow ? rTop + 8 : rTop - 4}
            y2={rAxis}
            className={T.grid}
          />
          <text x={sr(v)} y={rAxis + 16} textAnchor="middle" className={T.tick}>
            {num(v)}
          </text>
        </g>
      ))}
      <line x1={sr.r0} x2={sr.r1} y1={rAxis} y2={rAxis} className={T.axis} />
      <text x={sr.r1} y={rAxis + 32} textAnchor="end" className={T.tick}>
        Time since attack start (s)
      </text>
      <line
        x1={sr(0)}
        x2={sr(dA)}
        y1={rowA}
        y2={rowA}
        className={narrow ? "stroke-gap-accel/90 stroke-[6]" : "stroke-gap-accel/90 stroke-[10]"}
      />
      <line
        x1={sr(0)}
        x2={sr(dG)}
        y1={rowG}
        y2={rowG}
        className={narrow ? "stroke-gap-estimate/90 stroke-[6]" : "stroke-gap-estimate/90 stroke-[10]"}
      />
      {!narrow && (
        <text
          x={sr(1.5)}
          y={Math.round((rowA + rowG) / 2) + 4}
          textAnchor="middle"
          className="fill-muted-foreground text-xs font-medium"
        >
          17.9× slower detection
        </text>
      )}
      <g ref={mA}>
        <rect
          x={sr(dA) - 5}
          y={rowA - 5}
          width={10}
          height={10}
          className="fill-gap-accel stroke-background stroke-2"
        />
        <text x={sr(0)} y={rowA - 12} className={T.label + " " + T.halo}>
          {lbl("Accelerometer", dA)}
        </text>
      </g>
      <g ref={mG}>
        <circle
          cx={sr(dG)}
          cy={rowG}
          r={5.5}
          className="fill-gap-estimate stroke-background stroke-2"
        />
        <text
          x={sr(0)} y={rowG - 12}
          className={T.label + " " + T.halo}
        >
          {lbl("Gyroscope", dG)}
        </text>
      </g>
      <line
        ref={needle}
        x1={sr(REAL_END)}
        x2={sr(REAL_END)}
        y1={narrow ? rTop + 8 : rTop - 4}
        y2={rAxis}
        className="stroke-foreground stroke-1"
      />

      {/* full response */}
      <text x={narrow ? 0 : cLeft - 4} y={cTop - 14} className={T.tick}>
        EKF bias estimate (% of applied bias)
      </text>
      {[0, 50, 100].map((v) => (
        <g key={v}>
          <line
            x1={sx.r0}
            x2={sx.r1}
            y1={sy(v)}
            y2={sy(v)}
            className={T.grid}
          />
          <text x={cLeft - 6} y={sy(v) + 4} textAnchor="end" className={T.tick}>
            {num(v)}
          </text>
        </g>
      ))}
      {(narrow ? [0, 20, 40, 60, 80] : [0, 10, 20, 30, 40, 50, 60, 70, 80]).map(
        (v) => (
          <text
            key={v}
            x={sx(v)}
            y={cBottom + 16}
            textAnchor="middle"
            className={T.tick}
          >
            {num(v)}
          </text>
        ),
      )}
      <text x={sx.r1} y={cBottom + 32} textAnchor="end" className={T.tick}>
        Time since attack start (s)
      </text>
      <line
        x1={sx(0)}
        x2={sx(0)}
        y1={cTop - 4}
        y2={cBottom}
        className={T.axis}
      />
      <line
        x1={sx(0)}
        x2={sx.r1}
        y1={sy(100)}
        y2={sy(100)}
        className="stroke-muted-foreground stroke-[1.5]"
      />
      <text
        x={sx.r1}
        y={sy(100) - 6}
        textAnchor="end"
        className={T.value + " " + T.halo}
      >
        Applied bias, 100%
      </text>

      <g className={UNPLAYED}>{series}</g>
      <g clipPath={`url(#${uid}-c)`}>{series}</g>

      <text x={sx(8)} y={sy(80)} className={T.label + " " + T.halo}>
        Accelerometer
      </text>
      <text
        x={sx(narrow ? 40 : 48)}
        y={sy(6)}
        className={T.label + " " + T.halo}
      >
        Gyroscope
      </text>
      <line
        ref={cursor}
        x1={sx(T4_MAX)}
        x2={sx(T4_MAX)}
        y1={cTop - 4}
        y2={cBottom}
        className="stroke-foreground stroke-1"
      />
    </svg>
  );
}
