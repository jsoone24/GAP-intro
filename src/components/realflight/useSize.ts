// Content-box size of an element, updated by a ResizeObserver. {0, 0} until measured (and during
// server rendering), so callers render an empty frame first.
import { useEffect, useRef, useState } from "react";

export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width);
      const h = Math.round(entry.contentRect.height);
      setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, ...size };
}

/** Index of the last element of ascending `a` that is <= v (0 when v is before the first). */
export function lastAtOrBefore(a: ArrayLike<number>, v: number): number {
  let lo = 0;
  let hi = a.length - 1;
  if (hi < 0 || v <= a[0]) return 0;
  if (v >= a[hi]) return hi;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (a[mid] <= v) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** React useId() made safe for url(#id) references. */
export const svgId = (id: string) => "rf" + id.replace(/[^a-zA-Z0-9_-]/g, "");
