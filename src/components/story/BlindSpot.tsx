// Section 01 (Vulnerability): one stepped, animated diagram of the autopilot with a live drone.
// Replaces explain/ControlPipeline.astro and motivation/SignalRates.tsx on the v6 page.
//
//   1 How it flies: every gyro sample goes to the rate controller and motors (fast path); GPS fixes
//     feed sensor fusion (EKF), which publishes a gyro-bias estimate about once a second.
//   2 An attacker's bias joins the gyro reading. Its delivery is drawn as the dashed grey link:
//     assumed, as everywhere on the page.
//   3 The controller cancels the false rotation at once, so the drone really rolls and drifts; the
//     teal estimate stays near zero and first moves after 2.464 s (Table 1 mean).
//
// Motion: one clock (useFigureClock) autoplays through the steps when the figure is visible and
// pauses off screen; reduced motion rests on the final frame. Frames are painted imperatively (no
// React render per frame). Two drawings (wide from a 60rem figure, narrow below) share the clock.
//
// Scroll mode: on wide, tall screens native scrolling drives three equal stretches of the pinned
// diagram instead of autoplay. Manual controls take precedence until the next region boundary.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import Scrubber from "./Scrubber";
import { FOCUS } from "../../lib/gap/ui";
import { NBSP } from "../../lib/gap/format";
import { inspect, useFigureClock, userSeek, userToggle } from "./useFigureClock";
import Drawing from "./blindspot/Drawing";
import { NARROW, WIDE } from "./blindspot/geometry";
import { DETECT_S, driftM, rollDeg } from "./blindspot/data";
import { END, JOIN, ONSET, STEP_REST, STEP_START, paint, simT, stepAt, type Els } from "./blindspot/timeline";
import "../explain/diagram.css";
import "./blindspot/blindspot.css";


function scrollPosition(track: HTMLElement, figure: HTMLElement) {
  const rect = track.getBoundingClientRect();
  const distance = rect.height - figure.getBoundingClientRect().height;
  const offset = parseFloat(track.style.getPropertyValue("--bs-pin-top")) - rect.top;
  if (offset < 0) return { region: -1, time: 0 };
  if (offset >= distance) return { region: offset > distance ? 3 : 2, time: END };
  const progress = offset / (distance / 3);
  const region = Math.min(2, Math.floor(progress));
  const start = STEP_START[region];
  const end = STEP_START[region + 1] ?? END;
  return { region, time: start + (progress - region) * (end - start) };
}

const STEPS = [
  {
    title: "How it flies",
    short: "Flight",
    narrow: "How it flies with no attack",
  },
  {
    title: "What if an attacker adds gyro bias?",
    short: "Bias",
    narrow: "What if an attacker adds gyro bias?",
  },
  {
    title: "The drone drifts while the estimate lags",
    short: "Delay",
    narrow: "The drone drifts while the estimate lags",
  },
];

const LABEL =
  "Autopilot diagram with a drone seen from behind. The IMU’s gyroscope, typically sampled at 200 Hz, feeds the " +
  "rate controller and the motors on every sample, after the published bias estimate is subtracted. GPS fixes, " +
  "typically at 5 to 10 Hz, feed sensor fusion (EKF), which publishes its gyro-bias estimate about once a second. An attacker’s " +
  "constant bias of 0.06 rad/s joins the gyro reading; its delivery is assumed. The controller counters the " +
  "apparent rotation, so the drone physically rolls and drifts " +
  "sideways, while the EKF's bias estimate stays near zero and first moves only seconds later.";

export interface BlindSpotProps {
  /** Lab and debugging: start paused at this time (seconds, 0 to 17.6) instead of autoplaying. */
  startAt?: number;
  /** Lab only: read the start time from the page's ?t= query parameter. */
  debugQuery?: boolean;
}

export default function BlindSpot(props: BlindSpotProps) {
  const [startAt] = useState<number | undefined>(() => {
    if (props.startAt !== undefined) return props.startAt;
    if (!props.debugQuery || typeof location === "undefined") return undefined;
    const q = new URLSearchParams(location.search).get("t");
    return q === null || !Number.isFinite(Number(q)) ? undefined : Number(q);
  });
  const trackRef = useRef<HTMLDivElement>(null);
  const figRef = useRef<HTMLElement | null>(null);
  const manual = useRef({ on: false, region: -1 });
  const clock = useFigureClock(figRef, END, { noAutoplay: startAt !== undefined });
  const [step, setStep] = useState(2);

  const els = useRef<{ w: Els; n: Els }>({ w: {}, n: {} });
  const regW = useCallback((k: string) => (el: SVGElement | null) => void (els.current.w[k] = el), []);
  const regN = useCallback((k: string) => (el: SVGElement | null) => void (els.current.n[k] = el), []);
  const progRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const readRef = useRef<HTMLSpanElement | null>(null);
  const rollLiveRef = useRef<HTMLSpanElement | null>(null);
  const driftLiveRef = useRef<HTMLSpanElement | null>(null);
  const fastDotRef = useRef<HTMLSpanElement | null>(null);
  const slowDotRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (startAt !== undefined) clock.seek(startAt);
    const draw = (t: number) => {
      paint(WIDE, els.current.w, t);
      paint(NARROW, els.current.n, t);
      const s = stepAt(t);
      setStep((p) => (p === s ? p : s));
      for (let i = 0; i < 3; i++) {
        const a = STEP_START[i];
        const b = i < 2 ? STEP_START[i + 1] : END;
        const f = Math.min(Math.max((t - a) / (b - a), 0), 1);
        const el = progRefs.current[i];
        if (el) el.style.transform = `scaleX(${f.toFixed(3)})`;
      }
      if (readRef.current) {
        readRef.current.textContent =
          t < STEP_START[1] ? "No bias" : t < ONSET ? "Bias arriving" : `Bias on for ${(t - ONSET).toFixed(1)}${NBSP}s`;
      }
      const st = simT(t);
      const roll = rollDeg(st);
      const drift = driftM(st);
      if (rollLiveRef.current) {
        rollLiveRef.current.textContent = `${roll < -0.05 ? "−" : ""}${Math.abs(roll).toFixed(1)}°`;
      }
      if (driftLiveRef.current) {
        driftLiveRef.current.textContent = `${Math.abs(drift).toFixed(1)}${NBSP}m`;
      }
      if (fastDotRef.current) {
        fastDotRef.current.style.backgroundColor = t >= JOIN ? "var(--gap-computed)" : "var(--muted-foreground)";
      }
      if (slowDotRef.current) {
        slowDotRef.current.style.backgroundColor = st >= DETECT_S ? "var(--gap-estimate)" : "var(--muted-foreground)";
      }
    };
    draw(clock.t);
    const off = clock.subscribe(draw);
    return off;
  }, [clock, startAt]);

  useEffect(() => {
    const track = trackRef.current;
    if (track) track.setAttribute("data-static", "1");
  }, []);

  const takeover = () => {
    const track = trackRef.current;
    const figure = figRef.current;
    if (!track || !figure || !track.style.getPropertyValue("--bs-pin-top")) return;
    manual.current = { on: true, region: scrollPosition(track, figure).region };
  };

  const select = (i: number) => {
    takeover();
    const k = Math.min(Math.max(i, 0), 2);
    if (clock.playing) clock.seek(STEP_START[k]);
    else clock.seek(STEP_REST[k]);
  };
  const stepBtns = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const k = (i + d + 3) % 3;
    inspect(clock);
    select(k);
    stepBtns.current[k]?.focus();
  };

  const diagram = (
    <figure ref={figRef} className="bs-pin gap-stage not-prose my-8 @container" aria-labelledby="bs-title">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <p id="bs-title" className="m-0 text-xl leading-7 font-semibold text-foreground text-balance">
          Motor commands change on the next gyro sample. Detecting the bias took{" "}
          <span className="text-gap-estimate">2.464{NBSP}s</span> on average.
        </p>
        <div className="flex flex-wrap items-center gap-2" aria-hidden="true">
          <span className="gap-pill">
            <span ref={fastDotRef} className="size-2 rounded-full transition-colors" style={{ backgroundColor: "var(--muted-foreground)" }} />
            Gyro 200{NBSP}Hz
          </span>
          <span className="gap-pill">
            <span ref={slowDotRef} className="size-2 rounded-full transition-colors" style={{ backgroundColor: "var(--muted-foreground)" }} />
            Bias update ~1{NBSP}Hz
          </span>
          <span className="gap-pill">
            Roll <strong ref={rollLiveRef} className="font-semibold text-foreground">0.0°</strong>
          </span>
          <span className="gap-pill">
            Drift <strong ref={driftLiveRef} className="font-semibold text-foreground">0.0{NBSP}m</strong>
          </span>
        </div>
      </div>

      {/* steps */}
      <div role="group" aria-label="Steps" className="grid grid-cols-3 gap-2 @min-[60rem]:gap-3">
        {STEPS.map((s, i) => (
          <button
            key={i}
            ref={(el) => void (stepBtns.current[i] = el)}
            type="button"
            aria-current={step === i ? "step" : undefined}
            onClick={() => {
              inspect(clock);
              select(i);
            }}
            onKeyDown={(e) => onKey(e, i)}
            className={
              "relative flex min-h-14 @min-[22rem]:min-h-11 cursor-pointer items-center overflow-hidden rounded-lg border px-2 py-2 text-left text-sm leading-snug transition-colors " +
              (step === i
                ? "border-foreground bg-muted/70 font-semibold text-foreground"
                : "border-border bg-background/60 text-muted-foreground hover:bg-muted/40 hover:text-foreground") +
              " " +
              FOCUS
            }
          >
            <span aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 bg-gap-rule">
              <span
                ref={(el) => void (progRefs.current[i] = el)}
                className="bs-prog absolute inset-0 bg-foreground"
                style={{ transform: "scaleX(1)" }}
              />
            </span>
            {/* narrow: the short label stays on one line (bold "3 Late correction" is 115 px; the 6 px
                gap gives 115.3 px columns), so every step is 44 px tall in any state and nothing shifts.
                Below a 22rem container (320 px screens) "3 Late correction" wraps in every state, so the
                steps reserve two lines (56 px) instead of overflowing the screen. */}
            <span className="tabular-nums whitespace-normal @min-[22rem]:whitespace-nowrap @min-[60rem]:whitespace-nowrap @min-[60rem]:text-xs">
              {/* The name is "Step n of 3: <the label on screen>", so it always contains the visible text. */}
              <span className="sr-only">{`Step ${i + 1} of 3: `}</span>
              <span aria-hidden="true">{i + 1}</span>
              <span className="@min-[60rem]:hidden">{` ${s.short}`}</span>
              <span className="hidden @min-[60rem]:inline">{` ${s.title}`}</span>
            </span>
          </button>
        ))}
      </div>
      {/* narrow: the full step title under the short labels (same reserved height for every step) */}
      <p className="mt-2 min-h-[2.75rem] text-base leading-snug font-semibold text-foreground @min-[60rem]:hidden" aria-hidden="true">
        {STEPS[step].narrow}
      </p>
      <p className="sr-only" aria-live="polite">{`Step ${step + 1} of 3: ${STEPS[step].title}`}</p>

      {/* drawings */}
      <div className="mt-3">
        <div className="hidden @min-[60rem]:block">
          <Drawing g={WIDE} reg={regW} label={LABEL} />
        </div>
        <div className="mx-auto max-w-[28rem] @min-[60rem]:hidden">
          <Drawing g={NARROW} reg={regN} label={LABEL} />
        </div>
      </div>

      {/* transport */}
      <Scrubber
        clock={clock}
        className="!mt-1"
        what="the explanation"
        label="Time in the explanation"
        onDragStart={takeover}
        onSeek={(time) => { takeover(); userSeek(clock, time); }}
        onToggle={() => { takeover(); userToggle(clock); }}
        ticks={STEP_START.map((time) => ({ t: time, strong: true }))}
        steps={{
          label: "step",
          prev: () => select(step - 1),
          next: () => select(step + 1),
          canPrev: step > 0,
          canNext: step < 2,
        }}
      >
        <span ref={readRef} aria-hidden="true" className="min-w-[9.5rem] text-sm text-muted-foreground tabular-nums">
          Bias on for 9.0{NBSP}s
        </span>
      </Scrubber>
      <section className="mt-4 border-t border-gap-rule pt-3">
        <h4 className="m-0 text-lg font-semibold">Why does gyro bias take longer to detect?</h4>
        <ul className="gap-notes">
          <li>
            <strong className="text-foreground">Timing.</strong> The extended Kalman filter (EKF) tracks motion 100–200 times a second
            but publishes a bias estimate only about once a second.
          </li>
          <li>
            <strong className="text-foreground">GPS.</strong> GPS measures velocity and cannot directly check roll rate. A tilt error makes
            the predicted velocity drift away from the GPS measurement. The EKF uses that mismatch to infer gyro bias.
          </li>
        </ul>
      </section>
    </figure>
  );

  return (
    <div ref={trackRef} className="bs-track" data-static="1">
      {diagram}
    </div>
  );
}
