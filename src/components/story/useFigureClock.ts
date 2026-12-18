// One clock per explanatory figure (v6 page). Built on SharedClock (src/lib/gap/clock.ts).
//
// - Autoplays once when at least `threshold` of the figure is visible (for figures taller than the
//   viewport: when it covers `threshold` of the viewport), unless the reader prefers reduced motion.
// - Pauses while off screen or while the tab is hidden; resumes on return only if it was playing
//   when it left and the reader has not paused it by hand.
// - A manual pause survives scrolling away and back; a figure is never reset on re-entry. Once the
//   reader has played or paused a figure by hand, or inspected it (inspect / userSeek from steps,
//   milestones, scrubbers, tabs), it never autoplays and does not auto-resume.
// - Page-level coordinator: only one figure autoplays at a time. Starting one (by hand or by
//   autoplay) pauses any other figure that is currently playing.
// - Reduced motion: the clock rests at `restTime` (default: the end, the frame that makes the point);
//   playback stays available by hand.
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { SharedClock, prefersReducedMotion } from "../../lib/gap/clock";

const playing = new Set<SharedClock>();

function claim(clock: SharedClock) {
  for (const other of [...playing]) if (other !== clock) other.pause();
  playing.add(clock);
}

export interface FigureClockOptions {
  /** Fraction of the figure that must be visible to autoplay. Default 0.6. */
  threshold?: number;
  /** Loop playback. Default false. */
  loop?: boolean;
  /** Playback speed. Default 1. */
  speed?: number;
  /** Time shown at rest (before autoplay, and always under reduced motion). Default: duration. */
  restTime?: number;
  /** Disable autoplay entirely (inspection figures). Default false. */
  noAutoplay?: boolean;
}

type FigureClockInternals = SharedClock & {
  userToggle?: () => void;
  consume?: (pause: boolean) => void;
};

export function useFigureClock(
  ref: RefObject<Element | null>,
  duration: number,
  opts: FigureClockOptions = {},
): SharedClock {
  const clock = useMemo(
    () => new SharedClock(0, duration, { loop: opts.loop ?? false, speed: opts.speed ?? 1 }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const state = useRef({ autoplayed: false, userPaused: false, resumeOnReturn: false, visible: false });

  useEffect(() => {
    clock.setRange(0, duration);
  }, [clock, duration]);

  useEffect(() => {
    const s = state.current;
    const rest = opts.restTime ?? duration;
    if (prefersReducedMotion() || opts.noAutoplay) clock.seek(rest);
    else clock.seek(0);

    // Track manual pauses and play claims.
    let wasPlaying = clock.playing;
    const offState = clock.subscribeState(() => {
      if (clock.playing && !wasPlaying) {
        claim(clock);
        // Any start (button, tab that plays its panel, resume) ends a manual pause or inspection,
        // so the figure may auto-resume again after the reader scrolls away and back.
        s.userPaused = false;
      }
      if (!clock.playing) playing.delete(clock);
      wasPlaying = clock.playing;
    });

    const el = ref.current;
    if (!el) return offState;
    const threshold = opts.threshold ?? 0.6;
    // Visible share of what can be on screen at once: the figure, or the viewport when the figure is
    // taller than it. A tall phone figure then autoplays once it covers `threshold` of the viewport.
    const io = new IntersectionObserver(
      ([e]) => {
        const vh = e.rootBounds?.height || window.innerHeight || 1;
        const h = e.boundingClientRect.height;
        const vis = e.isIntersecting && h > 0 && e.intersectionRect.height / Math.min(h, vh) >= threshold;
        if (vis === s.visible) return;
        s.visible = vis;
        if (vis) {
          if (!s.autoplayed && !s.userPaused && !opts.noAutoplay && !prefersReducedMotion()) {
            s.autoplayed = true;
            clock.play();
          } else if (s.resumeOnReturn && !s.userPaused) {
            clock.play();
          }
          s.resumeOnReturn = false;
        } else if (clock.playing) {
          s.resumeOnReturn = true;
          clock.pause();
        }
      },
      // Dense thresholds: for a figure taller than the viewport, intersectionRatio never reaches the
      // upper values, so callbacks must come often enough to see the viewport-relative share change.
      { threshold: Array.from({ length: 21 }, (_, i) => i / 20) },
    );
    io.observe(el);

    const onVis = () => {
      if (document.hidden && clock.playing) {
        s.resumeOnReturn = true;
        clock.pause();
      } else if (!document.hidden && s.visible && s.resumeOnReturn && !s.userPaused) {
        s.resumeOnReturn = false;
        clock.play();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      offState();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      clock.pause();
      playing.delete(clock);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clock]);

  // Components call these from their play/pause buttons so manual pauses are remembered.
  const c = clock as FigureClockInternals;
  c.consume = (pause: boolean) => {
    const s = state.current;
    s.autoplayed = true;
    s.resumeOnReturn = false;
    if (pause) {
      s.userPaused = true;
      clock.pause();
    }
  };
  c.userToggle = () => {
    const s = state.current;
    // Any manual play or pause counts as the first play: the figure never autoplays after it.
    s.autoplayed = true;
    if (clock.playing) {
      s.userPaused = true;
      clock.pause();
    } else {
      s.userPaused = false;
      clock.play();
    }
  };
  return clock;
}

/** Play/pause from a button: remembers a manual pause (see useFigureClock). */
export function userToggle(clock: SharedClock): void {
  const fn = (clock as FigureClockInternals).userToggle;
  if (fn) fn();
  else clock.toggle();
}

/**
 * Explicit inspection (step buttons, milestone jumps, scrubbing, tab selection): pauses the clock,
 * uses up the pending first autoplay and cancels auto-resume, as a manual pause does. The figure
 * stays where the reader put it until they press play.
 */
export function inspect(clock: SharedClock): void {
  const fn = (clock as FigureClockInternals).consume;
  if (fn) fn(true);
  else clock.pause();
}

/** inspect(clock), then jump to `t`. Use from scrubbers and step/milestone buttons. */
export function userSeek(clock: SharedClock, t: number): void {
  inspect(clock);
  clock.seek(t);
}

/**
 * A reader action that starts playback itself (e.g. a tab that plays its panel from the start):
 * uses up the pending first autoplay and cancels auto-resume without recording a manual pause.
 */
export function userInteracted(clock: SharedClock): void {
  const fn = (clock as FigureClockInternals).consume;
  if (fn) fn(false);
}
