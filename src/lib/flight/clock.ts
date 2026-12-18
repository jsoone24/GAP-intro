// The flight console's clock is the page-wide SharedClock from src/lib/gap/clock.ts (not a fork).
// This module re-exports it and adds two narrow hooks.
//
//   clock.subscribe(fn(t))      per-frame time changes: paint canvases / WebGL / SVG attributes here
//   clock.subscribeState(fn)    play, pause, speed, loop and range changes
//   useClockState(clock)        re-renders on state changes only (play button, speed control)
//   useClockTime(clock)         re-renders on EVERY frame: small text readouts only
import { useCallback, useSyncExternalStore } from "react";
import { SharedClock, useClock, type ClockState } from "../gap/clock";

export { SharedClock, prefersReducedMotion, useClock } from "../gap/clock";
export type { ClockState } from "../gap/clock";

/** Clock state ({t0, t1, playing, speed, loop}); re-renders only when that state changes. */
export function useClockState(clock: SharedClock): ClockState {
  return useClock(clock, { time: false });
}

/** Current time in seconds; re-renders on every frame while playing. Keep the subtree tiny. */
export function useClockTime(clock: SharedClock): number {
  const subscribe = useCallback((cb: () => void) => {
    const a = clock.subscribe(cb);
    const b = clock.subscribeState(cb);
    return () => {
      a();
      b();
    };
  }, [clock]);
  const get = useCallback(() => clock.t, [clock]);
  return useSyncExternalStore(subscribe, get, get);
}
