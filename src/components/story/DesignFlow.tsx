// Fig. 6. Both environments stay visible as the actor transfers. The clock
// drives one explanatory pass per environment and the inspector can freeze it.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { inspect, useFigureClock, userSeek } from "./useFigureClock";
import { flushSync } from "react-dom";
import { useClock } from "../../lib/gap/clock";
import { crossFade, prefersReducedMotion } from "../../lib/gap/motion";
import { SEG_BTN, SEG_GROUP, TAB_BTN, TAB_LIST_FLUSH } from "../../lib/gap/ui";
import FigureIcon from "./FigureIcon";
import Scrubber from "./Scrubber";
import Diagram, { type InspectKey } from "./design/Diagram";
import Inspector from "./design/Inspector";
import { LAYOUTS } from "./design/geometry";
import "./design/design.css";
import { LOGGED_ACTIONS, SWITCH_MS, T_DEPLOY, T_END, T_TRAIN_END, actionIndex, modeAt, type Mode } from "./design/timeline";

export interface DesignFlowProps {
  /** Takeaway title above the figure. */
  title?: ReactNode;
  /** Source of the bias bars shown in the Action tab. */
  source?: ReactNode;
  /** Per-decision actions (b_x, b_y) in rad/s, at least six. Default: the logged west flight's first six. */
  actions?: [number, number][];
  /** Start paused at this clock time, 0-14 s (lab / screenshots only). */
  initialTime?: number;
  /** Lab only: read the start time from the page's ?t= query. */
  debugQuery?: boolean;
}

const TABS: { key: InspectKey; label: string }[] = [
  { key: "observation", label: "Observation" },
  { key: "action", label: "Action" },
  { key: "reward", label: "Reward" },
  { key: "injection", label: "Injection" },
];

const stages = [
  [0, "The actor chooses an action from 23 inputs."],
  [1.08, "The simulator applies the action and the UAV moves."],
  [2.1, "The simulator rewards the actor for moving closer to the target."],
  [3.12, "The critic uses all 78 inputs to estimate how much reward the actor can expect."],
  [5.04, "The learner makes actions that beat the critic’s prediction more likely."],
  [T_TRAIN_END, "Only the trained actor transfers. The critic stays in simulation."],
  [T_DEPLOY, "The actor uses 21 observations and its two previous outputs."],
  [11, "The actor responds to new observations. Its weights stay fixed."],
] as const;
const phaseAt = (t:number) => Math.max(0, stages.findLastIndex(([start]) => t >= start));

export default function DesignFlow({
  title = (
    <>
      Asymmetric actor–critic training
    </>
  ),
  source = "The bars show how the bias changed during one simulated flight.",
  actions = LOGGED_ACTIONS,
  initialTime,
  debugQuery = false,
}: DesignFlowProps) {
  const ref = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const qT =
    debugQuery && typeof window !== "undefined" ? parseFloat(new URLSearchParams(window.location.search).get("t") ?? "") : NaN;
  const startAt = initialTime ?? (Number.isFinite(qT) ? qT : undefined);
  const debug = startAt !== undefined;
  const clock = useFigureClock(ref, T_END, { restTime: debug ? startAt : T_END, noAutoplay: debug });
  const { playing } = useClock(clock, { time: false });
  const ids = useId();
  const labelId = `${ids}-title`;
  const descId = `${ids}-desc`;
  const quiet = useRef(false);
  const tween = useRef(0);

  const [phase,showPhase]=useState(()=>phaseAt(clock.t));
  const [inspecting,setInspecting] = useState(false);
  const choose = (key:InspectKey) => {
    cancelAnimationFrame(tween.current);
    quiet.current=false;
    inspect(clock);
    setMode(modeAt(clock.t));
    setInspecting(true);
    setTab(key);
  };
  const [mode, setMode] = useState<Mode>(() => modeAt(clock.t));
  const [k, setK] = useState(() => actionIndex(clock.t));
  const [tab, setTab] = useState<InspectKey>("observation");
  useEffect(() => {
    if (!debugQuery) return;
    const q = new URLSearchParams(window.location.search).get("tab");
    if (q === "action" || q === "reward" || q === "injection") setTab(q);
  }, [debugQuery]);
  const [announce, setAnnounce] = useState("");

  useEffect(() => {
    const sync = (t: number) => {
      if(clock.playing) setInspecting(false);
      if (!quiet.current) setMode(modeAt(t));
      showPhase(phaseAt(t));
      setK(actionIndex(t));
    };
    clock.setSpeed(.4);
    sync(clock.t);
    return clock.subscribe(sync);
  }, [clock]);
  useEffect(() => () => cancelAnimationFrame(tween.current), []);

  /** Manual Train / Deploy: a short recomposition (about 600 ms), not the whole story. */
  const go = useCallback(
    (to: Mode) => {
      cancelAnimationFrame(tween.current);
      setInspecting(false);
      const wasPlaying = clock.playing;
      inspect(clock);
      quiet.current = true;
      crossFade([panelRef.current], () => {
        if (quiet.current) flushSync(() => setMode(to));
      });
      setAnnounce(to === "deploy" ? "Attack environment: only the trained actor runs." : "Training environment: critic, reward and actor.");
      const from = to === "deploy" ? Math.max(clock.t, T_TRAIN_END) : Math.min(clock.t, T_DEPLOY);
      const target = to === "deploy" ? T_DEPLOY : T_TRAIN_END;
      const finish = () => {
        quiet.current = false;
        clock.seek(to === "deploy" ? T_DEPLOY : 0);
        if (wasPlaying) clock.play();
      };
      if (prefersReducedMotion() || from === target) {
        finish();
        return;
      }
      const t0 = performance.now();
      const step = (now: number) => {
        const u = Math.min(1, (now - t0) / SWITCH_MS);
        clock.seek(from + (target - from) * u);
        if (u < 1) tween.current = requestAnimationFrame(step);
        else finish();
      };
      tween.current = requestAnimationFrame(step);
    },
    [clock],
  );

  const seek = (time = clock.t) => {
    cancelAnimationFrame(tween.current);
    quiet.current = false;
    setInspecting(false);
    userSeek(clock, time);
    setMode(modeAt(clock.t));
  };

  const selectTab = (key: InspectKey) => crossFade([panelRef.current], () => flushSync(() => choose(key)));

  const onTabKey = (e: React.KeyboardEvent, i: number) => {
    const n = TABS.length;
    let j = -1;
    if (e.key === "ArrowRight") j = (i + 1) % n;
    else if (e.key === "ArrowLeft") j = (i - 1 + n) % n;
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = n - 1;
    if (j < 0) return;
    e.preventDefault();
    selectTab(TABS[j].key);
    document.getElementById(`${ids}-tab-${TABS[j].key}`)?.focus();
  };

  const act = actions[Math.min(actions.length - 1, k)] ?? [0, 0];

  return (
    <figure ref={ref} className="gap-stage design-story not-prose my-8" aria-labelledby={labelId}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <p id={labelId} className="m-0 text-lg leading-snug font-semibold text-foreground">
          {title}
          <span className="mt-1 block text-base font-normal text-muted-foreground">
            {mode==="train" ? <>During training, the <strong>critic</strong> can see internal flight data that the <strong className="text-gap-believed">actor</strong> cannot.</> :
            <>Only the trained <strong className="text-gap-believed">actor</strong> runs during deployment.</>}
          </span>
        </p>

        <div className={SEG_GROUP} role="group" aria-label="Environment">
          {(["train", "deploy"] as const).map((m) => (
            <button key={m} type="button" className={SEG_BTN} aria-pressed={mode === m} onClick={() => mode !== m && go(m)}>
              {m === "train" ? "Train" : "Deploy"}
            </button>
          ))}
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>

      <div className="mt-4">
        <div className="hidden lg:block">
          <Diagram layout={LAYOUTS.wide} clock={clock} actions={actions} inspect={tab} phase={inspecting ? -1 : phase} onInspect={choose} quiet={quiet} labelId={labelId} descId={descId} />
        </div>
        <div className="mx-auto max-w-[440px] lg:hidden">
          <Diagram layout={LAYOUTS.narrow} clock={clock} actions={actions} inspect={tab} phase={inspecting ? -1 : phase} onInspect={choose} quiet={quiet} labelId={labelId} descId={descId} />
        </div>
      </div>

      <p id={descId} className="design-caption mt-3 flex min-h-16 items-center gap-3 border-l-4 border-gap-believed bg-muted px-4 py-2 text-base leading-snug">
        {inspecting ? <>
          <strong className="shrink-0 text-gap-believed">{TABS.find(t=>t.key===tab)?.label}</strong>
          {{observation:"The observer supplies the actor’s inputs.",action:"The actor produces the two outputs shown in orange.",reward:"Only the simulator supplies a reward.",injection:"Dashed arrows mark assumed delivery."}[tab]}
        </> : <>
          <strong className="shrink-0 text-gap-believed">{phase+1} / {stages.length}</strong>
          {stages[phase][1]}
        </>}
      </p>
      <Scrubber
        clock={clock}
        label="Time in the training-to-attack animation"
        what="the training-to-attack animation"
        ticks={stages.slice(1).map(([t])=>({t,strong:t===T_TRAIN_END||t===T_DEPLOY}))}
        steps={{
          label:"design step",
          canPrev: phase>0, canNext:phase<stages.length-1,
          prev:()=>seek(stages[phase-1][0]),
          next:()=>seek(stages[phase+1][0])
        }}
        onSeek={seek}
        onDragStart={seek}
      />

      <div className="mt-5 border-t border-border pt-4">
        <div role="tablist" aria-label="Inspect" className={"design-inspect "+TAB_LIST_FLUSH}>
          {TABS.map((t, i) => (
            <button
              key={t.key}
              id={`${ids}-tab-${t.key}`}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              aria-controls={`${ids}-panel-${t.key}`}
              tabIndex={tab === t.key ? 0 : -1}
              className={TAB_BTN}
              onClick={() => selectTab(t.key)}
              onKeyDown={(e) => onTabKey(e, i)}
            >
              <span className="inline-flex items-center gap-2">
                <FigureIcon name={t.key==="observation"?"observe":t.key==="reward"?"reward":t.key==="action"?"actor":"signal"} size={18}/>
                {t.label}
              </span>
            </button>
          ))}
        </div>
        <div ref={panelRef} className="mt-4 min-w-0">
          {TABS.map((t) => (
            <div
              key={t.key}
              id={`${ids}-panel-${t.key}`}
              role="tabpanel"
              aria-labelledby={`${ids}-tab-${t.key}`}
              hidden={tab !== t.key}
            >
              <Inspector tab={t.key} mode={mode} act={act} playing={playing} />
            </div>
          ))}
        </div>
      </div>

      {tab === "action" && source && (
        <figcaption className="mt-4 text-sm text-muted-foreground">{source}</figcaption>
      )}
    </figure>
  );
}
