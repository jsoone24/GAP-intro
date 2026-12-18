import { prefersReducedMotion } from "./clock";

export { prefersReducedMotion };

export const MOTION = { fast: 120, base: 150, slow: 240 } as const;
export const MOTION_EASE = "cubic-bezier(0.2, 0, 0, 1)";

export function easeOut(u: number): number {
  return 1 - (1 - u) ** 3;
}

let stopFade: (() => void) | undefined;

export function crossFade(els: (Element | null | undefined)[], update: () => void): void {
  stopFade?.();
  if (typeof document === "undefined" || !document.startViewTransition || prefersReducedMotion() ||
      !els.length || els.some((el) => !el || !("style" in el))) {
    update();
    return;
  }

  const panels = els as HTMLElement[];
  const first = panels[0];
  let named = first;
  first.style.viewTransitionName = "gap-panel";
  const transition = document.startViewTransition(() => {
    update();
    if (stopFade !== stop) return;
    first.style.viewTransitionName = "";
    named = panels.find((panel) => !panel.hidden) ?? first;
    named.style.viewTransitionName = "gap-panel";
  });
  const clear = () => {
    if (stopFade !== stop) return;
    named.style.viewTransitionName = "";
    stopFade = undefined;
  };
  const stop = () => {
    transition.skipTransition();
    clear();
  };
  stopFade = stop;
  transition.finished.finally(clear);
}

export function tweenText(el: HTMLElement, from: number, to: number, fmt: (v: number) => string, ms: number = MOTION.base): () => void {
  if (prefersReducedMotion() || from === to || ms <= 0) {
    el.textContent = fmt(to);
    return () => {};
  }
  const start = performance.now();
  el.textContent = fmt(from);
  const step = (now: number) => {
    const progress = Math.max(0, (now - start) / ms);
    if (progress >= 1) {
      el.textContent = fmt(to);
      return;
    }
    el.textContent = fmt(from + (to - from) * easeOut(progress));
    frame = requestAnimationFrame(step);
  };
  let frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}
