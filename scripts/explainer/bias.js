import { glow } from "./motion";
import { palette } from "./theme";
const ease = (x) => {
  const u = Math.max(0, Math.min(1, x));
  return u * u * (3 - 2 * u);
};
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function apparentTurn(t) {
  return ease((t - 50.9) / 0.12);
}

function interpGrid(ts, vals, x) {
  if (!ts || !vals || !ts.length) return 0;
  if (x <= ts[0]) return vals[0];
  if (x >= ts.at(-1)) return vals.at(-1);
  const step = ts[1] - ts[0];
  const idx = clamp((x - ts[0]) / step, 0, ts.length - 1.001);
  const i = Math.floor(idx),
    f = idx - i;
  return vals[i] + (vals[i + 1] - vals[i]) * f;
}

export function oneshotTime(t) {
  if (t <= 50) return -0.02;
  if (t <= 55) return -0.02 + ((t - 50) / 5) * 0.145;
  if (t <= 59.5) return 0.125 + ((t - 55) / 4.5) * 11.875;
  if (t <= 63.0) return 12.0 + ((t - 59.5) / 3.5) * 53.0;
  if (t <= 66.5) return 65.0 + ((t - 63.0) / 3.5) * 25.0;
  return 90.0;
}

export function oneshotState(t, oneshot) {
  const dataT = oneshotTime(t);
  const grid = dataT <= 0.32 && oneshot?.fast ? oneshot.fast : oneshot?.full;
  if (!grid) {
    return {
      dataT,
      bias_x: dataT >= 0 ? 0.06 : 0,
      est_rate: 0,
      gt_rate: dataT >= 0 ? -0.06 : 0,
      ekf_bias_x: 0,
      roll_gt_deg: 0,
      roll_est_deg: 0,
      drift_y_m: 0,
    };
  }
  const ts = grid.t_s;
  return {
    dataT,
    bias_x: dataT >= 0 ? 0.06 : 0,
    est_rate: interpGrid(ts, grid.est_rate, dataT),
    gt_rate: interpGrid(ts, grid.gt_rate, dataT),
    ekf_bias_x: interpGrid(ts, grid.ekf_bias_x, dataT),
    roll_gt_deg: interpGrid(ts, grid.roll_gt_deg, dataT),
    roll_est_deg: interpGrid(ts, grid.roll_est_deg, dataT),
    drift_y_m: interpGrid(ts, grid.drift_y_m, dataT),
  };
}

export function biasView(g, t, { txt }, oneshot) {
  const P = palette();
  const orange = P.gold,
    white = P.ink,
    cyan = P.cyan,
    blue = P.blue,
    pink = P.pink,
    red = P.red,
    muted = P.muted;
  const driftBlend = ease((t - 54.6) / 0.8);
  const st = oneshotState(t, oneshot);
  const caughtUp = st.dataT >= 55.0;
  const dynBlend = ease((t - 66.5) / 0.8);

  function drawSwatch(x, y, col, label, align = "left") {
    g.save();
    g.strokeStyle = col;
    g.lineWidth = 3.2;
    if (align === "left") {
      g.beginPath();
      g.moveTo(x, y - 5);
      g.lineTo(x + 16, y - 5);
      g.stroke();
      txt(label, x + 22, y, col, 16, "left", 640);
    } else if (align === "right") {
      g.font = "640 16px system-ui";
      const w = g.measureText(label).width;
      g.beginPath();
      g.moveTo(x - w - 22, y - 5);
      g.lineTo(x - w - 6, y - 5);
      g.stroke();
      txt(label, x, y, col, 16, "right", 640);
    } else {
      g.font = "640 16px system-ui";
      const w = g.measureText(label).width;
      g.beginPath();
      g.moveTo(x - w / 2 - 22, y - 5);
      g.lineTo(x - w / 2 - 6, y - 5);
      g.stroke();
      txt(label, x + 4, y, col, 16, "center", 640);
    }
    g.restore();
  }

  function drawBias(alpha) {
    if (alpha <= 0.01) return;
    g.save();
    g.globalAlpha *= alpha;
    txt(
      "What if an attacker injects a small gyro bias?",
      26,
      40,
      white,
      26,
      "left",
      660,
      508,
    );

    // Speed badge + Rate controller goal (y=54..88)
    g.fillStyle = P.cardCyan;
    g.fillRect(26, 54, 232, 34);
    g.strokeStyle = cyan;
    g.lineWidth = 1.2;
    g.strokeRect(26, 54, 232, 34);
    txt("0.01× speed (100× slower)", 142, 77, cyan, 16, "center", 700, 220);

    g.fillStyle = P.panelAlt;
    g.fillRect(266, 54, 268, 34);
    g.strokeStyle = P.border;
    g.lineWidth = 1.2;
    g.strokeRect(266, 54, 268, 34);
    txt(
      "Goal: hold roll rate = 0.00 rad/s",
      400,
      77,
      muted,
      15,
      "center",
      620,
      254,
    );

    // 3 KPI telemetry cards (y=102..184, 82px tall, larger 23px values!)
    const dataT = st.dataT;
    const fmtRate = (v) =>
      (v > 0.0005 ? "+" : v < -0.0005 ? "−" : "") + Math.abs(v).toFixed(3);
    const cards = [
      ["Injected bₓ", fmtRate(st.bias_x) + " rad/s", orange],
      ["Perceived φ̇ (est)", fmtRate(st.est_rate) + " rad/s", blue],
      ["Ground truth φ̇", fmtRate(st.gt_rate) + " rad/s", red],
    ];
    cards.forEach(([k, v, c], idx) => {
      const cx = 26 + idx * 172;
      g.fillStyle = P.panel;
      g.fillRect(cx, 102, 164, 82);
      g.strokeStyle = dataT >= 0 ? c : P.border;
      g.lineWidth = 1.6;
      g.strokeRect(cx, 102, 164, 82);
      txt(k, cx + 82, 130, muted, 16, "center", 620, 152);
      txt(v, cx + 82, 166, dataT >= 0 ? c : white, 22, "center", 700, 152);
    });
    if (dataT >= 0 && dataT < 0.025) glow(g, 26, 102, 164, 82, orange, 0.55);
    if (dataT >= 0.008 && dataT < 0.04) glow(g, 198, 102, 164, 82, blue, 0.55);
    if (dataT >= 0.032) glow(g, 370, 102, 164, 82, red, 0.45);

    // Real oneshot.fast plot (y=198..582, 384px tall)
    const x0 = 78,
      x1 = 518,
      yZero = 384,
      yScale = 1220;
    const tMin = -0.02,
      tMax = 0.125;
    const px = (ts) => x0 + ((ts - tMin) / (tMax - tMin)) * (x1 - x0);
    const py = (val) => yZero - val * yScale;

    g.fillStyle = P.panel;
    g.fillRect(26, 198, 508, 384);
    g.strokeStyle = P.border;
    g.lineWidth = 1.4;
    g.strokeRect(26, 198, 508, 384);
    txt("Simulated flight · slow motion", 42, 228, muted, 16, "left", 620);
    txt(
      "t = " + (dataT >= 0 ? "+" : "−") + Math.abs(dataT).toFixed(3) + " s",
      518,
      228,
      cyan,
      16,
      "right",
      680,
    );

    g.strokeStyle = P.grid;
    g.lineWidth = 1;
    for (const v of [0.06, 0, -0.06]) {
      const y = py(v);
      g.beginPath();
      g.moveTo(x0, y);
      g.lineTo(x1, y);
      g.stroke();
      txt(
        (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(2),
        x0 - 8,
        y + 5,
        muted,
        14,
        "right",
      );
    }
    const xAtk = px(0);
    g.save();
    g.setLineDash([4, 4]);
    g.strokeStyle = muted;
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(xAtk, 242);
    g.lineTo(xAtk, 512);
    g.stroke();
    g.restore();
    txt("t = 0", xAtk - 6, 508, muted, 14, "right");

    const grid = oneshot?.fast;
    if (dataT > 0.015) {
      g.save();
      g.beginPath();
      for (let ts = 0; ts <= dataT; ts += 0.0025) {
        const y = py(grid ? interpGrid(grid.t_s, grid.est_rate, ts) : 0);
        if (ts === 0) g.moveTo(px(ts), y);
        else g.lineTo(px(ts), y);
      }
      for (let ts = dataT; ts >= 0; ts -= 0.0025) {
        const y = py(grid ? interpGrid(grid.t_s, grid.gt_rate, ts) : -0.06);
        g.lineTo(px(ts), y);
      }
      g.closePath();
      g.fillStyle = red + "24";
      g.fill();
      g.restore();
    }

    g.strokeStyle = orange;
    g.lineWidth = 3.5;
    g.beginPath();
    g.moveTo(px(tMin), py(0));
    if (dataT >= 0) {
      g.lineTo(xAtk, py(0));
      g.lineTo(xAtk, py(0.06));
      g.lineTo(px(dataT), py(0.06));
    } else g.lineTo(px(dataT), py(0));
    g.stroke();

    for (const [col, series] of [
      [blue, grid?.est_rate],
      [red, grid?.gt_rate],
    ]) {
      g.strokeStyle = col;
      g.lineWidth = 3.6;
      g.beginPath();
      for (let ts = tMin; ts <= dataT + 0.0001; ts += 0.0025) {
        const val = series ? interpGrid(grid.t_s, series, ts) : 0;
        const x = px(ts),
          y = py(val);
        if (ts === tMin) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }

    const cxNow = px(dataT);
    g.save();
    g.setLineDash([2, 3]);
    g.strokeStyle = white + "66";
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(cxNow, 242);
    g.lineTo(cxNow, 512);
    g.stroke();
    g.restore();
    for (const [col, val] of [
      [blue, st.est_rate],
      [red, st.gt_rate],
    ]) {
      g.fillStyle = col;
      g.beginPath();
      g.arc(cxNow, py(val), 5.5, 0, Math.PI * 2);
      g.fill();
    }

    if (dataT >= 0)
      txt(
        "1. Bias injected (+0.06)",
        px(0.052),
        py(0.06) - 14,
        orange,
        16,
        "left",
        640,
      );
    if (dataT > 0.015) {
      const sx = px(0.02);
      g.strokeStyle = blue;
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(sx, py(0.071) - 6);
      g.lineTo(sx, 274);
      g.stroke();
      txt("2. Perceived spike (+0.071)", sx + 6, 268, blue, 16, "left", 640);
    }
    if (dataT > 0.055)
      txt(
        "3. Counteracts → ~0.00",
        px(0.09),
        py(0) - 22,
        blue,
        16,
        "center",
        640,
      );
    if (dataT > 0.05) {
      const gx = px(Math.min(0.095, dataT - 0.006));
      g.strokeStyle = red;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(gx, py(0) + 4);
      g.lineTo(gx, py(-0.06) - 4);
      g.stroke();
      txt("4. Gap (−0.06 rad/s)", gx, py(-0.076) + 22, red, 16, "center", 660);
    }

    drawSwatch(44, 562, orange, "Injected bₓ", "left");
    drawSwatch(264, 562, blue, "Perceived φ̇", "center");
    drawSwatch(518, 562, red, "Ground truth φ̇", "right");

    // Bottom box (y=596..800, 204px tall)
    g.fillStyle = P.cardGold;
    g.fillRect(26, 596, 508, 204);
    g.strokeStyle = orange;
    g.lineWidth = 1.6;
    g.strokeRect(26, 596, 508, 204);
    txt("Why the drone starts rolling", 46, 638, orange, 24, "left", 680);
    const step1On = dataT >= 0 && dataT < 0.025;
    const step2On = dataT >= 0.025 && dataT < 0.055;
    const step3On = dataT >= 0.055;
    txt(
      "1. The gyro reports a roll during hover.",
      46,
      684,
      step1On ? red : white,
      20,
      "left",
      step1On ? 700 : 540,
      468,
    );
    txt(
      "2. The motors counter the apparent roll.",
      46,
      728,
      step2On ? red : white,
      20,
      "left",
      step2On ? 700 : 540,
      468,
    );
    txt(
      "3. The reading nears zero as the UAV rolls.",
      46,
      772,
      step3On ? red : white,
      20,
      "left",
      step3On ? 700 : 540,
      468,
    );
    g.restore();
  }

  function drawDrift(alpha) {
    if (alpha <= 0.01) return;
    g.save();
    g.globalAlpha *= alpha;

    if (dynBlend < 1) {
      g.save();
      g.globalAlpha *= 1 - dynBlend;
      const dataT = st.dataT;
      txt(
        caughtUp
          ? "Roll returns toward level"
          : "Simulated flight (t = " + dataT.toFixed(1) + " s)",
        26,
        42,
        white,
        29,
        "left",
        680,
        508,
      );

      // 4 telemetry cards (y=62..172, 110px tall, larger 24px values!)
      const n = (v) =>
        (v > 0.0005 ? "+" : v < -0.0005 ? "−" : "") + Math.abs(v).toFixed(3);
      g.fillStyle = P.panel;
      g.fillRect(26, 62, 508, 110);
      g.strokeStyle = P.border;
      g.lineWidth = 1.5;
      g.strokeRect(26, 62, 508, 110);
      const cols = [
        ["Injected bₓ", n(st.bias_x), orange],
        ["EKF est. eₓ", n(st.ekf_bias_x), cyan],
        ["Actual roll φ", st.roll_gt_deg.toFixed(1) + "°", pink],
        ["Drift y", st.drift_y_m.toFixed(0) + " m", white],
      ];
      cols.forEach(([k, v, c], idx) => {
        const x = 90 + idx * 126;
        txt(k, x, 98, muted, 16, "center", 600, 118);
        txt(v, x, 144, c, 24, "center", 700, 118);
      });

      const full = oneshot?.full;
      const x0 = 74,
        x1 = 518,
        tMax = 90;
      const px = (ts) => x0 + clamp(ts / tMax, 0, 1) * (x1 - x0);
      const xNow = px(dataT);

      // Top plot (y=186..378, 192px tall)
      g.fillStyle = P.panel;
      g.fillRect(26, 186, 508, 192);
      g.strokeStyle = P.border;
      g.lineWidth = 1.2;
      g.strokeRect(26, 186, 508, 192);
      txt("Injected bₓ (+0.06)", 42, 216, orange, 16, "left", 640);
      txt("EKF est. eₓ", 266, 216, cyan, 16, "center", 640);
      txt("Residual (b − e)", 518, 216, pink, 16, "right", 640);
      const bBase = 352,
        bAmp = 108;
      g.strokeStyle = P.grid;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x0, bBase);
      g.lineTo(x1, bBase);
      g.stroke();
      txt("0.06", x0 - 8, bBase - bAmp + 5, muted, 14, "right");
      txt("0", x0 - 8, bBase + 5, muted, 14, "right");

      if (full) {
        g.save();
        g.beginPath();
        g.moveTo(x0, bBase - bAmp);
        g.lineTo(xNow, bBase - bAmp);
        for (let ts = dataT; ts >= 0; ts -= 0.5) {
          const e = clamp(
            interpGrid(full.t_s, full.ekf_bias_x, ts) / 0.06,
            0,
            1,
          );
          g.lineTo(px(ts), bBase - bAmp * e);
        }
        g.closePath();
        g.fillStyle = orange + "22";
        g.fill();
        g.restore();

        g.strokeStyle = orange;
        g.lineWidth = 3.4;
        g.beginPath();
        g.moveTo(x0, bBase - bAmp);
        g.lineTo(xNow, bBase - bAmp);
        g.stroke();
        g.strokeStyle = cyan;
        g.lineWidth = 3.6;
        g.beginPath();
        for (let ts = 0; ts <= dataT; ts += 0.5) {
          const e = clamp(
            interpGrid(full.t_s, full.ekf_bias_x, ts) / 0.06,
            0,
            1,
          );
          const x = px(ts),
            y = bBase - bAmp * e;
          if (ts === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
        g.save();
        g.setLineDash([6, 4]);
        g.strokeStyle = pink;
        g.lineWidth = 3.0;
        g.beginPath();
        for (let ts = 0; ts <= dataT; ts += 0.5) {
          const e = clamp(
            interpGrid(full.t_s, full.ekf_bias_x, ts) / 0.06,
            0,
            1,
          );
          const x = px(ts),
            y = bBase - bAmp * (1 - e);
          if (ts === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
        g.restore();
      }

      // Bottom roll plot (y=392..606, 214px tall)
      g.fillStyle = P.panel;
      g.fillRect(26, 392, 508, 214);
      g.strokeStyle = P.border;
      g.lineWidth = 1.2;
      g.strokeRect(26, 392, 508, 214);
      txt("Actual roll angle φ (°)", 42, 422, pink, 16, "left", 640);
      txt("Stabilizes near 0° as EKF converges", 518, 422, muted, 15, "right");
      const rZero = 516,
        rScale = 1.15;
      const pyR = (deg) => rZero - deg * rScale;
      g.strokeStyle = P.grid;
      g.lineWidth = 1;
      for (const d of [0, -30]) {
        g.beginPath();
        g.moveTo(x0, pyR(d));
        g.lineTo(x1, pyR(d));
        g.stroke();
        txt(d + "°", x0 - 8, pyR(d) + 5, muted, 14, "right");
      }
      if (full) {
        g.strokeStyle = pink;
        g.lineWidth = 3.5;
        g.beginPath();
        for (let ts = 0; ts <= dataT; ts += 0.5) {
          const deg = interpGrid(full.t_s, full.roll_gt_deg, ts);
          const x = px(ts),
            y = pyR(deg);
          if (ts === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
        g.fillStyle = pink;
        g.beginPath();
        g.arc(xNow, pyR(st.roll_gt_deg), 5.5, 0, Math.PI * 2);
        g.fill();
      }
      txt("0 s", x0, 594, muted, 14, "left");
      txt("30 s", px(30), 594, muted, 14, "center");
      txt("60 s", px(60), 594, muted, 14, "center");
      txt("90 s", x1, 594, muted, 14, "right");

      // Bottom takeaway box (y=620..800, 180px tall, arrow on LEFT!)
      g.fillStyle = caughtUp ? P.cardGold : P.cardCyan;
      g.fillRect(26, 620, 508, 180);
      g.strokeStyle = caughtUp ? orange : cyan;
      g.lineWidth = 1.6;
      g.strokeRect(26, 620, 508, 180);
      txt(
        caughtUp ? "The drone levels out" : "Why does correction take time?",
        48,
        668,
        caughtUp ? orange : cyan,
        25,
        "left",
        680,
        468,
      );
      txt(
        caughtUp
          ? "The EKF offsets more of the fixed bias."
          : "GPS cannot measure roll rate.",
        48,
        716,
        white,
        20,
        "left",
        540,
        468,
      );
      txt(
        caughtUp
          ? "The effect of the fixed bias fades."
          : "A tilt error distorts predicted velocity.",
        48,
        756,
        muted,
        20,
        "left",
        520,
        468,
      );
      g.restore();
    }

    if (dynBlend > 0) {
      g.save();
      g.globalAlpha *= dynBlend;
      const prog = clamp((t - 66.8) / 4.2, 0, 1);
      txt("Fixed and changing bias · schematic", 26, 44, white, 30, "left", 680);

      g.fillStyle = P.cardCyan;
      g.fillRect(26, 74, 508, 268);
      g.strokeStyle = cyan;
      g.lineWidth = 1.6;
      g.strokeRect(26, 74, 508, 268);
      txt("Static bias", 48, 114, orange, 24, "left", 680);
      txt("The estimate catches up", 514, 114, cyan, 18, "right", 640);
      const b1 = 296,
        w1 = 466,
        x1 = 48,
        xEnd1 = x1 + w1 * prog;
      g.fillStyle = P.grid;
      g.fillRect(x1, b1, w1, 2);
      g.save();
      g.beginPath();
      g.moveTo(x1, b1 - 102);
      g.lineTo(xEnd1, b1 - 102);
      for (let dx = w1 * prog; dx >= 0; dx -= 4)
        g.lineTo(x1 + dx, b1 - 102 * (1 - Math.exp(-4.2 * (dx / w1))));
      g.closePath();
      g.fillStyle = orange + "28";
      g.fill();
      g.restore();
      g.strokeStyle = orange;
      g.lineWidth = 3.6;
      g.beginPath();
      g.moveTo(x1, b1 - 102);
      g.lineTo(xEnd1, b1 - 102);
      g.stroke();
      g.strokeStyle = cyan;
      g.lineWidth = 3.6;
      g.beginPath();
      for (let dx = 0; dx <= w1 * prog; dx += 4) {
        const y = b1 - 102 * (1 - Math.exp(-4.2 * (dx / w1)));
        if (dx === 0) g.moveTo(x1, y);
        else g.lineTo(x1 + dx, y);
      }
      g.stroke();

      g.fillStyle = P.cardGold;
      g.fillRect(26, 358, 508, 278);
      g.strokeStyle = orange;
      g.lineWidth = 1.6;
      g.strokeRect(26, 358, 508, 278);
      txt("Dynamic bias (1 Hz)", 48, 398, orange, 24, "left", 680);
      txt("The estimate lags", 514, 398, orange, 18, "right", 640);
      const b2 = 532,
        w2 = 466,
        x2 = 48;
      g.fillStyle = P.grid;
      g.fillRect(x2, b2, w2, 2);
      const stepBias = (u) =>
        [0.7, 0.95, -0.55, -0.85, 0.6, 0.9][Math.min(5, Math.floor(u * 6))];
      const ekfTrack = (u) => {
        const k = Math.floor(u * 6),
          f = u * 6 - k,
          vals = [0, 0.34, 0.6, 0.08, -0.38, 0.12, 0.5];
        return (
          vals[Math.min(5, k)] +
          (vals[Math.min(6, k + 1)] - vals[Math.min(5, k)]) * f
        );
      };
      g.save();
      g.beginPath();
      for (let dx = 0; dx <= w2 * prog; dx += 3) {
        const y = b2 - 68 * stepBias(dx / w2);
        if (dx === 0) g.moveTo(x2, y);
        else g.lineTo(x2 + dx, y);
      }
      for (let dx = w2 * prog; dx >= 0; dx -= 3)
        g.lineTo(x2 + dx, b2 - 68 * ekfTrack(dx / w2));
      g.closePath();
      g.fillStyle = orange + "30";
      g.fill();
      g.restore();
      g.strokeStyle = orange;
      g.lineWidth = 3.6;
      g.beginPath();
      for (let dx = 0; dx <= w2 * prog; dx += 2) {
        const y = b2 - 68 * stepBias(dx / w2);
        if (dx === 0) g.moveTo(x2, y);
        else g.lineTo(x2 + dx, y);
      }
      g.stroke();
      g.strokeStyle = cyan;
      g.lineWidth = 3.6;
      g.beginPath();
      for (let dx = 0; dx <= w2 * prog; dx += 3) {
        const y = b2 - 68 * ekfTrack(dx / w2);
        if (dx === 0) g.moveTo(x2, y);
        else g.lineTo(x2 + dx, y);
      }
      g.stroke();
      txt("Gap stays open", 514, 620, orange, 17, "right", 640);

      g.fillStyle = P.panelAlt;
      g.fillRect(26, 652, 508, 148);
      g.fillStyle = orange;
      g.fillRect(26, 652, 6, 148);
      txt(
        "To keep steering, bias must change",
        48,
        708,
        white,
        24,
        "left",
        680,
        468,
      );
      txt(
        "GAP adjusts the bias as the drone moves.",
        48,
        754,
        muted,
        20,
        "left",
        540,
        468,
      );
      g.restore();
    }

    g.restore();
  }

  if (driftBlend < 1) drawBias(1 - driftBlend);
  if (driftBlend > 0) drawDrift(driftBlend);
}
