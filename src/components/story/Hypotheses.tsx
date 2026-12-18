// 02 Evidence: the three hypothesised architectural vulnerabilities (paper §3.1) as a tab list with
// results shown below the selected hypothesis; the figure beside it switches with the selection.
//   V1 fast path              -> Fig. 3: bias step, roll rate seen vs true, roll; the UAV rolls in sync
//   V2 slow path              -> Fig. 4a + Table 1: first detectable change, then the EKF estimate
//   V3 indirect observability -> Fig. 4b + Table 1: distance from the hover point
// Table 1 and how the two biases were sized sit in a collapsed detail.
//
// One figure clock (useFigureClock: autoplay when visible, pause off screen, one figure at a time,
// reduced-motion rest frame) with a saved position per tab. Drawings are SVG painted from
// clock.subscribe; the server render shows each panel's rest frame in a box of its final size.
// Place in MDX:  <div class="gap-wide"><Hypotheses client:visible /></div>
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { prefersReducedMotion } from "../../lib/gap/clock";
import { NBSP } from "../../lib/gap/format";
import { FOCUS } from "../../lib/gap/ui";
import { PHONE_W, useMeasuredWidth } from "../motivation/lib";
import { Table1 } from "../motivation/Preliminary";
import { useFigureClock, userInteracted, userSeek } from "./useFigureClock";
import FigureIcon from "./FigureIcon";
import { CLOCK_S, SNAPS, v1Clock, v1Time } from "./evidence/data";
import { DistancePanel } from "./evidence/DistancePanel";
import { EstimatePanel } from "./evidence/EstimatePanel";
import { RollKey, RollPanel, type PanelProps } from "./evidence/RollPanel";
import { Sizing } from "./evidence/Sizing";
import { FIG_TITLE, labQuery } from "./evidence/shared";
import Scrubber from "./Scrubber";

interface Item {
  id: string;
  n: string;
  name: string;
  claim: string;
  finding: string;
  title: ReactNode;
  caption: string;
  source: string;
  aria: string;
  Panel: (p: PanelProps) => ReactNode;
  key?: ReactNode;
}

const ITEMS: Item[] = [
  {
    id: "v1",
    n: "V1",
    name: "Fast path",
    claim:
      "Motors respond before the EKF can correct the reading.",
    finding: "The UAV starts to roll immediately.",
    title: (
      <>
        The reported rate spikes within 20 ms. Mean roll reaches −38.0° at 9{NBSP}s
      </>
    ),
    caption:
      "The rate the controller sees stays about 0.06 rad/s above the true rate, so it keeps rolling the UAV to cancel a rotation that is not there.",
    source:
      "50 simulated hovers, aligned at onset and interpolated every 10 ms.",
    aria:
      "A 0.06 radians per second gyro bias is applied at time zero. The roll rate the controller sees stays about 0.06 above the true roll rate, " +
      "so the UAV really rotates. Its roll angle reaches minus 38.0 degrees at 9 seconds; a drawing of the UAV seen from behind tilts with it.",
    Panel: RollPanel,
    key: <RollKey />,
  },
  {
    id: "v2",
    n: "V2",
    name: "Slow path",
    claim: "The controller reuses the last bias estimate between updates.",
    finding: `First detected after 2.464${NBSP}s vs 0.138${NBSP}s for the accelerometer (17.9×).`,
    title: (
      <>
        Gyro bias takes 17.9× longer to detect and longer to correct
      </>
    ),
    caption:
      "Detection is the first time the EKF's bias estimate moves past its publication threshold.",
    source:
      "Means of 50 simulated hovers per sensor, simulator GPS at 20 Hz.",
    aria:
      "Upper part: the first change in the EKF's bias estimate comes after 0.138 seconds for the accelerometer bias and after 2.464 seconds for the gyro bias, 17.9 times longer. " +
      "Lower part: the EKF's estimate as a percentage of the applied bias over 89 seconds. The accelerometer estimate passes 50% after about 10 seconds; the gyro estimate stays below 20% for about 34 seconds and rises slowly.",
    Panel: EstimatePanel,
  },
  {
    id: "v3",
    n: "V3",
    name: "Indirect observability",
    claim:
      "GPS cannot directly verify a gyro reading.",
    finding: `Peak drift 404.5${NBSP}m vs 2.2${NBSP}m for the accelerometer (184×).`,
    title: (
      <>
        Slower gyro correction lets the UAV drift 404.5 m, versus 2.2 m with accelerometer bias
      </>
    ),
    caption:
      "The drift grows for 49.0 s before the EKF has learned enough of the gyro bias to start countering it.",
    source: "Means of 50 simulated hovers per sensor.",
    aria:
      "Distance from the hover point over 89 seconds. Both biases move the UAV about 2 metres in the first 3 seconds. The accelerometer bias peaks at 2.2 metres at 3.0 seconds; " +
      "the gyro bias keeps the UAV drifting to 404.5 metres at 49.0 seconds, 184 times farther.",
    Panel: DistancePanel,
  },
];

const TAB =
  "group relative flex w-full flex-col justify-start cursor-pointer rounded-xl border border-border bg-background/60 p-4 text-left transition-colors duration-(--motion-base) ease-(--motion-ease) motion-reduce:transition-none " +
  "hover:bg-muted/50 aria-selected:border-foreground aria-selected:bg-muted/70 aria-selected:shadow-[inset_0_-2px_0_var(--foreground)] " +
  FOCUS.replace(
    "focus-visible:outline-offset-2",
    "focus-visible:-outline-offset-2",
  );

const DESKTOP_STAGE_W = 1104;
// V1 shares its space with playback controls. Below 760 px its inset stacks below the plot.
const heightFor = (w: number, isRoll: boolean) =>
  w < 760 ? (isRoll ? 320 : 600) : (isRoll ? 340 : 400);

export default function Hypotheses() {
  const stage = useRef<HTMLDivElement | null>(null);
  const measure = useRef<HTMLDivElement | null>(null);
  const W = useMeasuredWidth(measure);
  const lab = useRef(labQuery());
  const clock = useFigureClock(stage, CLOCK_S, {
    noAutoplay: lab.current.t !== null,
  });
  const [sel, setSel] = useState(0);
  useEffect(()=>{clock.setSpeed(sel===0 ? .5 : 1)},[clock,sel]);
  const pos = useRef<(number | null)[]>([0, null, null]);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  const select = useCallback(
    (i: number, focus = false) => {
      if (focus) tabs.current[i]?.focus();
      if (i === sel) return;
      pos.current[sel] = clock.t;
      const saved = pos.current[i];
      setSel(i);
      if (saved !== null) userSeek(clock, saved);
      else if (prefersReducedMotion()) userSeek(clock, CLOCK_S);
      else {
        // Play on selection only when the stage is on screen; otherwise rest at the end frame.
        const r = stage.current?.getBoundingClientRect();
        const onScreen =
          !!r &&
          r.top < window.innerHeight * 0.6 &&
          r.bottom > window.innerHeight * 0.3;
        if (onScreen) {
          userInteracted(clock);
          clock.pause();
          clock.seek(0);
          clock.play();
        } else userSeek(clock, CLOCK_S);
      }
    },
    [clock, sel],
  );

  // Lab page only: ?v=v2&t=3.1 selects a panel and pauses at clock time t.
  useEffect(() => {
    const { v, t } = lab.current;
    const i = ITEMS.findIndex((it) => it.id === v);
    if (i > 0) {
      pos.current[i] = t ?? CLOCK_S;
      setSel(i);
    }
    if (t !== null) {
      clock.pause();
      clock.seek(t);
    }
  }, [clock]);

  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const k = e.key;
    let i = -1;
    if (k === "ArrowDown" || k === "ArrowRight") i = (sel + 1) % ITEMS.length;
    else if (k === "ArrowUp" || k === "ArrowLeft")
      i = (sel + ITEMS.length - 1) % ITEMS.length;
    else if (k === "Home") i = 0;
    else if (k === "End") i = ITEMS.length - 1;
    if (i < 0) return;
    e.preventDefault();
    select(i, true);
  };

  // V1 steps: the paper's Fig. 3 snapshot times.
  const stepTo = (dir: 1 | -1) => {
    const now = v1Time(clock.t);
    const list =
      dir > 0
        ? SNAPS.filter((s) => s.t > now + 0.05)
        : SNAPS.filter((s) => s.t < now - 0.05).reverse();
    if (!list.length) return;
    userSeek(clock, v1Clock(list[0].t));
  };

  const panel = (it: Item, i: number) => {
    const active = i === sel;
    const draw = (w: number, live: boolean) => (
      <it.Panel
        w={w}
        h={heightFor(w, it.id === "v1")}
        clock={live && i === 0 ? clock : null}
        active={active}
      />
    );
    return (
      <div
        key={it.id}
        id={`hy-panel-${it.id}`}
        role="tabpanel"
        aria-labelledby={`hy-tab-${it.id}`}
        inert={!active}
        className={
          "min-w-0 [grid-area:1/1] " +
          (active
            ? "animate-in fade-in visible duration-(--motion-slow) ease-(--motion-ease) motion-reduce:animate-none"
            : "invisible")
        }
      >
        <p className={FIG_TITLE}>{it.title}</p>
        {it.id === "v1" && (
          <p className="m-0 mb-3 text-base text-muted-foreground">
            In the first 100 ms, the reported rate returns near zero as the drone starts rolling in the opposite direction.
          </p>
        )}
        {it.id !== "v1" && (
          <p className="m-0 mb-3 text-base text-muted-foreground">
            {it.id === "v2" ? "Detection marks the first change in the bias estimate above the reporting threshold. The mean estimate reaches half the applied bias after 56 s for the gyro and 9 s for the accelerometer." : "An error in the estimated tilt distorts the velocity prediction. By the time the EKF can infer the gyro bias from the mismatch with GPS, the drone has already moved."}
          </p>
        )}
        {it.key ?? <div className="h-0" />}
        <div role="img" aria-label={it.aria}>
          {W === null ? (
            <>
              <div className="@min-[37.5rem]/st:hidden">
                {draw(PHONE_W, false)}
              </div>
              <div className="hidden @min-[37.5rem]/st:block">
                {draw(DESKTOP_STAGE_W, false)}
              </div>
            </>
          ) : (
            draw(W, true)
          )}
        </div>
        {i === 0 && (
          <Scrubber
            clock={clock}
            toData={v1Time}
            fromData={v1Clock}
            label="Time since attack start"
            what="the roll" format={t=>t.toFixed(2)} ticks={[0,.02,.04].map(t=>({t:v1Clock(t),strong:true}))}
            steps={{
              label: "snapshot",
              prev: () => stepTo(-1),
              next: () => stepTo(1),
              canPrev: true,
              canNext: true,
              hidden: false,
            }}
          />
        )}
      </div>
    );
  };

  const it = ITEMS[sel];
  return (
    <div className="gap-stage not-prose my-8">
    <figure
      className="not-prose @container/hy m-0"
      aria-label="Preliminary study: three hypothesised vulnerabilities and what the study found"
    >
      <div className="flex flex-col gap-3 md:gap-6">
        <div className="min-w-0">
          <div
            role="tablist"
            aria-orientation="horizontal"
            aria-label="Hypothesised vulnerabilities"
            className="grid grid-cols-3 gap-1 md:gap-3"
          >
            {ITEMS.map((x, i) => (
              <button
                key={x.id}
                ref={(el) => {
                  tabs.current[i] = el;
                }}
                id={`hy-tab-${x.id}`}
                type="button"
                role="tab"
                aria-selected={i === sel}
                aria-controls={`hy-panel-${x.id}`}
                tabIndex={i === sel ? 0 : -1}
                className={TAB+" max-md:items-center max-md:justify-center max-md:p-2 max-md:min-h-11"}
                onClick={() => select(i)}
                onKeyDown={onKey}
              >
                <span className="flex items-center gap-2 text-xl font-semibold leading-tight">
                  <FigureIcon name={i===0?"bolt":i===1?"clock":"observe"} className="shrink-0 text-primary-accent"/>
                  <span><span className="text-primary-accent">{x.n}</span><span className="max-md:sr-only"> · {x.name}</span></span>
                </span>
                <span className="mt-2 block text-base font-medium leading-snug max-md:sr-only">{x.claim}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid md:hidden">
          {ITEMS.map((item, i) => (
            <p key={item.id} className={`m-0 [grid-area:1/1] text-base leading-snug ${i === sel ? "" : "invisible"}`}>
              <strong>{item.name}.</strong> {item.claim}
            </p>
          ))}
        </div>
        <div ref={stage} className="@container/st min-w-0 border-t border-border pt-5">
          <div ref={measure} className="w-full" />
          <div className="grid">{ITEMS.map(panel)}</div>
          <span
            className="sr-only"
            aria-live="polite"
          >{`${it.n} ${it.name} selected.`}</span>
        </div>
      </div>
    </figure>
      <details className="border-gap-rule mt-3 border-t pt-3">
        <summary
          className={
            "text-foreground min-h-11 cursor-pointer py-2 text-sm font-medium " +
            FOCUS
          }
        >
          Measurements and uncertainty
        </summary>
        <div className="@container mt-2 max-w-[44rem] overflow-x-auto">
          <Table1 />
        </div>
        <div className="mt-6">
          <Sizing />
        </div>
      </details>
    </div>
  );
}
