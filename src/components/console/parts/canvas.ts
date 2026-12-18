// Canvas plumbing shared by the console's own instruments (map, telemetry, scrubber): HiDPI
// sizing, cached semantic colours with theme updates, offscreen layers and tick maths. Local to the
// console on purpose (src/lib is shared and frozen); nothing here allocates per frame.
import { useEffect, useRef, useState } from "react";
import {
  onThemeChange,
  readSeriesColors,
  toRgb,
  type SeriesColors,
} from "../../../lib/flight/colors";

export interface Palette extends SeriesColors {
  /** --muted: the light surface fill used for the ±0.06 limit band and the ground half of the horizon. */
  surface: string;
  /** Page font family, for canvas text. */
  font: string;
}

/** Read the semantic colours plus --muted and the page font. Call on mount and in onThemeChange. */
export function readPalette(el?: Element | null): Palette {
  const c = readSeriesColors();
  let surface = c.dark ? "#27272a" : "#f4f4f5";
  let font = "system-ui, sans-serif";
  if (typeof getComputedStyle === "function") {
    const root = getComputedStyle(document.documentElement);
    const v = root.getPropertyValue("--muted").trim();
    if (v) surface = toRgb(v);
    const f = getComputedStyle(el ?? document.body).fontFamily;
    if (f) font = f;
  }
  return { ...c, surface, font };
}

/** Palette that follows the theme; `onChange` runs after the new palette is stored. */
export function usePalette(onChange?: () => void): { current: Palette | null } {
  const ref = useRef<Palette | null>(null);
  const cb = useRef(onChange);
  cb.current = onChange;
  useEffect(() => {
    ref.current = readPalette();
    // The theme script may flip data-theme after hydration; the observer catches that too.
    const off = onThemeChange(() => {
      ref.current = readPalette();
      cb.current?.();
    });
    return off;
  }, []);
  return ref;
}

/** Colour with alpha, from "#rrggbb" (or any rgba string, returned as is). */
export function alpha(hex: string, a: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return hex;
  return `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${a})`;
}

export function dpr(): number {
  return Math.min(
    Math.max(
      typeof window === "undefined" ? 1 : window.devicePixelRatio || 1,
      1,
    ),
    3,
  );
}

/** Size a canvas backing store to w x h CSS px at the device ratio; returns a context in CSS px. */
export function sizeCanvas(
  canvas: HTMLCanvasElement,
  w: number,
  h: number,
  ratio = dpr(),
): CanvasRenderingContext2D | null {
  const pw = Math.max(1, Math.round(w * ratio));
  const ph = Math.max(1, Math.round(h * ratio));
  if (canvas.width !== pw) canvas.width = pw;
  if (canvas.height !== ph) canvas.height = ph;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return ctx;
}

/** An offscreen layer (static content painted once per layout / theme / episode). */
export interface Layer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  ratio: number;
}

export function makeLayer(
  w: number,
  h: number,
  ratio = dpr(),
  reuse?: Layer | null,
): Layer | null {
  const canvas = reuse?.canvas ?? document.createElement("canvas");
  const ctx = sizeCanvas(canvas, w, h, ratio);
  if (!ctx) return null;
  ctx.clearRect(0, 0, w, h);
  return { canvas, ctx, w, h, ratio };
}

/** Blit a layer (or the part of it left of `clipX` CSS px) onto a CSS-px context. */
export function blit(
  ctx: CanvasRenderingContext2D,
  layer: Layer,
  clipX?: number,
): void {
  if (clipX === undefined) {
    ctx.drawImage(layer.canvas, 0, 0, layer.w, layer.h);
    return;
  }
  const cx = Math.max(0, Math.min(layer.w, clipX));
  if (cx <= 0) return;
  ctx.drawImage(
    layer.canvas,
    0,
    0,
    cx * layer.ratio,
    layer.canvas.height,
    0,
    0,
    cx,
    layer.h,
  );
}

/** Element content-box size, updated by a ResizeObserver. */
export function useSize<T extends HTMLElement>(): [
  { current: T | null },
  { w: number; h: number },
] {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const r = entry.contentRect;
      const w = Math.round(r.width);
      const h = Math.round(r.height);
      setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

/** Redraw once web fonts are ready (canvas text measured before that uses a fallback). */
export function onFontsReady(cb: () => void): void {
  if (typeof document !== "undefined" && document.fonts?.ready)
    document.fonts.ready.then(cb).catch(() => {});
}

// ---------------------------------------------------------------------------------------------
// Ticks and text

export function niceStep(range: number, n: number): number {
  const raw = range / Math.max(1, n);
  if (!(raw > 0) || !Number.isFinite(raw)) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / pow;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
}

export function ticks(min: number, max: number, step: number): number[] {
  const out: number[] = [];
  if (!(step > 0)) return out;
  for (
    let v = Math.ceil(min / step - 1e-9) * step;
    v <= max + step * 1e-9;
    v += step
  )
    out.push(Math.abs(v) < step * 1e-9 ? 0 : +v.toPrecision(12));
  return out;
}

/** Number with a true minus and fixed decimals. */
export function num(v: number, d = 0): string {
  const s = Math.abs(v).toFixed(d);
  return (v < 0 && Number(s) !== 0 ? "−" : "") + s;
}

export function font(p: Palette, size = 12, weight = 400): string {
  return `${weight} ${Math.max(12, size)}px ${p.font}`;
}

/** Text with a background-coloured halo so it stays legible over lines and map texture. */
export function label(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  p: Palette,
  o: {
    color?: string;
    size?: number;
    weight?: number;
    align?: CanvasTextAlign;
    baseline?: CanvasTextBaseline;
    halo?: boolean;
    /** A solid background plate under the text (labels drawn over the moving path). */
    plate?: boolean;
  } = {},
): number {
  ctx.font = font(p, o.size ?? 14, o.weight ?? 400);
  ctx.textAlign = o.align ?? "left";
  ctx.textBaseline = o.baseline ?? "middle";
  if (o.plate) {
    const tw = ctx.measureText(text).width;
    const al = ctx.textAlign;
    const x0 = al === "center" ? x - tw / 2 : al === "right" || al === "end" ? x - tw : x;
    const hh = Math.max(12, o.size ?? 14) / 2 + 2;
    ctx.fillStyle = p.bg;
    ctx.fillRect(x0 - 3, y - hh, tw + 6, 2 * hh);
  } else if (o.halo !== false) {
    ctx.strokeStyle = p.bg;
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = o.color ?? p.muted;
  ctx.fillText(text, x, y);
  return ctx.measureText(text).width;
}
