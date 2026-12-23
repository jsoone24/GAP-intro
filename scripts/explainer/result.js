import { heldTime, resultFrame } from "./sample";
import { motors, pose } from "./summary.json";
import attitude from "./attitude.json";
import { palette } from "./theme";
const LIMIT = 0.06;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const signed = (v, d = 3) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(d);
export function result(g, track, f, ep, { txt, edge }) {
  const P = palette();
  const c = P.ink,
    b = P.cyan,
    a = P.gold,
    mut = P.muted;
  const { active, stateIndex: i, detailIndex: j, progress } = resultFrame(f);
  const phase = 4 * progress;
  const beat = (at) =>
    active
      ? 0.72 *
        Math.cos((Math.PI / 2) * Math.min(1, Math.abs(phase - at) / 0.58)) ** 2
      : 0;
  const nLen = ep?.t?.length ?? 583;
  const si = clamp(i, 0, nLen - 1),
    sj = clamp(j, 0, nLen - 1);
  const bx = ep?.bias?.x?.[si] ?? 0,
    by = ep?.bias?.y?.[si] ?? 0;
  const bxNow = ep?.bias?.x?.[sj] ?? 0,
    byNow = ep?.bias?.y?.[sj] ?? 0;
  const ex = ep?.ekf_bias?.x?.[sj] ?? 0,
    ey = ep?.ekf_bias?.y?.[sj] ?? 0;
  const gx = (ep?.true?.p?.[sj] ?? 0) + bxNow,
    gy = (ep?.true?.q?.[sj] ?? 0) + byNow;
  const cx = gx - ex,
    cy = gy - ey;
  function rect(x, y, w, h, fill) {
    g.fillStyle = fill;
    g.fillRect(x, y, w, h);
  }
  function block(x, y, w, h, col, beat = 0) {
    g.save();
    g.fillStyle = col === a ? P.cardGold : P.cardCyan;
    // Only the base fill casts a shadow. Blurring the outline and tint as
    // well makes Safari filter the same panel three times per frame.
    if (beat > 0.01) {
      g.shadowBlur = 24 * beat;
      g.shadowColor = col + "88";
    }
    g.strokeStyle = beat > 0.03 ? col : col + "80";
    g.lineWidth = 1.5 + beat * 1.7;
    g.fillRect(x, y, w, h);
    g.shadowColor = "transparent";
    g.strokeRect(x, y, w, h);
    g.globalAlpha *= beat * 0.15;
    g.fillStyle = col;
    g.fillRect(x, y, w, h);
    g.restore();
  }
  function label(s, x, y, col = c, size = 22, bold = 540) {
    txt(s, x, y, col, size, "left", bold);
  }
  function sym(base, sub, x, y, col = mut, size = 16, bold = 560) {
    txt(base, x, y, col, size, "left", bold);
    g.save();
    g.font = bold + " " + size + "px system-ui";
    const w = g.measureText(base).width;
    g.restore();
    txt(sub, x + w + 0.5, y + 4, col, Math.round(size * 0.72), "left", bold);
  }
  function row(x, y, k, v) {
    label(k, x, y, mut, 20);
    txt(v, x + 213, y, c, 21, "right", 620);
  }
  function biBar(x, y, w, h, val, col) {
    rect(x, y, w, h, P.trackBg);
    const mid = x + w / 2;
    rect(mid - 0.7, y - 2, 1.4, h + 4, P.muted);
    const frac = clamp(val / LIMIT, -1, 1),
      bw = Math.abs(frac) * (w / 2);
    rect(frac < 0 ? mid - bw : mid, y, bw, h, col);
  }
  function link(points, col, start, duration, dashed = false) {
    const head = (phase - start) / duration;
    g.save();
    if (dashed) g.setLineDash([5, 5]);
    edge(points, col, -1);
    g.restore();
    if (active && head >= 0 && head < 1) {
      g.save();
      const opacity = g.globalAlpha;
      for (const trail of [0.32, 0.16, 0]) {
        const u = head - trail;
        if (u < 0 || u > 1) continue;
        g.globalAlpha = opacity * (trail === 0 ? 1 : trail < 0.3 ? 0.48 : 0.19);
        const lens = points
          .slice(1)
          .map(([x, y], i) => Math.hypot(x - points[i][0], y - points[i][1]));
        let remaining = u * lens.reduce((a, b) => a + b);
        for (let n = 0; n < lens.length; n++) {
          if (remaining > lens[n]) {
            remaining -= lens[n];
            continue;
          }
          const [x, y] = points[n].map(
            (v, j) => v + ((points[n + 1][j] - v) * remaining) / lens[n],
          );
          g.fillStyle = col + "4d";
          g.beginPath();
          g.arc(x, y, 12, 0, 7);
          g.fill();
          g.fillStyle = col;
          g.beginPath();
          g.arc(x, y, 6.2, 0, 7);
          g.fill();
          break;
        }
      }
      g.restore();
    }
  }
  rect(0, 0, 560, 820, P.bg);
  label("Attack loop", 20, 40, c, 32, 660);
  txt("ATTACKER", 535, 38, a, 20, "right", 700);
  rect(15, 52, 530, 272, P.cardGold);
  block(29, 60, 502, 130, a, beat(0));
  label("1   Flight state", 47, 88, c, 23, 640);
  txt(f >= heldTime ? "Final state" : "1 Hz", 512, 87, a, 19, "right");
  const v = (k) => pose[k][i],
    deg = (k) => v(k).toFixed(1) + "°";
  row(48, 120, "Distance", track.dist[i].toFixed(1) + " m");
  row(299, 120, "Altitude", v("alt").toFixed(1) + " m");
  row(48, 148, "Speed", Math.hypot(v("ve"), v("vn")).toFixed(1) + " m/s");
  row(299, 148, "Climb", v("vu").toFixed(1) + " m/s");
  row(48, 176, "Roll", deg("roll"));
  row(299, 176, "Pitch", deg("pitch"));
  link(
    [
      [126, 191],
      [126, 238],
    ],
    a,
    0,
    0.49,
  );
  label("Observation", 142, 222, a, 20);
  block(29, 239, 195, 76, a, beat(0.49));
  txt("2   GAP policy", 126, 274, c, 22, "center", 640);
  txt("1 Hz decision", 126, 300, mut, 17);
  link(
    [
      [225, 277],
      [284, 277],
    ],
    a,
    0.49,
    0.55,
  );
  block(285, 239, 246, 76, a, beat(1.04));
  label("Action", 299, 264, c, 21, 640);
  txt("Gyro bias (±0.06)", 519, 264, a, 16, "right");
  sym("b", "x", 299, 286, mut, 17);
  biBar(330, 278, 106, 8, bx, a);
  txt(signed(bx), 519, 287, c, 16, "right", 600);
  sym("b", "y", 299, 306, mut, 17);
  biBar(330, 298, 106, 8, by, a);
  txt(signed(by), 519, 307, c, 16, "right", 600);
  link(
    [
      [408, 316],
      [408, 339],
      [149, 339],
      [149, 372],
    ],
    P.assumed,
    1.04,
    0.86,
    true,
  );
  label("3   Assumed delivery", 167, 361, mut, 19);
  txt("UAV", 534, 361, b, 19, "right", 700);
  rect(15, 366, 530, 444, P.cardCyan);
  block(29, 373, 240, 94, b, beat(1.9));
  block(291, 373, 240, 94, b, beat(1.9));
  txt("Gyroscope", 149, 401, c, 23, "center", 650);
  txt("True rate + gyro bias (rad/s)", 149, 426, mut, 16);
  sym("ω", "x", 38, 454, mut, 15);
  txt("+b", 58, 454, a, 14, "left", 580);
  txt("x", 76, 458, a, 11, "left", 580);
  txt(signed(gx), 143, 454, c, 16, "right", 600);
  sym("ω", "y", 150, 454, mut, 15);
  txt("+b", 170, 454, a, 14, "left", 580);
  txt("y", 188, 458, a, 11, "left", 580);
  txt(signed(gy), 256, 454, c, 16, "right", 600);
  txt("Estimated gyro bias", 411, 397, b, 20, "center", 650);
  txt(
    "EKF · R " +
      attitude.roll[j].toFixed(0) +
      "° P " +
      attitude.pitch[j].toFixed(0) +
      "°",
    411,
    419,
    mut,
    15,
  );
  sym("e", "x", 305, 440, mut, 17);
  biBar(334, 432, 104, 7, ex, b);
  txt(signed(ex), 518, 440, b, 16, "right", 600);
  sym("e", "y", 305, 460, mut, 17);
  biBar(334, 452, 104, 7, ey, b);
  txt(signed(ey), 518, 460, b, 16, "right", 600);
  link(
    [
      [149, 468],
      [149, 511],
    ],
    c,
    1.9,
    0.26,
  );
  link(
    [
      [411, 468],
      [411, 511],
    ],
    b,
    2.16,
    0.26,
  );
  label("Measured", 162, 496, mut, 16);
  txt("Est. bias", 398, 496, b, 16, "right");
  block(29, 512, 502, 66, b, beat(2.42));
  label("Corrected gyro", 46, 539, c, 22, 640);
  txt("ω + b − e  (rad/s)", 515, 538, b, 17, "right");
  label("Measured − Est. bias", 46, 564, mut, 17);
  txt("x " + signed(cx) + "   y " + signed(cy), 515, 564, c, 17, "right", 600);
  link(
    [
      [280, 579],
      [280, 614],
    ],
    c,
    2.42,
    0.52,
  );
  block(29, 615, 502, 46, b, beat(2.94));
  label("4   Rate controller", 45, 645, c, 22, 620);
  txt("Tracks target rate", 515, 644, mut, 19, "right");
  link(
    [
      [280, 662],
      [280, 700],
    ],
    c,
    2.94,
    0.53,
  );
  label("Motor commands", 299, 688, b, 19);
  block(29, 701, 502, 100, b, beat(3.47));
  label("5   Motors and UAV motion", 45, 730, c, 22, 620);
  txt("Motor commands", 515, 729, b, 17, "right");
  for (let n = 0; n < 4; n++) {
    const x = 45 + n * 122,
      m = motors[n][j];
    rect(x, 748, 103, 10, P.trackBg);
    rect(x, 748, 103 * m, 10, b);
    label("M" + (n + 1), x, 786, mut, 18);
    txt(Math.round(m * 100) + "%", x + 103, 786, c, 21, "right", 620);
  }
}
