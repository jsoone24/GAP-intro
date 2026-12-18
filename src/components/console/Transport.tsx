// Transport bar: Play / Pause, Restart, a scrubber over the whole episode (ticks at t = 0, at each
// policy decision and at target entry), playback speed, Deploy / Training, and the episode picker.
// Rendered before the episode has loaded too (server HTML): Play and Restart are then inert
// (aria-disabled, still focusable) and the scrubber is disabled, so the layout and the first tab
// stop exist before hydration and focus stays on the same button when the data arrives.
import { useEffect, useId, useMemo, useRef } from "react";
import { useClockState } from "../../lib/flight/clock";
import { reachTime, type Episode } from "../../lib/flight/episode";
import {
  BTN,
  SEG_BTN,
  SEG_GROUP,
  SEG_LABEL,
} from "../../lib/gap/ui";
import Scrubber from "../story/Scrubber";
import { decisionTimes, trainedHere } from "./parts/info";
import { buildStepRecords, type StepRecord } from "../learning/data";
import { signed } from "../explain/parts";
import { restart, togglePlay } from "./parts/playback";
import type { TransportProps } from "./types";

const SPEEDS = [0.5, 1, 2, 4];

/** Notes under the controls; the training note carries a live reward readout below it. */
const DEPLOY_NOTE = "Deploy: the policy runs on 23 values an outside observer could build.";
const TRAIN_NOTE =
  "Same flight, drawn as in training, where a critic also reads the full 78-value state and the reward; only the actor is deployed.";
/** This flight was not a training episode: its reward is what the paper's Eq. 1 gives for the logged states. */
const REWARD_HEAD = "Reward this decision would earn (the paper’s reward formula, recomputed from the log): ";
const INERT = " aria-disabled:cursor-default aria-disabled:opacity-60";

export default function Transport({
  ep,
  epId,
  failed = false,
  clock,
  mode,
  onMode,
  episodes,
  onEpisode,
  showMode = true,
  showEpisodes = true,
  showSpeed = true,
}: TransportProps) {
  const ready = !!ep && !failed;
  const ticks = useMemo(() => {
    if (!ready) return [];
    const entry = reachTime(ep);
    const times = new Set(decisionTimes(ep));
    times.add(0);
    if (entry !== null) times.add(entry);
    return Array.from(times, (time) => ({ t: time, strong: time === 0 || time === entry }));
  }, [ep, ready]);

  const play = () => {
    if (ep && !failed) togglePlay(clock, ep);
  };

  // Training ran only in PX4 + jMAVSim; other platforms replay the deployed actor alone (RQ3: no
  // retraining), so they offer no training view.
  const trainable = showMode && trainedHere(ep ?? epId);

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-3 py-2">
      {/* On phones keep the four speeds together below the full-width scrubber. */}
      <Scrubber
        className="mt-0! w-full sm:min-w-[min(100%,32rem)] sm:flex-1"
        stackOnMobile
        clock={clock}
        what="the episode"
        label="Time since attack start"
        disabled={!ready}
        playKeyShortcuts="Space"
        ticks={ticks}
        onToggle={play}
        onSeek={(time) => {
          clock.pause();
          clock.seek(time);
        }}
        afterPlay={
          <>
            <button
              type="button"
              className={BTN + INERT}
              onClick={() => ep && !failed && restart(clock, ep)}
              aria-disabled={ready ? undefined : true}
            >
              Restart
            </button>
            {showSpeed && (
              <div className="order-2 flex w-full items-center justify-between gap-1 pt-1 sm:hidden">
                <span className="text-sm text-muted-foreground">Speed</span>
                <SpeedPicker clock={clock} />
              </div>
            )}
          </>
        }
      />
      {(showSpeed || trainable || (showEpisodes && episodes.length > 1)) && (
        <div
          className={
            "flex-wrap items-center gap-x-4 gap-y-3 " +
            // Holding only the speed (shown below the scrubber on phones): no empty row on phones.
            (trainable || (showEpisodes && episodes.length > 1) ? "flex" : "hidden sm:flex")
          }
        >
          {showSpeed && (
            <div className="hidden sm:block">
              <SpeedPicker clock={clock} />
            </div>
          )}
          {trainable && <ModeSwitch mode={mode} onMode={onMode} />}
          {showEpisodes && <EpisodePicker episodes={episodes} onEpisode={onEpisode} />}
        </div>
      )}
      {trainable && (
        // The note takes its own height (no reserved blank under the shorter Deploy note). The
        // transport sits below the loop diagram it describes, so the longer Training note only moves
        // what comes after it.
        <div className="w-full text-sm leading-5">
          <ModeNote ep={ep} clock={clock} mode={mode} />
        </div>
      )}
    </div>
  );
}

/** Playback speed in multiples of recorded time. */
export function SpeedPicker({ clock }: { clock: TransportProps["clock"] }) {
  const state = useClockState(clock);
  return (
    <div className={SEG_GROUP} role="group" aria-label="Playback speed">
      {SPEEDS.map((s) => (
        <button
          key={s}
          type="button"
          className={SEG_BTN + " max-sm:px-1!"}
          aria-pressed={state.speed === s}
          onClick={() => clock.setSpeed(s)}
        >
          {s}×
        </button>
      ))}
    </div>
  );
}

/** Deploy / Training: the loop diagram as deployed, or as in training with a critic. */
export function ModeSwitch({
  mode,
  onMode,
}: {
  mode: TransportProps["mode"];
  onMode: TransportProps["onMode"];
}) {
  return (
    <div
      className={SEG_GROUP}
      role="group"
      aria-label="Policy view: as deployed, or as in training with a critic"
    >
      {(["deploy", "training"] as const).map((m) => (
        <button
          key={m}
          type="button"
          className={SEG_BTN}
          aria-pressed={mode === m}
          onClick={() => onMode(m)}
        >
          {m === "deploy" ? "Deploy" : "Training"}
        </button>
      ))}
    </div>
  );
}

/** The note under the Deploy / Training switch; in training also the live reward line. */
export function ModeNote({
  ep,
  clock,
  mode,
}: {
  ep: Episode | null;
  clock: TransportProps["clock"];
  mode: TransportProps["mode"];
}) {
  return (
    <>
      <p className="text-muted-foreground" role="status">
        {mode === "training" ? TRAIN_NOTE : DEPLOY_NOTE}
      </p>
      {mode === "training" && ep && <RewardLine ep={ep} clock={clock} />}
    </>
  );
}

/** Episode choice: joined buttons for up to four episodes, a menu for more. */
export function EpisodePicker({
  episodes,
  onEpisode,
  label = true,
}: {
  episodes: TransportProps["episodes"];
  onEpisode: TransportProps["onEpisode"];
  /** Print "Episode" before the control (it is always named for screen readers). */
  label?: boolean;
}) {
  const selectId = useId();
  if (episodes.length < 2) return null;
  if (episodes.length > 4)
    return (
      <div className="flex items-center gap-2">
        <label htmlFor={selectId} className={label ? SEG_LABEL : "sr-only"}>
          Episode
        </label>
        <select
          id={selectId}
          className={BTN + " min-w-44 pr-8"}
          value={episodes.find((e) => e.selected)?.id}
          onChange={(e) => onEpisode(e.currentTarget.value)}
        >
          {episodes.map((e) => (
            <option key={e.id} value={e.id}>
              {e.label}
            </option>
          ))}
        </select>
      </div>
    );
  return (
    <div className="flex items-center gap-2">
      {label && (
        <span className={SEG_LABEL} aria-hidden="true">
          Episode
        </span>
      )}
      <div className={SEG_GROUP} role="group" aria-label="Episode">
        {episodes.map((e) => (
          <button
            key={e.id}
            type="button"
            className={SEG_BTN}
            aria-pressed={e.selected}
            onClick={() => onEpisode(e.id)}
          >
            {e.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

/** The record of the decision in force at t, or null before the first / after the last one. */
function recordAt(recs: StepRecord[], t: number): StepRecord | null {
  let cur: StepRecord | null = null;
  for (const r of recs) if (r.t <= t + 1e-6) cur = r;
  return cur && t < cur.tNext + 1e-6 ? cur : null;
}

/**
 * Training view: the reward the current decision would earn, the paper's Eq. 1 recomputed from this
 * log (distance progress, closing speed, time, and +20 on entry). Painted from the clock; not a
 * live region, so screen readers are not told every second.
 */
function RewardLine({ ep, clock }: { ep: Episode; clock: TransportProps["clock"] }) {
  const recs = useMemo(() => buildStepRecords(ep), [ep]);
  const out = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let last = "";
    const paint = (t: number) => {
      const r = recordAt(recs, t);
      const w = r?.reward;
      // The total is the sum of the printed (rounded) terms, so the line adds up as shown.
      const r2 = (v: number) => Number(v.toFixed(2));
      const text = w
        ? `distance ${signed(w.distTerm, 2)} · velocity ${signed(w.velTerm, 2)} · time ${signed(w.time, 2)}${w.terminal ? ` · entry ${signed(w.terminal, 0)}` : ""} = ${signed(r2(w.distTerm) + r2(w.velTerm) + r2(w.time) + Math.round(w.terminal ?? 0), 2)}`
        : t < 0
          ? "none before the attack starts"
          : "none after the last decision";
      if (text !== last && out.current) {
        last = text;
        out.current.textContent = text;
      }
    };
    paint(clock.t);
    return clock.subscribe(paint);
  }, [recs, clock]);
  return (
    <p className="text-foreground mt-1 tabular-nums">
      <span className="text-muted-foreground">{REWARD_HEAD}</span>
      <span ref={out} />
    </p>
  );
}
