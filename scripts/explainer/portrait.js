// The phone cut uses the film clock for both the camera and the figure.
// No CSS animations or independent timers need to be reset on seek.
import { palette } from "./theme";
import { icon } from "./icons";
import { pos, resultsAt } from "./shots";
import { boardPhase, sensorsAt } from "./motion";
import { replayCount, replayLabel } from "./study";
import { controllerFlow, learningFlow } from "./flow.mjs";
import { oneshotState } from "./bias";
import { pose, iteration, returns } from "./summary.json";

const canvas = document.querySelector("#phone");
const g = canvas.getContext("2d");
const clamp = (x) => Math.min(1, Math.max(0, x));

function line(x, y, end, bottom, c, width = 1) {
  g.strokeStyle = c;
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(end, bottom);
  g.stroke();
}
function dot(x, y, c, r = 4) {
  g.fillStyle = c;
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fill();
}
function text(s, x, y, c, size = 15, align = "left", weight = 550, max = 480) {
  g.fillStyle = c;
  g.font = weight + " " + size + "px system-ui";
  g.textAlign = align;
  g.fillText(s, x, y, max);
}

export function portraitFrame(t, f, track, oneshot) {
  const w = canvas.clientWidth;
  if (!w) return;
  const dpr = Math.min(2, devicePixelRatio);
  if (
    canvas.width !== Math.round(w * dpr) ||
    canvas.height !== Math.round(150 * dpr)
  ) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(150 * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const p = palette(),
    sec = pos(t);
  g.clearRect(0, 0, w, 150);
  const left = 14,
    right = w - 14;
  const description = [];
  function heading(title, detail = "") {
    description.push(title, detail);
    text(title, left, 25, p.ink, 16, "left", 680);
    text(detail, right, 25, p.muted, 14, "right");
    line(left, 38, right, 38, p.grid);
  }
  function metrics(rows) {
    const cell = w / rows.length;
    rows.forEach(([label, value, color], i) => {
      description.push(label + " " + value);
      const mid = (i + 0.5) * cell;
      if (i) line(i * cell, 54, i * cell, 99, p.border);
      text(label, mid, 66, color || p.muted, 14, "center", 500, cell - 6);
      text(value, mid, 95, color || p.ink, 21, "center", 670, cell - 7);
    });
  }
  function flow(labels, icons, active, progress) {
    const cell = w / labels.length;
    description.push(labels.join(" to "));
    labels.forEach((label, i) => {
      const mid = (i + 0.5) * cell,
        color = active === i ? p.cyan : p.muted;
      if (active === i) dot(mid, 79, p.cardCyan, 27);
      icon(g, icons[i], mid - 15, 64, 30, color);
      text(
        label,
        mid,
        127,
        color,
        15,
        "center",
        active === i ? 700 : 520,
        cell - 6,
      );
      if (i + 1 === labels.length) return;
      const x = mid + 25,
        end = mid + cell - 25;
      line(x, 79, end, 79, p.railLine, 1.6);
      line(end - 6, 75, end, 79, p.muted, 1.6);
      line(end - 6, 83, end, 79, p.muted, 1.6);
      if (i === active && progress >= 0)
        dot(x + progress * (end - x), 79, p.cyan, 5);
    });
  }
  if (t < 14) {
    const idx = (f + 10) * 10,
      j = Math.floor(idx);
    const read = (arr) => arr[j] + (arr[j + 1] - arr[j]) * (idx - j);
    const d = read(track.dist);
    heading(
      t >= 8.2 ? "Flight replay" : d <= 10 ? "Target reached" : "Flight replay",
      "Simulation",
    );
    metrics([
      ["To target", d.toFixed(1) + " m", p.pink],
      ["Altitude", read(pose.alt).toFixed(1) + " m"],
      ["Speed", Math.hypot(read(pose.ve), read(pose.vn)).toFixed(1) + " m/s"],
    ]);
    const end = right - 10,
      x = left + clamp(1 - d / 220) * (end - left);
    line(left, 124, end, 124, p.grid, 3);
    line(left, 124, x, 124, p.ink, 3);
    dot(x, 124, p.ink, 5);
    icon(g, "target", end - 10, 114, 20, p.pink);
  } else if (t < 29) {
    const b = boardPhase(t);
    heading("Holding position", "Autopilot");
    flow(
      ["Sensors", "Controller", "Motors"],
      ["signal", "chip", "drone"],
      b.arrival > 0 ? 2 : b.motor >= 0 || b.processor > 0 ? 1 : 0,
      Math.max(b.gps, b.gyro, b.motor),
    );
  } else if (t < 40) {
    const c = controllerFlow(sec - 39);
    const steps =
      t < 36
        ? ["gps imu state", "position velocity attitude rate", "motors"]
        : ["sample", "corrected", "motors"];
    const active = steps.findIndex((names) =>
      names.split(" ").includes(c.route),
    );
    heading(t < 36 ? "Cascaded control" : "Rate control");
    flow(
      t < 36
        ? ["Navigation", "Controllers", "Motors"]
        : ["Gyro", "Rate loop", "Motors"],
      [t < 36 ? "gps" : "signal", "chip", "drone"],
      active,
      c.route ? c.dot(c.route) : -1,
    );
  } else if (t < 50) {
    heading("Sensor updates", "0.2× speed");
    const { gyro, gps, bias, elapsed } = sensorsAt(t);
    [
      ["Gyro", 200, gyro, p.gold],
      ["GPS", 10, gps, p.cyan],
      ["Bias update", 1, bias, p.belief],
    ].forEach(([title, hz, n, c], i) => {
      const y = 60 + 34 * i;
      text(title + " · " + hz + " Hz", left, y + 5, p.ink, 14);
      text(String(n), right, y + 5, c, 14, "right", 650);
      const a = 146,
        b = w - 52;
      line(a, y, b, y, p.grid, 2);
      // Every measured tick in the visible second, with the newest on the right.
      g.fillStyle = c;
      for (let k = n; k > 0 && k > n - hz; k--) {
        const x = b - (elapsed - k / hz) * (b - a);
        g.fillRect(x, y - 7, Math.min(3, ((b - a) / hz) * 0.72), 14);
      }
      description.push(title + " " + hz + " Hz, " + n + " updates");
    });
  } else if (t < 73) {
    const a = oneshotState(t, oneshot),
      slow = t < 55;
    const unit = slow ? " rad/s" : "°";
    const value = (n) =>
      (Math.abs(n) < (slow ? 0.0005 : 0.05) ? 0 : n).toFixed(slow ? 3 : 1) +
      unit;
    heading(
      slow ? "Roll rate" : "Roll angle",
      slow ? Math.round(a.dataT * 1000) + " ms" : a.dataT.toFixed(1) + " s",
    );
    metrics([
      ["Actual", value(slow ? a.gt_rate : a.roll_gt_deg)],
      [
        "Autopilot estimate",
        value(slow ? a.est_rate : a.roll_est_deg),
        p.belief,
      ],
    ]);
    text(
      slow
        ? "Slow motion"
        : "Drift   " + Math.abs(a.drift_y_m).toFixed(1) + " m",
      w / 2,
      132,
      p.muted,
      15,
      "center",
    );
  } else if (t < 78) {
    const learning = sec < 115,
      cue = learningFlow(sec - 104.5);
    heading("GAP", learning ? "Training" : "Deployment");
    if (learning) {
      // Show the two input sets in parallel. A critic is not an input to the actor.
      const actorActive = ["actorInput", "actorUpdate", "output", "delivery"].includes(
        cue.route,
      );
      const rows = [
        ["critic", "Critic", 78, p.cyan],
        ["actor", "Actor", 23, p.gold],
      ];
      rows.forEach(([symbol, name, count, c], i) => {
        const y = 70 + 48 * i;
        const active = actorActive === Boolean(i);
        if (active) dot(24, y, p.panelAlt, 19);
        icon(g, symbol, 13, y - 11, 22, active ? c : p.muted);
        text(name, 44, y + 5, p.ink, 15, "left", active ? 700 : 500);
        const span = w - 192;
        line(98, y, w - 94, y, p.grid, 8);
        line(98, y, 98 + (span * count) / 78, y, c, 8);
        text(count + " inputs", right, y + 5, c, 14, "right", 650);
        description.push(name + " " + count + " inputs");
      });
    } else {
      const route = cue.route;
      const active =
        route === "target" || route === "delivery"
          ? 2
          : route === "output"
            ? 1
            : 0;
      flow(
        ["Observer", "Actor", "UAV"],
        ["observe", "actor", "drone"],
        active,
        route ? cue.dot(route) : -1,
      );
    }
  } else if (t < 90) {
    const fraction = clamp((sec - pos(78)) / 18);
    const ix = Math.max(
      0,
      iteration.findLastIndex((x) => x <= iteration.at(-1) * fraction),
    );
    heading("Mean return", returns[ix].toFixed(1));
    const X = (i) => left + ((right - left) * iteration[i]) / iteration.at(-1),
      Y = (i) => 82 - returns[i] * 1.12;
    line(left, 82, right, 82, p.grid);
    for (let i = 1; i <= ix; i++)
      if (iteration[i] - iteration[i - 1] <= 300)
        line(X(i - 1), Y(i - 1), X(i), Y(i), p.cyan, 1.6);
    dot(X(ix), Y(ix), p.cyan);
    text(
      "Iteration " + iteration[ix].toLocaleString("en-US"),
      left,
      140,
      p.muted,
      14,
    );
    text(
      iteration[ix] <= 10000 ? "Stage 1 · 20 m" : "Stage 2 · 10 m",
      right,
      140,
      p.ink,
      14,
      "right",
    );
  } else {
    heading("Evaluation", "Target entry");
    if (sec < resultsAt) {
      text(replayCount(t), w/2, 89, p.pink, 30, "center", 700);
      text(replayLabel, w/2, 130, p.muted, 14, "center", 500, w-20);
      description.push(replayCount(t) + " reached the target in this replay.");
    } else {
      metrics([["Simulation · 220 m", "85.1%", p.pink], ["Real · ~52 m", "7 of 7"]]);
    }
  }
  const label = description.join(". ");
  if (canvas.getAttribute("aria-label") !== label)
    canvas.setAttribute("aria-label", label);
}

// Keep the original cue times. Short lines leave room for three lines on a 320px phone.
const subtitles = new Map([
  [61, "The controller adjusts thrust right away using the latest estimate."],
  [65.5, "The EKF tracks motion rapidly. It sends a bias estimate about once a second."],
  [70.5, "GPS measures velocity. It cannot measure roll rate."],
  [93.5, "A tilt error skews the velocity estimate. GPS reveals the mismatch."],
  [109.8, "The critic predicts future reward."],
  [126.8, "The target shrinks from a 20 m sphere to a 10 m cylinder."],
  [150.5, "In simulation, 85.1% of flights reached the target."],
]);
export function phoneCaption([at, original]) {
  return subtitles.get(Math.round(pos(at) * 100) / 100) ?? original;
}
