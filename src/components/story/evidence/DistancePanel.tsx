// V3 indirect observability (paper Fig. 4b, Table 1): distance from the hover point under each
// bias on one zero-based scale, with the first 10 s magnified in an inset (the accelerometer's
// 2.2 m is invisible at the 400 m scale). Printed peaks come from table1.paper.
import { useEffect, useId, useRef } from "react";
import { NBSP } from "../../../lib/gap/format";
import {
  bandPath,
  linePath,
  minus,
  num,
  plus,
  scale,
} from "../../motivation/lib";
import { FIG4, P, T4_MAX, v23Time } from "./data";
import type { PanelProps } from "./RollPanel";
import { frame, T, UNPLAYED } from "./shared";

const clamp0 = (v: number[]) => v.map((x) => Math.max(0, x));

export function DistancePanel({ w, h, clock, active }: PanelProps) {
  const uid = "v3" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const narrow = w < 600;
  const L = 44;
  const R = narrow ? 6 : 12;
  const top = 26;
  // the first 10 s, magnified: beside the main plot (desktop) or under it (phone)
  const IW = 250;
  const bottom = narrow ? h - 150 : h - 36;
  const mainR = narrow ? w - R : w - R - IW - 28;
  const sx = scale(-2, T4_MAX, L, mainR);
  const sy = scale(0, 600, bottom, top);
  const t4 = FIG4.t_s;
  const g = FIG4.deviation_m.gyro;
  const a = FIG4.deviation_m.accel;
  const gPeak = P.gyro.peak_deviation_m[0];
  const gT = P.gyro.time_to_peak_s;
  const aPeak = P.accel.peak_deviation_m[0];
  const aT = P.accel.time_to_peak_s;

  const iL = narrow ? 0 : mainR + 28;
  const iR = w - R;
  const iw = iR - iL;
  const iT = narrow ? bottom + 28 : top;
  const ih = narrow ? h - 2 - iT : Math.round((bottom - top) * 0.7);
  const iB = iT + ih;
  const ix = scale(-2, 10, iL + 34, iR - 10);
  const iy = scale(0, 6, iB - 24, iT + 26);

  const main = (
    <>
      <path
        d={bandPath(
          t4,
          clamp0(minus(g.mean, g.std)),
          plus(g.mean, g.std),
          sx,
          sy,
          -Infinity,
          T4_MAX,
        )}
        className="fill-gap-estimate/15"
      />
      <path
        d={linePath(t4, a.mean, sx, sy, -Infinity, T4_MAX)}
        className="stroke-gap-accel fill-none stroke-2 [stroke-linejoin:round]"
      />
      <path
        d={linePath(t4, g.mean, sx, sy, -Infinity, T4_MAX)}
        className="stroke-gap-estimate fill-none stroke-[2.5] [stroke-linejoin:round]"
      />
    </>
  );
  const inset = (
    <>
      <path
        d={linePath(t4, g.mean, ix, iy, -Infinity, 7)}
        className="stroke-gap-estimate fill-none stroke-2 [stroke-linejoin:round]"
      />
      <path
        d={linePath(t4, a.mean, ix, iy, -Infinity, 10)}
        className="stroke-gap-accel fill-none stroke-2 [stroke-linejoin:round]"
      />
    </>
  );

  const clip = useRef<SVGRectElement | null>(null);
  const clipI = useRef<SVGRectElement | null>(null);
  const cursor = useRef<SVGLineElement | null>(null);
  const icursor = useRef<SVGLineElement | null>(null);
  const peakG = useRef<SVGGElement | null>(null);
  const peakA = useRef<SVGGElement | null>(null);
  const paint = (td: number) => {
    const x = sx(Math.min(td, T4_MAX));
    clip.current?.setAttribute("width", String(Math.max(0, x - sx.r0 + 1)));
    cursor.current?.setAttribute("x1", String(x));
    cursor.current?.setAttribute("x2", String(x));
    const xi = ix(Math.min(td, 10));
    clipI.current?.setAttribute("width", String(Math.max(0, xi - ix.r0 + 1)));
    icursor.current?.setAttribute("x1", String(xi));
    icursor.current?.setAttribute("x2", String(xi));
    peakG.current?.setAttribute("opacity", td >= gT ? "1" : "0.2");
    peakA.current?.setAttribute("opacity", td >= aT ? "1" : "0.2");
  };
  useEffect(() => {
    if (!clock || !active) return;
    const fn = (c: number) => paint(v23Time(c));
    fn(clock.t);
    return clock.subscribe(fn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clock, active, w, h]);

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
        <clipPath id={`${uid}-i`}>
          <rect
            ref={clipI}
            x={ix.r0 - 1}
            y={iT}
            width={ix.r1 - ix.r0 + 2}
            height={ih}
          />
        </clipPath>
        <clipPath id={`${uid}-ib`}>
          <rect x={iL} y={iy(6.6)} width={iw} height={iB - iy(6.6)} />
        </clipPath>
      </defs>
      <text x={0} y={12} className={T.tick}>
        Distance from the hover point (m)
      </text>
      {[0, 200, 400, 600].map((v) => (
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
      {(narrow ? [0, 20, 40, 60] : [0, 20, 40, 60, 80]).map((v) => (
        <text
          key={v}
          x={sx(v)}
          y={bottom + 16}
          textAnchor="middle"
          className={T.tick}
        >
          {num(v)}
        </text>
      ))}
      <text
        x={sx.r1}
        y={bottom + (narrow ? 16 : 32)}
        textAnchor="end"
        className={T.tick}
      >
        {narrow ? "Time (s)" : "Time since attack start (s)"}
      </text>
      <line x1={sx(0)} x2={sx(0)} y1={top - 4} y2={bottom} className={T.axis} />

      <g className={UNPLAYED}>{main}</g>
      <g clipPath={`url(#${uid}-c)`}>{main}</g>

      <text
        x={sx(17) - 8}
        y={sy(300)}
        textAnchor="end"
        className={T.label + " " + T.halo}
      >
        Gyroscope
      </text>
      <text x={sx(24)} y={sy(0) - 8} className={T.label + " " + T.halo}>
        Accelerometer
      </text>
      <g ref={peakG}>
        <line
          x1={sx(gT)}
          x2={sx(gT)}
          y1={sy(gPeak)}
          y2={bottom}
          className="stroke-gap-target/80 stroke-1"
        />
        <circle
          cx={sx(gT)}
          cy={sy(gPeak)}
          r={4.5}
          className="fill-gap-estimate stroke-background stroke-2"
        />
        <text
          x={sx(gT)}
          y={sy(gPeak) - 14}
          textAnchor="middle"
          className={T.label + " font-medium " + T.halo}
        >
          {`${num(gPeak, 1)}${NBSP}m at ${num(gT, 1)}${NBSP}s`}
        </text>
      </g>
      <line
        ref={cursor}
        x1={sx(T4_MAX)}
        x2={sx(T4_MAX)}
        y1={top - 4}
        y2={bottom}
        className="stroke-foreground stroke-1"
      />

      {/* inset: the first 10 s, magnified */}
      <rect
        x={iL}
        y={iT}
        width={iw}
        height={ih}
        className="fill-background stroke-gap-rule stroke-1"
      />
      <text x={iL + 8} y={iT + 15} className={T.value}>
        First 10{NBSP}s, magnified (m)
      </text>
      {[0, 6].map((v) => (
        <g key={v}>
          <line
            x1={ix.r0}
            x2={ix.r1}
            y1={iy(v)}
            y2={iy(v)}
            className={T.grid}
          />
          <text x={ix.r0 - 5} y={iy(v) + 4} textAnchor="end" className={T.tick}>
            {num(v)}
          </text>
        </g>
      ))}
      <text x={ix(6.2)} y={iy(4.6)} className={T.value + " " + T.halo}>
        Gyroscope
      </text>
      <text
        x={ix(9.6)}
        y={iy(1.3) - 6}
        textAnchor="end"
        className={T.value + " " + T.halo}
      >
        Accelerometer
      </text>
      {[0, 5, 10].map((v) => (
        <text
          key={v}
          x={ix(v)}
          y={iB - 7}
          textAnchor="middle"
          className={T.tick}
        >
          {num(v)}
        </text>
      ))}
      <g clipPath={`url(#${uid}-ib)`}>
        <g className={UNPLAYED}>{inset}</g>
        <g clipPath={`url(#${uid}-i)`}>{inset}</g>
      </g>
      <g ref={peakA}>
        <rect
          x={ix(aT) - 4.5}
          y={iy(aPeak) - 4.5}
          width={9}
          height={9}
          className="fill-gap-accel stroke-background stroke-2"
        />
        <text
          x={ix(aT) - 8}
          y={iy(aPeak) - 10}
          textAnchor="end"
          className={T.label + " font-medium " + T.halo}
        >
          {`${num(aPeak, 1)}${NBSP}m at ${num(aT, 1)}${NBSP}s`}
        </text>
      </g>
      <line
        ref={icursor}
        x1={ix(10)}
        x2={ix(10)}
        y1={iT + 24}
        y2={iB - 24}
        className="stroke-foreground stroke-1"
      />
    </svg>
  );
}
