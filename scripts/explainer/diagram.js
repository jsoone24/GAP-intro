import { palette } from "./theme";
import { controlPlate } from "./flightplate";
import { study } from "./study";
import { result } from "./result";
import { biasView } from "./bias";
import { ease } from "./motion";
const g = document.querySelector("#plate").getContext("2d");
g.setTransform(1.5, 0, 0, 1.5, 0, 0);

function txt(s, x, y, c, size = 24, align = "center", bold = 520, maxW) {
  g.fillStyle = c ?? palette().ink;
  g.font = bold + " " + size + "px system-ui";
  g.textAlign = align;
  if (maxW) g.fillText(s, x, y, maxW);
  else g.fillText(s, x, y);
}
function box(x, y, w, h, name, sub, c, on = true) {
  const P = palette(),
    col = c ?? P.ink;
  g.fillStyle = on ? col + "12" : P.panel;
  g.strokeStyle = on ? col : P.border;
  g.lineWidth = on ? 2 : 1.4;
  g.beginPath();
  g.roundRect(x, y, w, h, 1);
  g.fill();
  g.stroke();
  txt(
    name,
    x + w / 2,
    y + h / 2 + (sub ? -4 : 8),
    on ? col : P.muted,
    w < 200 ? 24 : 27,
    "center",
    600,
  );
  if (sub)
    txt(
      sub,
      x + w / 2,
      y + h / 2 + 23,
      on ? P.ink : P.muted,
      w < 205 ? 19 : 21,
    );
}
function edge(p, c, u = 0) {
  const P = palette(),
    col = c ?? P.ink;
  const pts = p.map(([x, y]) => ({ x, y }));
  g.strokeStyle = col;
  g.lineWidth = 2.4;
  g.beginPath();
  let len = 0;
  for (let [i, b] of pts.entries()) {
    if (!i) g.moveTo(b.x, b.y);
    else {
      const a = pts[i - 1];
      g.lineTo(b.x, b.y);
      len += Math.hypot(b.x - a.x, b.y - a.y);
    }
    b.d = len;
  }
  g.stroke();
  let b = pts.at(-1),
    a = pts[0];
  for (let k = pts.length - 1; k > 0; k--) {
    if (Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y) > 0.5) {
      b = pts[k];
      a = pts[k - 1];
      break;
    }
  }
  const d = Math.atan2(b.y - a.y, b.x - a.x);
  g.beginPath();
  g.moveTo(b.x, b.y);
  for (let s of [-1, 1])
    g.lineTo(
      b.x - 12 * Math.cos(d + s * 0.43),
      b.y - 12 * Math.sin(d + s * 0.43),
    );
  g.fillStyle = col;
  g.fill();
  if (col === P.railLine || u < 0) return;
  const at = len * (((u % 1) + 1) % 1),
    j = pts.findIndex((b) => b.d > at);
  if (j < 1) return;
  const m = pts[j - 1],
    n = pts[j],
    f = (at - m.d) / (n.d - m.d);
  const x = m.x + (n.x - m.x) * f,
    y = m.y + (n.y - m.y) * f;
  g.save();
  g.fillStyle = col;
  g.globalAlpha *= 0.25;
  g.beginPath();
  g.arc(x, y, 12, 0, 7);
  g.fill();
  g.restore();
  g.beginPath();
  g.arc(x, y, 6, 0, 7);
  g.fillStyle = col;
  g.fill();
}
export function draw(t, track, f, ep, oneshot) {
  const P = palette();
  // Only the rightmost 960 logical pixels ever contain a diagram.
  g.clearRect(0, 0, 960, 820);

  // Widen right panel smoothly from 560 -> 960 during GAP (t=73..78) so Design of the GAP has full room
  const wide = ease((t - 72.4) / 0.8) * (1 - ease((t - 77.6) / 0.8));
  const panelW = 560 + 400 * wide;
  const panelX = 960 - panelW;
  g.fillStyle = P.bg;
  g.fillRect(panelX, 0, panelW, 820);
  g.strokeStyle = P.border;
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(panelX, 0);
  g.lineTo(panelX, 820);
  g.stroke();

  g.save();
  g.beginPath();
  g.rect(panelX, 0, panelW, 820);
  g.clip();
  g.translate(panelX, 0);

  const drawRewind = (alpha) => {
    if (alpha <= 0) return;
    g.save();
    g.globalAlpha *= alpha;
    g.fillStyle = P.bg;
    g.fillRect(0, 0, 560, 820);
    const pts = track.true.x.map((x, i) => [
      274 + track.true.y[i] * 3.25,
      194 - x * 2.15,
    ]);
    const j = Math.round((f + 10) * 10);
    g.strokeStyle = P.railLine;
    g.lineWidth = 3;
    g.beginPath();
    pts.forEach(([x, y]) => g.lineTo(x, y));
    g.stroke();
    for (let [i, c] of [
      [70, P.cyan],
      [582, P.pink],
      [j, P.cyan],
    ]) {
      g.beginPath();
      g.arc(...pts[i], i === j ? 10 : 6, 0, 7);
      if (i === j) {
        g.strokeStyle = P.bg;
        g.lineWidth = 5;
        g.stroke();
      }
      g.fillStyle = c;
      g.fill();
    }
    txt("Target", 339, 196, P.pink, 21, "left");
    txt("Start", 306, 677, P.cyan, 21, "left");
    g.restore();
  };
  if (t < 8.5) {
    const toRew = ease((t - 7.9) / 0.6);
    if (toRew < 1) {
      g.save();
      g.globalAlpha *= 1 - toRew;
      result(g, track, f, ep, { txt, edge });
      g.restore();
    }
    drawRewind(toRew);
    g.restore();
    return;
  }
  if (t < 14.4) {
    const toHover = ease((t - 13.6) / 0.8);
    if (toHover < 1) drawRewind(1 - toHover);
    if (toHover > 0) {
      g.save();
      g.globalAlpha *= toHover;
      controlPlate(g, t, { edge, txt, box });
      g.restore();
    }
  } else if (t < 73.2) {
    const ui = { edge, txt, box, panelW };
    const blend = (alpha, fn) => {
      if (alpha > 0) {
        g.save();
        g.globalAlpha = alpha;
        fn(g, t, ui, oneshot);
        g.restore();
      }
    };
    const open = ease((t - 49.2) / 0.8);
    const toGap = ease((t - 72.4) / 0.8);
    blend((1 - open) * (1 - toGap), controlPlate);
    blend(open * (1 - toGap), biasView);
    if (toGap > 0) blend(toGap, study);
  } else {
    g.save();
    if (t < 104.5) {
      g.globalAlpha = Math.min(1, (104.5 - t) / 0.85);
      study(g, t, { txt, box, edge, panelW });
    } else {
      g.globalAlpha = Math.min(1, (t - 104.5) / 0.85);
      result(g, track, -3, ep, { txt, edge });
    }
    g.restore();
  }
  g.restore();
}
