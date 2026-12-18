// Shared Light / Dark theme palette for Explainer 2D canvases and 3D scene.
export function isLight() {
  return document.documentElement.dataset.theme === "light";
}

const DARK = {
  light: false,
  bg: "#09090b",
  panel: "#12141a",
  panelAlt: "#141820",
  border: "#353844",
  grid: "#37383e",
  ink: "#fafafa",
  muted: "#c4c6cc",
  faint: "#a5a5ad",
  cyan: "#7ad6e9",
  gold: "#ffb075",
  pink: "#ff93b8",
  blue: "#b7cafa",
  belief: "#85dbff",
  red: "#ff6b6b",
  assumed: "#c8c9d0",
  tagBg: "#09090bec",
  strokeHalo: "#07121d",
  cardCyan: "#101d25",
  cardGold: "#211b18",
  cardPink: "#24111c",
  cardNeutral: "#16161b",
  trackBg: "#272930",
  haze: "#09090b",
  overlay: "rgba(6,9,13,.86)",
  ringGrid: "#ffffff30",
  ringLabel: "#ffffff88",
  railLine: "#566579",
};

const LIGHT = {
  light: true,
  bg: "#ffffff",
  panel: "#f8fafc",
  panelAlt: "#f1f5f9",
  border: "#cbd5e1",
  grid: "#cbd5e1",
  ink: "#0f172a",
  muted: "#475569",
  faint: "#64748b",
  cyan: "#0e7490",
  gold: "#c2410c",
  pink: "#be185d",
  blue: "#2563eb",
  belief: "#0284c7",
  red: "#dc2626",
  assumed: "#64748b",
  tagBg: "#fffffff2",
  strokeHalo: "#ffffff",
  cardCyan: "#ecfeff",
  cardGold: "#fff7ed",
  cardPink: "#fdf2f8",
  cardNeutral: "#f8fafc",
  trackBg: "#e2e8f0",
  haze: "#f1f5f9",
  overlay: "rgba(248,250,252,.90)",
  ringGrid: "#0f172a28",
  ringLabel: "#334155cc",
  railLine: "#94a3b8",
};

export function palette() {
  return isLight() ? LIGHT : DARK;
}
