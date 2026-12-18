// Semantic series colours, read from the CSS variables in src/styles/global.css.
// Values come back as "#rrggbb" (or "rgba(r, g, b, a)" when translucent), so they work in canvas,
// SVG and three.js (THREE.Color does not parse oklch, which Tailwind 4 colours resolve to).
//
//   computed  orange      bias the policy computes
//   estimate  teal        EKF gyro-bias estimate (the autopilot's belief about the bias)
//   true      ink         simulator truth / actual state
//   believed  grey-blue   attitude / position the autopilot believes
//   assumed   grey        the assumed delivery link (always dashed)
//   target    brand       target region, key events
//   accel     violet      accelerometer comparison only (preliminary study)
//   rule      hairlines;  fg, muted, bg: page ink, secondary text, page background

export interface SeriesColors {
  computed: string;
  estimate: string;
  true: string;
  believed: string;
  assumed: string;
  target: string;
  /** Accelerometer comparison series (violet). Never used for anything else. */
  accel: string;
  rule: string;
  fg: string;
  muted: string;
  bg: string;
  /** True when the page currently renders dark. */
  dark: boolean;
}

const VARS: Record<Exclude<keyof SeriesColors, "dark">, string> = {
  computed: "--gap-computed",
  estimate: "--gap-estimate",
  true: "--gap-true",
  believed: "--gap-believed",
  assumed: "--gap-assumed",
  target: "--gap-target",
  accel: "--gap-accel",
  rule: "--gap-rule",
  fg: "--foreground",
  muted: "--muted-foreground",
  bg: "--background",
};

export const LIGHT_COLORS: SeriesColors = {
  computed: "#b25500",
  estimate: "#17687a",
  true: "#09090b",
  believed: "#5b6b8c",
  assumed: "#52525c",
  target: "#a61955",
  accel: "#7043a0",
  rule: "#d4d4d8",
  fg: "#09090b",
  muted: "#52525c",
  bg: "#ffffff",
  dark: false,
};

export const DARK_COLORS: SeriesColors = {
  computed: "#f08a3c",
  estimate: "#5bc0d4",
  true: "#fafafa",
  believed: "#9aa8c7",
  assumed: "#9f9fa9",
  target: "#ec6aa0",
  accel: "#c5a3f2",
  rule: "#3f3f46",
  fg: "#fafafa",
  muted: "#9f9fa9",
  bg: "#09090b",
  dark: true,
};

/** True when the page renders dark: data-theme="dark", or "device" with a dark OS preference. */
export function isDark(): boolean {
  if (typeof document === "undefined") return false;
  const theme = document.documentElement.getAttribute("data-theme");
  if (theme === "dark") return true;
  if (theme === "light") return false;
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
}

let probe: CanvasRenderingContext2D | null | undefined;
const resolved = new Map<string, string>();

/** Any CSS colour string -> "#rrggbb" / "rgba(...)", via a 1x1 canvas. Cached. */
export function toRgb(css: string): string {
  const key = css.trim();
  if (!key) return key;
  if (/^#[0-9a-f]{6}$/i.test(key)) return key.toLowerCase();
  const hit = resolved.get(key);
  if (hit) return hit;
  if (probe === undefined) {
    try {
      const c = document.createElement("canvas");
      c.width = c.height = 1;
      probe = c.getContext("2d", { willReadFrequently: true });
    } catch {
      probe = null;
    }
  }
  if (!probe) return key;
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = "#000";
  probe.fillStyle = key;
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
  const hex = (v: number) => v.toString(16).padStart(2, "0");
  const out = a === 255 ? `#${hex(r)}${hex(g)}${hex(b)}` : `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`;
  resolved.set(key, out);
  return out;
}

/** Read the semantic colours for the current theme. Call at draw time (and again on theme change). */
export function readSeriesColors(el?: Element | null): SeriesColors {
  const dark = isDark();
  const base = dark ? DARK_COLORS : LIGHT_COLORS;
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") return base;
  const cs = getComputedStyle(el ?? document.documentElement);
  const out = { dark } as SeriesColors;
  for (const k of Object.keys(VARS) as (keyof typeof VARS)[]) {
    const v = cs.getPropertyValue(VARS[k]).trim();
    out[k] = v ? toRgb(v) : base[k];
  }
  return out;
}

/**
 * Call `cb` whenever the effective theme may have changed (html[data-theme] or the OS scheme).
 * Returns an unsubscribe function. Re-read colours inside the callback.
 */
export function onThemeChange(cb: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
  const mq = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;
  mq?.addEventListener("change", cb);
  return () => {
    mo.disconnect();
    mq?.removeEventListener("change", cb);
  };
}
