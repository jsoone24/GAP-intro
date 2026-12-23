import { pos } from "./shots";
export const clamp = (x) => Math.max(0, Math.min(1, x));
export const ease = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));
export const pulse = (s, start, width = 0.62) =>
  Math.sin(Math.PI * clamp((s - start) / width)) ** 2;
export const phase = (s, start, duration) =>
  s >= start && s < start + duration ? (s - start) / duration : -1;
export function glow(g, x, y, w, h, color, level) {
  if (level <= 0) return;
  g.save();
  g.globalAlpha *= level;
  g.strokeStyle = color;
  // Keep the pulse continuous without blurring a large rectangle twice.
  g.save();
  g.globalAlpha *= 0.08;
  g.lineJoin = "round";
  for (const width of [20, 12, 7]) {
    g.lineWidth = width;
    g.strokeRect(x, y, w, h);
  }
  g.restore();
  g.lineWidth = 2.7;
  g.strokeRect(x, y, w, h);
  g.globalAlpha *= 0.12;
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
  g.restore();
}
// Continuous roll motion from Bias counter-reaction (t=53.2..55.0) through Drift & EKF recovery (t=55..70).
export function attitudeAt(t) {
  const s = pos(t);
  const tiltStart = pos(53.2),
    tiltDur = Math.max(0.1, pos(55.0) - tiltStart);
  const recStart = pos(64.5),
    recDur = Math.max(0.1, pos(69.5) - recStart);
  const u = (s - tiltStart) / tiltDur,
    v = (s - recStart) / recDur;
  const slope = (x) => 6 * clamp(x) * (1 - clamp(x));
  const angle = -9.0 * (ease(u) - ease(v));
  const rate = -9.0 * (slope(u) / tiltDur - slope(v) / recDur);
  return { angle, rate, compensation: ease(v) };
}

// Explanatory chip motion on both canvases shares the same clock from t=19 onward.
export function boardPhase(t) {
  const s = (Math.max(0,pos(t)-pos(19)) % 2.5);
  return {
    input: phase(s,0,.34),
    gps: phase(s,.34,.64),
    gyro: phase(s,.98,.64),
    processor: pulse(s,1.59,.35),
    motor: phase(s,1.89,.43),
    arrival: pulse(s,2.25,.25),
  };
}

// Match the ten-second RQ1 map. Round up to include its last eligible entry.
export const replayWindow = 272;
export const evaluationStart = pos(90);
export const evaluationSpeed = replayWindow / 10;
export function evaluationAt(t) {
  const elapsed = Math.max(0, pos(t) - evaluationStart);
  const seconds = Math.min(replayWindow, elapsed * evaluationSpeed);
  return { seconds, complete: seconds === replayWindow, phase: seconds % 1 };
}

export function sensorsAt(t) {
  const elapsed = Math.max(0, pos(t) - pos(40)) * 0.2;
  const count = (hz) => Math.floor(elapsed * hz + 1e-8);
  return { elapsed, gps: count(10), gyro: count(200), bias: count(1) };
}

export function marker(g, points, u, color, radius = 8.5, margin = 0) {
  if (!(u >= 0 && u <= 1)) return;
  const lengths = points
    .slice(1)
    .map(([x, y], i) => Math.hypot(x - points[i][0], y - points[i][1]));
  const length = lengths.reduce((a, b) => a + b, 0);
  if (!length) return;
  const inset = Math.min(length * 0.24, margin);
  let d = inset + u * (length - inset * 2);
  for (let i = 0; i < lengths.length; i++) {
    const l = lengths[i];
    if (!l) continue;
    if (d > l && i < lengths.length - 1) {
      d -= l;
      continue;
    }
    const [x, y] = points[i].map(
      (v, j) => v + ((points[i + 1][j] - v) * d) / l,
    );
    g.save();
    const disk = (r, c) => {
      g.fillStyle = c;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    };
    g.shadowColor = color;
    g.shadowBlur = 14;
    disk(radius + 2.2, "#05080e");
    g.shadowBlur = 0;
    disk(radius, color);
    disk(radius * 0.46, "#fff");
    g.restore();
    break;
  }
}

export function gyroMarkers(t, delay, travel, draw) {
  const s = pos(t),
    gStart = pos(40);
  if (s < gStart) {
    const age = (s - pos(29) - delay + 10) % 0.5;
    for (let a = age; a < travel; a += 0.5) draw(a / travel, null);
    return;
  }
  const cursor = (sensorsAt(t).elapsed - delay * 0.2) * 200;
  const span = travel * 40;
  for (let i = Math.floor(cursor + 1e-8); i > cursor - span + 1e-8; i--) {
    draw(Math.max(0, (cursor - i) / span), i);
  }
}
