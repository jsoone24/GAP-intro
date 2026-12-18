// One shared playback clock for linked figures. A single requestAnimationFrame loop drives all
// subscribers; components paint from subscriptions instead of re-rendering React each frame.
import { useCallback, useSyncExternalStore } from "react";

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export interface ClockState {
  /** Current time in seconds. */
  t: number;
  t0: number;
  t1: number;
  playing: boolean;
  speed: number;
  loop: boolean;
}

export class SharedClock {
  private _t: number;
  private _t0: number;
  private _t1: number;
  private _playing = false;
  private _speed = 1;
  private _loop = false;
  private raf = 0;
  private last = 0;
  private timeSubs = new Set<(t: number) => void>();
  private stateSubs = new Set<() => void>();
  private snap: ClockState;

  constructor(t0 = 0, t1 = 1, opts: { speed?: number; loop?: boolean } = {}) {
    this._t0 = t0;
    this._t1 = Math.max(t0, t1);
    this._t = t0;
    this._speed = opts.speed ?? 1;
    this._loop = opts.loop ?? false;
    this.snap = this.makeSnap();
  }

  get t() { return this._t; }
  get t0() { return this._t0; }
  get t1() { return this._t1; }
  get playing() { return this._playing; }
  get speed() { return this._speed; }
  get loop() { return this._loop; }

  /** Change the time range (e.g. when a new episode loads); clamps t into it. */
  setRange(t0: number, t1: number): void {
    this._t0 = t0;
    this._t1 = Math.max(t0, t1);
    this._t = Math.min(Math.max(this._t, t0), this._t1);
    this.emit(true);
  }

  /** Start playback (user action). At the end, restarts from t0. Not gated by reduced motion. */
  play(): void {
    if (this._playing) return;
    if (this._t >= this._t1) this._t = this._t0;
    this._playing = true;
    this.last = 0;
    this.raf = requestAnimationFrame(this.tick);
    this.emit(true);
  }

  /** Start playback only if the user has not asked for reduced motion. Use for autoplay-on-visible. */
  autoplay(): void {
    if (!prefersReducedMotion()) this.play();
  }

  pause(): void {
    if (!this._playing) return;
    this._playing = false;
    cancelAnimationFrame(this.raf);
    this.emit(true);
  }

  toggle(): void {
    if (this._playing) this.pause();
    else this.play();
  }

  /** Jump to time `t` (clamped). Does not change play state. */
  seek(t: number): void {
    const c = Math.min(Math.max(t, this._t0), this._t1);
    if (c === this._t) return;
    this._t = c;
    this.emit(false);
  }

  /** Pause and jump to the start (t0). */
  reset(): void {
    this.pause();
    this.seek(this._t0);
  }

  setSpeed(speed: number): void {
    if (speed === this._speed || !(speed > 0)) return;
    this._speed = speed;
    this.emit(true);
  }

  setLoop(loop: boolean): void {
    if (loop === this._loop) return;
    this._loop = loop;
    this.emit(true);
  }

  /** Called on every time change with the new t. Returns an unsubscribe function. */
  subscribe(fn: (t: number) => void): () => void {
    this.timeSubs.add(fn);
    return () => { this.timeSubs.delete(fn); };
  }

  /** Called on play/pause/speed/loop/range changes (not on every frame). */
  subscribeState(fn: () => void): () => void {
    this.stateSubs.add(fn);
    return () => { this.stateSubs.delete(fn); };
  }

  /** Immutable snapshot for useSyncExternalStore; replaced on each change. */
  getSnapshot = (): ClockState => this.snap;

  private makeSnap(): ClockState {
    return { t: this._t, t0: this._t0, t1: this._t1, playing: this._playing, speed: this._speed, loop: this._loop };
  }

  private emit(stateChanged: boolean) {
    this.snap = this.makeSnap();
    for (const fn of [...this.timeSubs]) fn(this._t);
    if (stateChanged) for (const fn of [...this.stateSubs]) fn();
  }

  private tick = (now: number) => {
    if (!this._playing) return;
    const dt = this.last ? Math.min((now - this.last) / 1000, 0.25) : 0;
    this.last = now;
    let t = this._t + dt * this._speed;
    let ended = false;
    if (t >= this._t1) {
      if (this._loop && this._t1 > this._t0) t = this._t0 + ((t - this._t0) % (this._t1 - this._t0));
      else { t = this._t1; ended = true; }
    }
    this._t = t;
    if (ended) {
      this._playing = false;
      this.emit(true);
      return;
    }
    this.emit(false);
    this.raf = requestAnimationFrame(this.tick);
  };
}

/**
 * React hook: current clock state. With `{ time: false }` the component re-renders only on
 * play/pause/speed/loop/range changes (`t` is then the value at the last such change).
 * With the default `{ time: true }` it re-renders on every frame; use it only for small readouts.
 * Paint canvases from `clock.subscribe` instead.
 */
export function useClock(clock: SharedClock, opts: { time?: boolean } = {}): ClockState {
  const withTime = opts.time ?? true;
  const subscribe = useCallback(
    (cb: () => void) => {
      const a = clock.subscribeState(cb);
      const b = withTime ? clock.subscribe(cb) : () => {};
      return () => { a(); b(); };
    },
    [clock, withTime],
  );
  return useSyncExternalStore(subscribe, clock.getSnapshot, clock.getSnapshot);
}
