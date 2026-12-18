// Play / pause / restart with the console's lead-in: playback never restarts at the start of the
// 10 s pre-attack hover, but shortly before the attack.
import type { SharedClock } from "../../../lib/flight/clock";
import { reachTime, type Episode } from "../../../lib/flight/episode";
import { leadInTime } from "./info";

/** Clocks the reader has started at least once (Play or Restart). */
const started = new WeakSet<SharedClock>();

/** Record that playback has run (autoplay counts), so a later Play never jumps to the lead-in. */
export function markStarted(clock: SharedClock): void {
  started.add(clock);
}

export function togglePlay(clock: SharedClock, ep: Episode): void {
  if (clock.playing) {
    started.add(clock);
    clock.pause();
    return;
  }
  // A console resting on its outcome frame (no autoplay, or reduced motion) plays the run from the
  // lead-in on the first Play, not the second or two of tail after entry.
  const rest = reachTime(ep) ?? clock.t1;
  const atRest = !started.has(clock) && Math.abs(clock.t - rest) < 1e-6;
  if (atRest || clock.t >= clock.t1 - 1e-6) clock.seek(leadInTime(ep));
  started.add(clock);
  clock.play();
}

export function restart(clock: SharedClock, ep: Episode): void {
  started.add(clock);
  clock.seek(leadInTime(ep));
  clock.play();
}
