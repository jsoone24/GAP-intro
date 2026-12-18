// The time window the log panels show for one trial, in log time (s since attack start).
import { reachTime, timeRange, type Episode } from "../../lib/flight/episode";
import type { TrialInfo } from "./types";

export interface PanelWindow {
  /** Left and right edge of the time axis. */
  ta: number;
  tb: number;
  /** Target entry on the 1 Hz GPS track relative to bias onset. */
  entry: number | null;
  /** Log time where the clip ends, when the axis runs past it; else null. */
  clipEnd: number | null;
  /** Range the scrubber covers: the whole axis (past a clip that ends early, the log runs on its own). */
  scrub: [number, number];
  /** True when the log has zero-bias decisions after entry (trials 2 to 7). */
  zeroAfterEntry: boolean;
  /** Where the computed-bias step line ends. */
  biasEnd: number;
}

/** Three seconds of context on both sides of the flight, independent of camera coverage. */
export function panelWindow(trial: TrialInfo, ep: Episode | null): PanelWindow {
  const clip = trial.clip;
  const entry = ep ? reachTime(ep) : null;
  const ta = -3;
  const tb = Math.min(ep ? timeRange(ep)[1] : Infinity, Math.round(((entry ?? trial.plotEntry) + 3) * 100) / 100);
  const clipEnd = clip && clip.log_window[1] < tb ? clip.log_window[1] : null;
  const steps = ep?.bias_steps ?? [];
  const last = steps[steps.length - 1];
  const zeroAfterEntry = !!last && last[1] === 0 && last[2] === 0;
  // The final nonzero command is a sample, not evidence of an indefinite hold.
  const biasEnd = zeroAfterEntry ? tb : (last?.[0] ?? tb);
  return { ta, tb, entry, clipEnd, scrub: [ta, tb], zeroAfterEntry, biasEnd };
}
