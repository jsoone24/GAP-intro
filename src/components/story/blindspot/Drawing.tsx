// One BlindSpot drawing (wide or narrow geometry). Static markup only; the moving parts register
// their elements in `reg` and are painted from the figure clock (see timeline.ts), so a frame never
// re-renders React. The markup itself is the rest frame's layout; paint() sets the moving values.
import type { ReactNode } from "react";
import { head } from "../../explain/parts";
import type { Geo, Rect } from "./geometry";
import { poly } from "./geometry";
import { BIAS, DETECT_S, SIM_END, driftM, estimate, rollDeg } from "./data";

import FigureIcon from "../FigureIcon";

export type Reg = (key: string) => (el: SVGElement | null) => void;

export const FAST_POOL = 11;
export const BRANCH_POOL = 4;
export const GPS_POOL = 2;
export const TEAL_POOL = 2;
const Y_MAX = 0.065;
// Box text: 12 in from the box edges; title baseline at inset 8 + cap height; body lines below it.
const PAD = 12;
const TITLE_Y = 18;
const LINE_Y = 38;
const LINE_H = 17;

function Box({ b, title, right, lines, keyBox = false, boxRef, hl }: { b: Rect; title: string; right?: string; lines?: ReactNode[]; keyBox?: boolean; boxRef?: (el: SVGElement | null) => void; hl?: boolean }) {
  return (
    <g>
      <rect ref={boxRef} data-hl={hl ? "1" : undefined} className={keyBox ? "xd-box-key bs-box" : "xd-box"} x={b.x + 0.5} y={b.y + 0.5} width={b.w - 1} height={b.h - 1} rx="2" />
      {b.w>=180 && <FigureIcon name={title==="GPS"?"gps":title==="IMU"?"chip":title==="Rate controller"?"learn":"layers"} size={17} x={b.x+9} y={b.y+4}/>}
      <text className="xd-title" x={b.x + (b.w>=180?32:PAD)} y={b.y + TITLE_Y}>
        {title}
      </text>
      {right && (
        <text className="xd-sub" x={b.x + b.w - PAD} y={b.y + TITLE_Y} textAnchor="end">
          {right}
        </text>
      )}
      {lines?.map((l, i) => (
        <g key={i} transform={`translate(${b.x + PAD} ${b.y + LINE_Y + i * LINE_H})`}>
          {l}
        </g>
      ))}
    </g>
  );
}

/** Rear view of a quadcopter, centred on its body, in units of `s`. */
export function DroneShape({ s, ghost = false }: { s: number; ghost?: boolean }) {
  const k = (v: number) => +(v * s).toFixed(2);
  const ink = ghost ? "bs-ghost" : "bs-ink";
  return (
    <g className={ghost ? "bs-ghost-g" : undefined}>
      {/* rotor discs */}
      <ellipse className={ghost ? "bs-ghost-disc" : "bs-disc"} cx={k(-54)} cy={k(-14)} rx={k(30)} ry={k(3.5)} />
      <ellipse className={ghost ? "bs-ghost-disc" : "bs-disc"} cx={k(54)} cy={k(-14)} rx={k(30)} ry={k(3.5)} />
      {/* masts */}
      <rect className={ink} x={k(-56)} y={k(-12)} width={k(4)} height={k(8)} />
      <rect className={ink} x={k(52)} y={k(-12)} width={k(4)} height={k(8)} />
      {/* motor pods and arms */}
      <rect className={ink} x={k(-60)} y={k(-5)} width={k(12)} height={k(10)} rx={k(2)} />
      <rect className={ink} x={k(48)} y={k(-5)} width={k(12)} height={k(10)} rx={k(2)} />
      <rect className={ink} x={k(-50)} y={k(-2)} width={k(100)} height={k(4)} />
      {/* body */}
      <rect className={ink} x={k(-20)} y={k(-10)} width={k(40)} height={k(22)} rx={k(5)} />
      {/* legs */}
      <path className={ghost ? "bs-ghost-line" : "bs-leg"} d={`M${k(-12)} ${k(11)}L${k(-22)} ${k(30)}M${k(12)} ${k(11)}L${k(22)} ${k(30)}M${k(-28)} ${k(30)}H${k(-16)}M${k(16)} ${k(30)}H${k(28)}`} />
    </g>
  );
}

export function chartScales(g: Geo) {
  const c = g.chart;
  return {
    sx: (t: number) => c.x + (t / SIM_END) * c.w,
    sy: (v: number) => c.y + c.h - (v / Y_MAX) * c.h,
  };
}

export default function Drawing({ g, reg, label }: { g: Geo; reg: Reg; label: string }) {
  const wide = g.key === "w";
  const { sx, sy } = chartScales(g);
  const c = g.chart;
  const sc = g.scene;
  const j = g.junction;
  const id = `bs-${g.key}`;
  const dashUp = g.dashed[1][1] < g.dashed[0][1];

  // Estimate trace (sampled every 0.1 s) and the attacker's bias step, over the simulated window.
  const estPts: string[] = [];
  for (let i = 0; i <= SIM_END * 10; i++) {
    const t = i / 10;
    estPts.push(`${sx(t).toFixed(1)} ${sy(estimate(t)).toFixed(1)}`);
  }
  const estD = "M" + estPts.join("L");
  const biasD = `M${sx(0)} ${sy(0)}V${sy(BIAS)}H${sx(SIM_END)}`;
  const detX = sx(DETECT_S);
  const detY = sy(estimate(DETECT_S));

  // Arrows along the fast path, between the boxes (the pulses travel underneath the boxes).
  const fy = g.fast[0][1];
  const fx = g.fast[0][0];
  const fastSegs: [number, number, number, number, "right" | "down"][] = wide
    ? [
        [g.imu.x + g.imu.w, fy, j.cx - j.r, fy, "right"],
        [j.cx + j.r, fy, g.rate.x, fy, "right"],
        [g.rate.x + g.rate.w, fy, g.motors.x, fy, "right"],
        [g.motors.x + g.motors.w, fy, sc.x, fy, "right"],
      ]
    : [
        [fx, g.imu.y + g.imu.h, fx, j.cy - j.r, "down"],
        [fx, j.cy + j.r, fx, g.rate.y, "down"],
        [fx, g.rate.y + g.rate.h, fx, g.motors.y, "down"],
        [fx, g.motors.y + g.motors.h, fx, sc.y, "down"],
      ];

  const ground = sc.ground;
  // Rest frame (server render): the end of the simulated window.
  const finalX = +(sc.droneX - driftM(SIM_END) * sc.pxPerM).toFixed(1);
  const finalRoll = rollDeg(SIM_END).toFixed(2);

  return (
    <svg className="xd bs-svg" viewBox={`0 ${wide ? -108 : 0} ${g.W} ${g.H}`} role="img" aria-label={label} width="100%">
      <defs>
        <clipPath id={`${id}-clip`}>
          <rect ref={reg("clip")} x={c.x - 2} y={c.y - 20} width={c.w + 4} height={c.h + 26} />
        </clipPath>
        <clipPath id={`${id}-scene`}>
          <rect x={sc.x} y={sc.y} width={sc.w} height={sc.h} />
        </clipPath>
      </defs>

      <rect x={1} y={wide?-107:1} width={wide?750:356} height={wide?74:72} rx={9}
        fill="var(--gap-computed)" fillOpacity=".08" stroke="var(--gap-computed)" strokeOpacity=".38" />
      <rect x={1} y={wide?-24:79} width={wide?750:356} height={wide?266:321} rx={9}
        fill="var(--gap-believed)" fillOpacity=".055" stroke="var(--gap-believed)" strokeOpacity=".32" />
      <text className="xd-title xd-strong" textAnchor="end" x={wide?735:346} y={wide?-64:43}>Outside UAV</text>
      <text className="xd-title xd-strong" textAnchor="end" x={wide?735:346} y={wide?1:99}>Inside UAV</text>
      {g.divider && <path className="xd-rule" d={poly(g.divider)} />}

      {/* ---------------- connectors ---------------- */}
      {fastSegs.map(([x0, y0, x1, y1, d], i) => (
        <g key={i}>
          <path className="xd-fast" d={d === "right" ? `M${x0} ${y0}H${x1 - 8}` : `M${x0} ${y0}V${y1 - 8}`} />
          <path className="xd-head" d={head(x1, y1, d, 9, 5)} />
        </g>
      ))}
      <path className="xd-line" d={poly(g.branch.slice(0, -1).concat([[g.branch[2][0] - (wide ? 5 : 0), g.branch[2][1] - (wide ? 0 : 5)]]))} />
      <circle className="xd-ink" cx={g.branch[0][0]} cy={g.branch[0][1]} r="3" />
      <path className="xd-head" d={head(g.branch[2][0], g.branch[2][1], wide ? "right" : "down")} />
      <path className="xd-line" d={wide ? `M${g.gpsPath[0][0]} ${g.gpsPath[0][1]}H${g.gpsPath[1][0] - 5}` : `M${g.gpsPath[0][0]} ${g.gpsPath[0][1]}V${g.gpsPath[1][1] - 5}`} />
      <path className="xd-head" d={head(g.gpsPath[1][0], g.gpsPath[1][1], wide ? "right" : "down")} />
      {/* slow correction: the bias estimate goes to the subtraction */}
      <path className="xd-slow" d={poly(g.teal.slice(0, -1).concat([[g.teal[3][0] + (wide ? 0 : 6), g.teal[3][1] + (wide ? 6 : 0)]]))} />
      <path className="xd-head-slow" d={head(g.teal[3][0], g.teal[3][1], wide ? "up" : "left")} />
      <text className="xd-note xd-est-text" x={g.tealLabel.x} y={g.tealLabel.y} textAnchor={g.tealLabel.anchor}>
        Bias estimate, published
      </text>
      <text className="xd-note xd-est-text" x={g.tealLabel.x} y={g.tealLabel.y + 17} textAnchor={g.tealLabel.anchor}>
        about once a second
      </text>

      {/* ---------------- pulses (under the boxes) ---------------- */}
      {Array.from({ length: GPS_POOL }, (_, i) => (
        <circle key={"g" + i} ref={reg("gps" + i)} className="bs-pulse-gps" r="3.5" cx="0" cy="0" style={{ visibility: "hidden" }} />
      ))}
      {Array.from({ length: TEAL_POOL }, (_, i) => (
        <circle key={"t" + i} ref={reg("teal" + i)} className="bs-pulse-teal" r="4.5" cx="0" cy="0" style={{ visibility: "hidden" }} />
      ))}
      {Array.from({ length: BRANCH_POOL }, (_, i) => (
        <circle key={"b" + i} ref={reg("branch" + i)} className="bs-pulse" r="4" cx="0" cy="0" style={{ visibility: "hidden" }} />
      ))}
      {Array.from({ length: FAST_POOL }, (_, i) => (
        <circle key={"f" + i} ref={reg("fast" + i)} className="bs-pulse" r="5" cx="0" cy="0" style={{ visibility: "hidden" }} />
      ))}
      {/* the attacker's bias: down the assumed link, then the first biased sample on the fast path */}
      <circle ref={reg("marker")} className="bs-marker" r="5.5" cx="0" cy="0" style={{ visibility: "hidden" }} />

      {/* ---------------- step 1 only: the attacker's slot, empty (solid rule, never dashed) ---------------- */}
      <g ref={reg("noAttack")} className="xd-fade" style={{ opacity: 0 }}>
        <rect className="bs-empty" x={g.attacker.x + 0.5} y={g.attacker.y + 0.5} width={g.attacker.w - 1} height={g.attacker.h - 1} rx="2" />
        <text className="xd-note" x={g.attacker.x + PAD} y={g.attacker.y + TITLE_Y}>
          No attack
        </text>
        <text className="xd-sub" x={g.attacker.x + PAD} y={g.attacker.y + LINE_Y}>
          actual rotation
        </text>
      </g>

      {/* ---------------- attacker and the assumed delivery ---------------- */}
      <g ref={reg("attacker")} className="xd-fade" style={{ opacity: 1 }}>
        <rect className="xd-box" x={g.attacker.x + 0.5} y={g.attacker.y + 0.5} width={g.attacker.w - 1} height={g.attacker.h - 1} rx="2" />
        <FigureIcon name="attacker" x={g.attacker.x + 9} y={g.attacker.y + 3} size={20} className="text-gap-computed" />
        <text className="xd-title" x={g.attacker.x + PAD + 22} y={g.attacker.y + TITLE_Y}>
          Attacker’s bias
        </text>
        <text className="xd-text" x={g.attacker.x + PAD} y={g.attacker.y + LINE_Y}>
          0.06 rad/s, constant
        </text>
        <path className="xd-assumed" d={poly([g.dashed[0], [g.dashed[1][0], g.dashed[1][1] + (dashUp ? 6 : -6)]])} />
        <path className="xd-head-assumed" d={head(g.dashed[1][0], g.dashed[1][1], dashUp ? "up" : "down")} />
        <text className="xd-note" x={g.dashedLabel.x} y={g.dashedLabel.y}>
          Assumed delivery
        </text>
      </g>

      {/* ---------------- boxes ---------------- */}
      <Box
        b={g.imu}
        keyBox
        title="IMU"
        right="200 Hz"
        lines={[
          <text className="xd-text" key="g">
            gyroscope
            <tspan ref={reg("biasText") as (el: SVGTSpanElement | null) => void} className="xd-fade bs-strong" style={{ opacity: 1 }}>
              {" + bias"}
            </tspan>
          </text>,
          <text className="xd-text" key="a">
            accelerometer
          </text>,
        ]}
      />
      <rect ref={reg("biasSwatch")} className="xd-computed xd-fade" x={g.imu.x + g.imu.w - PAD - 10} y={g.imu.y + LINE_Y - 9} width="10" height="10" rx="1" style={{ opacity: 1 }} />

      {/* the subtraction: reading minus the published estimate */}
      <circle className="xd-box-key" cx={j.cx} cy={j.cy} r={j.r} />
      <path className="xd-line" d={`M${j.cx - 5} ${j.cy}H${j.cx + 5}`} />
      {g.junctionLabel && (
        <text className="xd-sub" x={g.junctionLabel.x} y={g.junctionLabel.y} textAnchor="middle">
          gyro − estimate
        </text>
      )}

      <Box
        b={g.rate}
        keyBox
        boxRef={reg("rateBox")}
        hl
        title="Rate controller"
        lines={[
          <text className="xd-note" key="e">
            every gyro sample
          </text>,
          <text ref={reg("rateNote") as (el: SVGTextElement | null) => void} className="xd-text bs-strong xd-fade" key="c" style={{ opacity: 1 }}>
            opposes sensed roll
          </text>,
        ]}
      />
      <g>
        <rect ref={reg("motorsBox")} className="xd-box-key bs-box" x={g.motors.x + 0.5} y={g.motors.y + 0.5} width={g.motors.w - 1} height={g.motors.h - 1} rx="2" />
        {wide&&<FigureIcon name="drone" size={17} x={g.motors.x+9} y={g.motors.y+4}/>}
        <text className="xd-title" x={g.motors.x + (wide?32:PAD)} y={g.motors.y + TITLE_Y}>
          Motors
        </text>
        {/* Two-line boxes (wide) get a body like their row neighbours; the narrow one-line box keeps the title only. */}
        {g.motors.h >= 60 && (
          <>
            <text className="xd-text" x={g.motors.x + PAD} y={g.motors.y + LINE_Y}>
              change thrust
            </text>
            <text className="xd-text" x={g.motors.x + PAD} y={g.motors.y + LINE_Y + LINE_H}>
              immediately
            </text>
          </>
        )}
      </g>
      <Box
        b={g.gps}
        title="GPS"
        right="5–10 Hz"
        lines={[
          <text className="xd-text" key="p">
            position, velocity
          </text>,
        ]}
      />
      <Box
        b={g.ekf}
        title={wide ? "Sensor fusion (EKF)" : "Sensor fusion"}
        lines={[
          <text className="xd-text" key="s">
            {wide ? "states and" : "EKF state and"}
          </text>,
          <text className="xd-text xd-est-text" key="b">
            gyro-bias estimate
          </text>,
        ].slice(0, 2)}
      />

      {/* The rates are typical values; the caption's source line says so (no free-floating label). */}

      {/* ---------------- the drone ---------------- */}
      <g clipPath={`url(#${id}-scene)`}>
        {/* the ground spans the chart's plot below it */}
        <path className="xd-rule" d={`M${c.x} ${ground}H${c.x + c.w}`} />
        <g transform={`translate(${sc.droneX} ${sc.droneY})`}>
          <path className="bs-ghost-line" d={`M0 ${-48 * sc.s}V${ground - sc.droneY - 4}`} />
          <DroneShape s={sc.s} ghost />
        </g>
        <g ref={reg("drone")} transform={`translate(${finalX} ${sc.droneY}) rotate(${finalRoll})`}>
          <DroneShape s={sc.s} />
        </g>
      </g>
      <text className="xd-group" x={sc.x} y={sc.y + TITLE_Y}>
        Actual motion
      </text>
      <text ref={reg("start")} className="xd-sub xd-fade" x={sc.droneX} y={ground - 8} textAnchor="middle">
        level at the start
      </text>
      <text ref={reg("roll")} className="xd-text xd-fade" x={finalX} y={ground - 8} textAnchor="middle" style={{ opacity: 1 }}>
        rolled and drifting
      </text>

      {/* ---------------- the bias and its estimate ---------------- */}
      <text className="xd-title" x={sc.x} y={c.titleY}>
        Gyro bias on the roll axis (rad/s)
      </text>
      <path className="xd-rule" d={`M${c.x} ${sy(0)}H${c.x + c.w}`} />
      <text className="xd-sub" x={c.x - 6} y={sy(0) + 4} textAnchor="end">
        0
      </text>
      <text className="xd-sub" x={c.x - 6} y={sy(BIAS) + 4} textAnchor="end">
        0.06
      </text>
      {[0, 3, 6, 9].map((t) => (
        <text key={t} className="xd-sub" x={sx(t)} y={c.y + c.h + 16} textAnchor={t === 0 ? "start" : t === 9 ? "end" : "middle"}>
          {t === 0 ? "0 s" : `${t} s`}
        </text>
      ))}
      {wide && (
        <text className="xd-sub" x={c.x + c.w} y={c.y + c.h + 33} textAnchor="end">
          after the bias starts
        </text>
      )}
      <g clipPath={`url(#${id}-clip)`}>
        <path className="bs-bias-line" d={biasD} />
        <path className="bs-est-line" d={estD} />
        <text className="xd-text" x={c.x + c.w} y={sy(BIAS) - 7} textAnchor="end">
          attacker’s bias
        </text>
        <text className="xd-text xd-est-text" x={c.x + c.w} y={sy(0) - 12} textAnchor="end">
          EKF estimate
        </text>
      </g>
      {/* before the onset: a flat zero line (the server frame is the end, so it starts hidden) */}
      <g ref={reg("noBias")} className="xd-fade" style={{ opacity: 0 }}>
        <path className="bs-bias-line" d={`M${c.x} ${sy(0)}H${c.x + c.w}`} />
        <text className="xd-text" x={c.x + c.w} y={sy(0) - 8} textAnchor="end">
          no bias
        </text>
      </g>
      <path ref={reg("cursor")} className="bs-cursor" d={`M${c.x} ${c.y - 4}V${c.y + c.h}`} style={{ opacity: 0 }} />
      <g ref={reg("detect")} className="xd-fade" style={{ opacity: 1 }}>
        <circle className="bs-detect" cx={detX} cy={detY} r="4" />
        <text className="xd-text bs-halo" x={detX + 8} y={sy(BIAS) + (wide ? 28 : 24)}>
          {wide ? "estimate first moves" : "first moves"}
        </text>
        <path className="xd-line-dim" d={`M${detX} ${detY - 6}V${sy(BIAS) + (wide ? 32 : 28)}`} />
      </g>
    </svg>
  );
}
