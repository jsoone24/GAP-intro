// What the three inspection points hold: observation, action, reward (paper Sec. 4.1-4.4, Eq. 1).
// Content follows learning/ObsActionReward.tsx and learning/TrainDeploy.astro in compact form.
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { tweenText } from "../../../lib/gap/motion";
import { FOCUS } from "../../../lib/gap/ui";
import { MINUS } from "../../../lib/gap/format";
import { LIMIT, type Mode } from "./timeline";
import type { InspectKey } from "./Diagram";

const b = (axis: "x" | "y") => (
  <>
    b<sub className="text-[0.75em]">{axis}</sub>
  </>
);

const ACTOR_VALUES: [string, number][] = [
  ["time since attack start", 1],
  ["target position relative to the UAV", 3],
  ["velocity", 3],
  ["attitude", 3],
  ["angular rates", 3],
  ["geometric features: distance, direction, closing speed, heading error, altitude and geofence margins, in target, speed", 8],
  ["previous action", 2],
];
const CRITIC_VALUES: [string, number][] = [
  ["EKF bias estimates and variances", 12],
  ["GPS and heading innovations and variances", 14],
  ["controller setpoints", 12],
  ["test ratios and position accuracy", 5],
  ["navigation, control and failsafe flags", 9],
  ["EKF bias estimate minus the applied bias", 3],
];

// Both lists share one numeric track, exactly two tabular digits wide and right-aligned, so the
// heading, the two-digit counts and the track's left edge sit on one x in both columns.
function List({ head, items, muted }: { head: ReactNode; items: [string, number][]; muted?: boolean }) {
  return (
    <div>
      <p className={`m-0 text-sm font-medium ${muted ? "text-muted-foreground" : "text-foreground"}`}>{head}</p>
      <ul className="m-0 mt-1.5 list-none p-0 text-sm leading-snug">
        {items.map(([name, n]) => (
          <li key={name} className="flex gap-3 border-t border-gap-rule py-1 first:border-t-0">
            <span className="w-[2ch] shrink-0 text-right tabular-nums text-muted-foreground">{n}</span>
            <span className={muted ? "text-muted-foreground" : "text-foreground"}>{name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function BiasBar({ v }: { v: number }) {
  const W = 200;
  const H = 14;
  const x = (u: number) => ((u + LIMIT) / (2 * LIMIT)) * W;
  const x0 = x(0);
  const x1 = x(Math.max(-LIMIT, Math.min(LIMIT, v)));
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block max-w-full shrink" aria-hidden="true">
      <rect x={0} y={0} width={W} height={H} style={{ fill: "var(--muted)" }} />
      <rect x={Math.min(x0, x1)} y={2} width={Math.max(1, Math.abs(x1 - x0))} height={H - 4} style={{ fill: "var(--gap-computed)" }} />
      <line x1={x0} x2={x0} y1={0} y2={H} style={{ stroke: "var(--foreground)" }} strokeWidth={1} />
    </svg>
  );
}

const fmt = (v: number) => `${v < 0 ? MINUS : v > 0 ? "+" : ""}${Math.abs(v).toFixed(3)} rad/s`;

function BiasValue({ value, playing }: { value: number; playing: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const previous = useRef(value);
  useLayoutEffect(() => {
    const from = previous.current;
    previous.current = value;
    if (ref.current) return tweenText(ref.current, playing ? from : value, value, fmt);
  }, [value, playing]);
  return <span ref={ref} className="w-28 text-right tabular-nums text-foreground">{fmt(value)}</span>;
}

export default function Inspector({ tab, mode, act, playing }: { tab: InspectKey; mode: Mode; act: [number, number]; playing: boolean }) {
  if (tab === "observation")
    return (
      <div>
        <p className="m-0 text-base leading-normal text-foreground">
          Visual tracking (
          <a href="#bib-li2024robust" data-cite="li2024robust">
            Li et al., 2024
          </a>
          ) or broadcast telemetry can supply 21 observations. The other two inputs are the actor’s outputs from the previous second.
        </p>
        <details className="df-all mt-3">
          <summary className={`w-fit cursor-pointer text-sm text-muted-foreground hover:text-foreground ${FOCUS}`}>All 78 values</summary>
          <div className="mt-2 grid gap-x-8 gap-y-4 md:grid-cols-2">
            <List head="Actor and critic: 23 values" items={ACTOR_VALUES} />
            <List
              head={mode === "deploy" ? "Not available in deployment: 55 values" : "Critic only, in training: 55 values"}
              items={CRITIC_VALUES}
              muted={mode === "deploy"}
            />
          </div>
        </details>
      </div>
    );
  if (tab === "action")
    return (
      <div>
        <p className="m-0 text-base leading-normal text-foreground">
          Once per second the actor computes a gyro bias for the x and y axes, each within ±0.06&nbsp;rad/s. Each bias is held for 1&nbsp;s, until the next decision.
        </p>
        <div className="mt-3 grid w-fit grid-cols-[auto_auto_minmax(0,200px)] items-center gap-x-3 gap-y-1.5 text-sm">
          {([0, 1] as const).map((i) => (
            <div key={i} className="contents">
              <span className="text-muted-foreground">{b(i === 0 ? "x" : "y")}</span>
              <BiasValue value={act[i]} playing={playing} />
              <BiasBar v={act[i]} />
            </div>
          ))}
          <span />
          <span />
          <span className="flex justify-between text-xs tabular-nums text-muted-foreground">
            <span>{MINUS}0.06</span>
            <span>0</span>
            <span>+0.06</span>
          </span>
        </div>
      </div>
    );
  if (tab === "injection")
    return (
      <div className="space-y-2 text-base leading-normal text-foreground">
        <ul className="list-disc space-y-2 pl-5">
          <li>The dashed line marks an assumed capability.</li>
          <li>Prior studies examined <a href="#bib-gao2023exploring">acoustic</a> and <a href="#bib-oi2025signal">optical</a> interference.</li>
          <li>Section 04 describes how we emulated this effect.</li>
        </ul>
      </div>
    );
  return (
    <div>
      {mode === "deploy" ? (
        <p className="m-0 text-base leading-normal text-foreground">Reward is available only during training.</p>
      ) : (
        <p className="m-0 text-base leading-normal text-foreground">During training, the reward scores each step’s progress toward the target.</p>
      )}
      <table className="mt-3 w-full max-w-[36rem] border-collapse text-sm leading-snug lg:max-w-[44rem]">
        <tbody>
          {(
            [
              ["distance", "0.1 × metres closer since the last step"],
              ["velocity", "0.025 × closing speed (m/s)"],
              ["time", `${MINUS}0.01 every step`],
              ["terminal", <>+20 on entering the target<br/>{MINUS}20 on timeout, altitude violation or excessive deviation</>],
            ] as const
          ).map(([name, rule]) => (
            <tr key={name} className="border-t border-gap-rule align-baseline first:border-t-0">
              <th scope="row" className={`w-24 py-1 pr-3 text-left font-normal ${mode === "deploy" ? "text-muted-foreground" : "text-foreground"}`}>{name}</th>
              <td className="py-1 text-muted-foreground">{rule}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-base">
        <li><strong>Start.</strong> The drone starts 60 m above the ground, facing north, at a random point on a circle of radius 220 m.</li>
      </ul>
      <details className="mt-3 text-sm leading-normal text-muted-foreground">
        <summary className={`w-fit cursor-pointer py-1.5 text-foreground ${FOCUS}`}>Reward designs we discarded</summary>
        <p className="m-0 mt-1">Not in the paper; from the authors’ training notes.</p>
        <ul className="m-0 mt-1.5 list-disc pl-5">
          <li>A penalty for moving away from the target at the start taught the policy not to move at all, which lost fewer points.</li>
          <li>A stronger time penalty taught the policy to fail quickly, with arbitrary actions, to pay less time penalty.</li>
        </ul>
      </details>
    </div>
  );
}
