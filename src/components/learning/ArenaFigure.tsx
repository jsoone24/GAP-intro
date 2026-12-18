// The evaluation arena seen from above (section 04): the target at the
// origin, the 220 m start ring with the 12 evaluation directions (every UAV starts heading north),
// the two curriculum targets, and one flight of the trained policy per direction (1 Hz tracks,
// linearly interpolated), all on one clock.
//
// Motion (useFigureClock: autoplays once at 60% visible, pauses off screen, one figure at a time;
// reduced motion rests on the last frame):
//   0-1.8 s   the stage-1 target (20 m sphere) hands over to the stage-2 target (10 m cylinder)
//   1.8 s on  the 12 flights draw from their start points together, at 8x real time; a UAV turns
//             magenta as it enters the cylinder.
// Rest frame: every path complete, inside the cylinder.
// Interaction: a start point (click or Enter/Space) isolates its flight; "All starts" restores the
// ensemble; the slider scrubs flight time.
// Lab hook: ?t=<0..1> freezes the clock at that fraction (screenshots), no autoplay.
import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { sec } from "../../lib/gap/format";
import { LINK_BTN } from "../../lib/gap/ui";
import Scrubber from "../story/Scrubber";
import { inspect, useFigureClock } from "../story/useFigureClock";
import { unpackArena, type PackedArena } from "./data";

interface Props {
  /** JSON of the packed paths (packArena in data.ts; one string keeps the island props small). */
  data: string;
  spawnRadius: number;
  /** Beside the training curve (LearningArena): from 64rem the six children take the pair's shared rows. */
  paired?: boolean;
}

/** Real seconds for the target handover before the flights start. */
const INTRO = 1.8;
/** Flight seconds per real second while the flights draw. */
const SPEED = 8;
/** Size used before the box is measured (server render): the desktop arena width. */
const W0 = 520;
const CARDINAL: Record<number, string> = {
  0: "N",
  90: "E",
  180: "S",
  270: "W",
};
/** Safe inset of the drawing's edge labels and scale bar, in SVG units (= CSS px). */
const SAFE = 12;
/** Background halo that keeps a label legible over the paths. */
const HALO = {
  paintOrder: "stroke",
  stroke: "var(--background)",
  strokeWidth: 3,
  strokeLinejoin: "round",
} as const;

const where = (b: number) =>
  CARDINAL[b]
    ? { N: "north", E: "east", S: "south", W: "west" }[CARDINAL[b]]!
    : `${b}°`;
/** One decimal: server and browser trig differ in the last bits (hydration must match). */
const r1 = (v: number) => Math.round(v * 10) / 10;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => {
  const x = clamp01(v);
  return x * x * (3 - 2 * x);
};

/** Last index with t[i] <= tq. */
function idx(t: number[], tq: number): number {
  let lo = 0;
  let hi = t.length - 1;
  if (tq <= t[0]) return 0;
  if (tq >= t[hi]) return hi;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (t[mid] <= tq) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export default function ArenaFigure({ data, spawnRadius, paired = false }: Props) {
  const { paths } = useMemo(
    () => unpackArena(JSON.parse(data) as PackedArena),
    [data],
  );
  const tEnd = useMemo(() => Math.max(...paths.map((p) => p.tEntry)), [paths]);
  const dur = INTRO + tEnd / SPEED;
  const flightT = (u: number) =>
    Math.min(tEnd, Math.max(0, (u - INTRO) * SPEED));

  const figRef = useRef<HTMLElement>(null);
  const lab = useMemo(() => {
    if (typeof location === "undefined") return null;
    const v = new URLSearchParams(location.search).get("t");
    return v == null ? null : clamp01(Number(v));
  }, []);
  const clock = useFigureClock(figRef, dur, {
    noAutoplay: lab != null,
    restTime: dur,
  });
  useEffect(() => {
    if (lab != null) clock.seek(lab * dur);
  }, [clock, lab, dur]);

  const [sel, setSel] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const flownRef = useRef<(SVGPolylineElement | null)[]>([]);
  const dotsRef = useRef<(SVGCircleElement | null)[]>([]);
  const sphereRef = useRef<SVGCircleElement>(null);
  const cylRef = useRef<SVGCircleElement>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) =>
      setW(Math.round(e.contentRect.width)),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const W = w || W0;
  // Ring inset: the N and S letters outside the ring (text box about 16 tall, 17 out from the ring)
  // keep a 12-unit safe inset from the edge.
  const pad = 38;
  // On narrow screens the heading and caption carry the ring dimensions.
  const compact = W < 420;
  const ringLab = [SAFE + 15, SAFE + 33];
  const s = (W / 2 - pad) / spawnRadius;
  const c = W / 2;
  const ringR = spawnRadius * s;
  const px = useMemo(
    () =>
      paths.map((p) =>
        p.x.map((x, i) => [c + x * s, c - p.y[i] * s] as [number, number]),
      ),
    [paths, c, s],
  );
  const full = useMemo(
    () =>
      px.map((pts) =>
        pts.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(" "),
      ),
    [px],
  );

  // Paint from the clock (no React render per frame).
  useEffect(() => {
    const paint = (u: number) => {
      const k = ease((u - 0.5) / 0.9); // 0: stage-1 target, 1: stage-2 target
      sphereRef.current?.setAttribute(
        "stroke-opacity",
        (1 - 0.6 * k).toFixed(3),
      );
      sphereRef.current?.setAttribute("stroke-width", (2 - 1 * k).toFixed(2));
      cylRef.current?.setAttribute("opacity", (0.25 + 0.75 * k).toFixed(3));
      const t = flightT(u);
      paths.forEach((p, i) => {
        const pts = px[i];
        const j = idx(p.t, t);
        let hx = pts[j][0];
        let hy = pts[j][1];
        if (j < p.t.length - 1 && t > p.t[j]) {
          const f = (t - p.t[j]) / (p.t[j + 1] - p.t[j]);
          hx += (pts[j + 1][0] - hx) * f;
          hy += (pts[j + 1][1] - hy) * f;
        }
        let str = "";
        for (let q = 0; q <= j; q++)
          str += `${pts[q][0].toFixed(1)},${pts[q][1].toFixed(1)} `;
        str += `${hx.toFixed(1)},${hy.toFixed(1)}`;
        flownRef.current[i]?.setAttribute("points", str);
        const d = dotsRef.current[i];
        if (d) {
          d.setAttribute("cx", hx.toFixed(1));
          d.setAttribute("cy", hy.toFixed(1));
          d.style.fill =
            t >= p.tEntry - 1e-6 ? "var(--gap-target)" : "var(--foreground)";
        }
      });
    };
    paint(clock.t);
    return clock.subscribe(paint);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clock, paths, px, tEnd]);

  const seekFlight = (time: number) => {
    inspect(clock);
    clock.seek(Math.max(INTRO, time));
  };

  const chosen = sel == null ? null : paths[sel];
  const status = chosen
    ? `Start at ${where(chosen.bearing)}: in the target after ${sec(chosen.tEntry, 1)}.`
    : "All 12 start points. Select one to follow its flight.";

  return (
    <figure
      ref={figRef}
      className={
        "not-prose m-0 min-w-0" +
        (paired ? " lg:row-span-6 lg:grid lg:grid-rows-subgrid" : "")
      }
      aria-labelledby="arena-title"
    >
      <p
        id="arena-title"
        className="text-foreground m-0 mb-4 text-lg leading-[1.5625rem] font-semibold text-balance sm:text-xl sm:leading-7"
      >
        12 test flights from 220 m around the{" "}
        <span className="text-gap-target">target</span>
      </p>
      <p className="text-muted-foreground m-0 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          <svg width="10" height="12" viewBox="-6 -8 12 14" aria-hidden="true">
            <circle cy={2} r={3.5} style={{ fill: "var(--foreground)" }} />
            <line
              x1={0}
              x2={0}
              y1={2}
              y2={-7}
              style={{ stroke: "var(--foreground)" }}
              strokeWidth={1.5}
            />
          </svg>
          Start (N)
        </span>
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          <svg width="14" height="10" viewBox="0 0 18 12" aria-hidden="true">
            <line
              x1="0"
              x2="18"
              y1="6"
              y2="6"
              style={{ stroke: "var(--foreground)" }}
              strokeWidth={1.5}
            />
          </svg>
          Path
        </span>
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          <svg width="12" height="12" viewBox="-7 -7 14 14" aria-hidden="true">
            <circle
              r="5.5"
              style={{
                fill: "color-mix(in oklab, var(--gap-target) 14%, transparent)",
                stroke: "var(--gap-target)",
              }}
              strokeWidth={1.5}
            />
          </svg>
          10&nbsp;m cylinder
        </span>
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          <svg width="12" height="12" viewBox="-7 -7 14 14" aria-hidden="true">
            <circle
              r="6"
              fill="none"
              style={{ stroke: "var(--gap-target)" }}
              strokeWidth={1}
              strokeOpacity={0.5}
            />
          </svg>
          20&nbsp;m sphere
        </span>
        {chosen ? (
          <button
            type="button"
            className={`${LINK_BTN} relative -my-3 ml-auto shrink-0`}
            onClick={() => setSel(null)}
          >
            All starts
          </button>
        ) : (
          <span className="ml-auto text-muted-foreground/80">Select a start</span>
        )}
      </p>

      <div ref={boxRef} className="relative mt-3 aspect-square w-full">
        <svg
          viewBox={`0 0 ${W} ${W}`}
          className="arena-map absolute inset-0 block h-full w-full"
          role="group"
          aria-label={`Top view. The target sits at the centre; twelve UAVs start on a ${spawnRadius} m ring around it, one every 30 degrees, all heading north. Each flight curves into the 10 m target cylinder, the slowest after ${sec(tEnd, 1)}.`}
        >
          {/* concentric range rings (100 m, 200 m) and 220 m start ring */}
          {[100, 200].map((rm) => (
            <g key={`ring-${rm}`} aria-hidden="true">
              <circle
                cx={c}
                cy={c}
                r={rm * s}
                fill="none"
                style={{ stroke: "var(--gap-rule)" }}
                strokeWidth={0.85}
                strokeDasharray="3 3"
              />
              <text
                x={r1(c + rm * s * Math.SQRT1_2)}
                y={r1(c + rm * s * Math.SQRT1_2 - 4)}
                textAnchor="middle"
                className="fill-muted-foreground text-xs tabular-nums"
                style={HALO}
              >
                {rm}&nbsp;m
              </text>
            </g>
          ))}
          <circle
            cx={c}
            cy={c}
            r={ringR}
            fill="none"
            style={{ stroke: "var(--gap-rule)" }}
            strokeWidth={1}
          />
          {!compact && <g><text
            x={W - SAFE}
            y={ringLab[0]}
            textAnchor="end"
            className="fill-muted-foreground text-sm"
          >
            Start ring, {spawnRadius}&nbsp;m
          </text>
          <text
            x={W - SAFE}
            y={ringLab[1]}
            textAnchor="end"
            className="fill-muted-foreground text-sm"
          >
            at 60&nbsp;m altitude
          </text>
          </g>}
          {Object.entries(CARDINAL).map(([b, label]) => {
            const a = (Number(b) * Math.PI) / 180;
            const r = ringR + (Number(b) % 180 === 0 ? 17 : 15);
            return (
              <text
                key={b}
                x={r1(c + Math.sin(a) * r)}
                y={r1(c - Math.cos(a) * r + 4)}
                textAnchor="middle"
                className="fill-muted-foreground text-xs"
              >
                {label}
              </text>
            );
          })}

          {/* curriculum targets, top view: stage-1 sphere (20 m) hands over to the 10 m cylinder */}
          <circle
            ref={sphereRef}
            cx={c}
            cy={c}
            r={20 * s}
            fill="none"
            style={{ stroke: "var(--gap-target)" }}
            strokeWidth={1}
            strokeOpacity={0.4}
          />
          <circle
            ref={cylRef}
            cx={c}
            cy={c}
            r={10 * s}
            style={{
              fill: "color-mix(in oklab, var(--gap-target) 14%, transparent)",
              stroke: "var(--gap-target)",
            }}
            strokeWidth={1.5}
          />

          {/* paths: the whole path faint, the flown part in ink */}
          {paths.map((p, i) => (
            <polyline
              key={`f${p.bearing}`}
              points={full[i]}
              fill="none"
              style={{ stroke: "var(--muted-foreground)" }}
              strokeOpacity={sel == null || sel === i ? 0.22 : 0.08}
              strokeWidth={1.25}
              strokeLinejoin="round"
            />
          ))}
          {paths.map((p, i) => (
            <polyline
              key={`d${p.bearing}`}
              ref={(el) => {
                flownRef.current[i] = el;
              }}
              points={full[i]}
              fill="none"
              style={{
                stroke: "var(--foreground)",
                transition: "stroke-opacity var(--motion-base) var(--motion-ease)",
              }}
              strokeOpacity={sel == null ? 0.8 : sel === i ? 1 : 0.12}
              strokeWidth={sel === i ? 2.25 : 1.25}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}

          {/* UAVs */}
          {paths.map((p, i) => (
            <circle
              key={`u${p.bearing}`}
              ref={(el) => {
                dotsRef.current[i] = el;
              }}
              cx={r1(px[i][px[i].length - 1][0])}
              cy={r1(px[i][px[i].length - 1][1])}
              r={sel === i ? 4.5 : 3.25}
              opacity={sel == null || sel === i ? 1 : 0.2}
              style={{ fill: "var(--gap-target)", stroke: "var(--background)" }}
              strokeWidth={1.25}
            />
          ))}

          {/* start points: buttons that isolate their flight */}
          {paths.map((p, i) => {
            const a = (p.bearing * Math.PI) / 180;
            const sx = r1(c + Math.sin(a) * ringR);
            const sy = r1(c - Math.cos(a) * ringR);
            const on = sel === i;
            const toggle = () => setSel(on ? null : i);
            return (
              <g
                key={`s${p.bearing}`}
                role="button"
                tabIndex={0}
                aria-pressed={on}
                aria-label={`Start at ${where(p.bearing)}, in the target after ${sec(p.tEntry, 1)}`}
                className="group/start cursor-pointer outline-none"
                onClick={toggle}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    toggle();
                  }
                }}
              >
                {/* Hit area: 44 px across, though the drawn mark is small. */}
                <circle cx={sx} cy={sy} r={22} fill="transparent" />
                {/* Keyboard focus: a 2 px accent ring outside the selection ring. */}
                <circle
                  cx={sx}
                  cy={sy}
                  r={16}
                  fill="none"
                  strokeWidth={2}
                  className="stroke-transparent group-focus-visible/start:stroke-primary-accent"
                />
                {on && (
                  <circle
                    cx={sx}
                    cy={sy}
                    r={8}
                    fill="none"
                    style={{ stroke: "var(--foreground)" }}
                    strokeWidth={1.25}
                  />
                )}
                <line
                  x1={sx}
                  x2={sx}
                  y1={sy}
                  y2={sy - 9.5}
                  style={{ stroke: "var(--foreground)" }}
                  strokeWidth={1.5}
                />
                <circle
                  cx={sx}
                  cy={sy}
                  r={3.5}
                  style={{ fill: "var(--foreground)" }}
                />
              </g>
            );
          })}

          {/* entry time of the isolated flight, beside the target */}
          {chosen && (
            <text
              x={c + 10 * s + 8}
              y={c - 10 * s - 6}
              className="fill-foreground text-sm tabular-nums"
              style={HALO}
              aria-hidden="true"
            >
              {sec(chosen.tEntry, 1)}
            </text>
          )}

          {/* concentric 100 m / 200 m rings replace the bottom-left scale bar */}
        </svg>
      </div>

      <Scrubber
        clock={clock}
        what="the flights"
        label="Time since the attack started"
        preroll={INTRO}
        toData={flightT}
        fromData={(seconds) => INTRO + seconds / SPEED}
        onSeek={seekFlight}
        className="mt-2"
      >
        <span className="text-muted-foreground text-xs whitespace-nowrap tabular-nums">{SPEED}×</span>
      </Scrubber>
      {chosen && (
        <div className="text-muted-foreground mt-1.5 flex items-center justify-between gap-3 text-xs leading-4">
          <span aria-live="polite">{status}</span>
        </div>
      )}

      <figcaption className="mt-2 min-w-0">
        <ul className="gap-notes">
          <li>Training used random starts on a 220 m circle at 60 m altitude.</li>
          <li>Testing used 12 fixed starts. Each line shows the median-time success for that direction.</li>
        </ul>
      </figcaption>
    </figure>
  );
}
