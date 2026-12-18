import { pos, resultsAt } from "./shots";
import { evaluationAt, evaluationSpeed } from "./motion";
import { pathFraction, pathIndex } from "../../src/lib/flight/pathTime";
import { paths, times, ends, reached, returns, iteration } from "./summary.json";
import { learning } from "./learning";
import { palette } from "./theme";
const sat = (x) => Math.min(1, Math.max(0, x));
// Same selection as learning/data.ts: lower median of successful test flights per bearing.
const sampleIdx = Array.from({length: 12}, (_, dir) => {
  const group = reached.map((time,i)=>({time,i}))
    .filter(({time,i})=>time!=null && Math.floor(i*12/reached.length)===dir)
    .sort((a,b)=>a.time-b.time || a.i-b.i);
  return group[Math.floor((group.length-1)/2)].i;
});

export const replayLabel = "Replay · Reached the target";

// Count from the same entry timestamps used to paint the map, even on backward seeks.
export function replayCount(t) {
  const { seconds } = evaluationAt(t);
  const count = reached.filter(hit => hit != null && hit <= seconds).length;
  return count.toLocaleString("en-US") + " / " + reached.length.toLocaleString("en-US");
}

export function survey(ctx, t, phone = false) {
  const P = palette();
  const white = P.ink,
    cyan = P.cyan,
    gold = P.gold,
    mut = P.muted,
    pink = P.pink;

  function drawFlight(index, curS, z, alpha, trailLen, isTraining) {
    const p = paths[index], hitT = reached[index], end = ends[index];
    const fixes = times[index];
    const arrived = hitT != null && curS >= hitT;
    const s = Math.min(end, Math.max(0, curS));
    const n = pathIndex(fixes, s);
    const u = pathFraction(fixes, n, s);
    const x = (p[n * 2] + ((p[n * 2 + 2] ?? p[n * 2]) - p[n * 2]) * u) * z;
    const y =
      -(p[n * 2 + 1] + ((p[n * 2 + 3] ?? p[n * 2 + 1]) - p[n * 2 + 1]) * u) * z;

    if (arrived) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pink;
      ctx.strokeStyle = P.bg;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(x, y, isTraining ? 4.8 : 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      return;
    }

    const jStart = trailLen ? pathIndex(fixes, s - trailLen) : 0;
    ctx.globalAlpha = alpha * (phone ? (isTraining ? .84 : .18) : (isTraining ? .45 : .09));
    if(phone) ctx.lineWidth = isTraining ? 4 : 2;
    ctx.strokeStyle = cyan;
    ctx.beginPath();
    for (let j = jStart; j <= n; j++)
      ctx.lineTo(p[2 * j] * z, -p[2 * j + 1] * z);
    ctx.lineTo(x, y);
    ctx.stroke();

    const missed = hitT == null && s >= end;
    ctx.globalAlpha = alpha * (missed ? 0.35 : 0.92);
    ctx.fillStyle = missed ? gold : white;
    ctx.beginPath();
    ctx.arc(x, y, phone ? (isTraining ? 8 : 3.6) : isTraining ? 3.5 : 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  if (t >= 78 && t < 90) {
    const a = Math.min(sat(t - 78), sat(90 - t));
    const prog = sat((pos(t) - pos(78)) / 18);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = P.overlay;
    ctx.fillRect(0, 0, 1040, 820);

    ctx.fillStyle = white;
    ctx.font = "600 22px system-ui";
    ctx.textAlign = "left";
    if (!phone) ctx.fillText("Test flights · 12 fixed starts", 48, 36);

    ctx.save();
    ctx.translate(520, phone ? 410 : 286);
    const z = phone ? 1.43 : 0.86;
    for (const r of [110, 220]) {
      ctx.beginPath();
      ctx.arc(0, 0, r * z, 0, Math.PI * 2);
      ctx.strokeStyle = P.ringGrid;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    if(!phone){
    ctx.fillStyle = P.ringLabel;
    ctx.font = "500 13px system-ui";
    ctx.textAlign = "left";
    ctx.fillText("110 m", 4, -110 * z + 15);
    ctx.fillText("220 m", 4, -220 * z + 15);
    ctx.font = "500 16px system-ui";
    ctx.fillStyle = mut;
    ctx.textAlign = "center";
    for (let j = 0; j < 12; j++) {
      const ang = (j * Math.PI) / 6;
      ctx.fillText(j * 30 + "°", Math.sin(ang) * 214, -Math.cos(ang) * 214 + 5);
    }
    }
    // Draw target circle BEFORE flights so arrived pink circles sit crisply ON TOP of the rim!
    ctx.globalAlpha = a;
    ctx.fillStyle = P.cardPink;
    ctx.beginPath();
    ctx.arc(0, 0, 10 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = pink;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.lineWidth = 1.8;
    for (const idx of sampleIdx) {
      drawFlight(idx, prog * 60, z, a, 0, true);
    }
    ctx.globalAlpha = a;
    if(phone){
      ctx.restore();
      ctx.globalAlpha=a;
      ctx.font="600 40px system-ui";
      ctx.textAlign="left";
      ctx.fillStyle=pink;
      ctx.fillText(t < 90 ? "12 test flights" : "Flight paths",32,56);
      ctx.restore();
      return;
    }
    ctx.strokeStyle = pink;
    ctx.beginPath();
    ctx.moveTo(10, -10);
    ctx.lineTo(44, -44);
    ctx.lineTo(126, -44);
    ctx.stroke();
    ctx.fillStyle = P.tagBg;
    ctx.fillRect(44, -70, 84, 26);
    ctx.fillStyle = pink;
    ctx.font = "600 15px system-ui";
    ctx.textAlign = "center";
    ctx.fillText("r = 10 m", 86, -52);
    ctx.restore();

    const iter = iteration.at(-1) * prog;
    const ix = Math.max(
      0,
      iteration.findLastIndex((v) => v <= iter),
    );
    ctx.fillStyle = P.bg;
    ctx.fillRect(48, 546, 944, 232);
    ctx.strokeStyle = P.border;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(48, 546, 944, 232);
    ctx.fillStyle = white;
    ctx.font = "600 22px system-ui";
    ctx.textAlign = "left";
    ctx.fillText("Mean return   " + returns[ix].toFixed(1), 72, 584);
    ctx.fillStyle = mut;
    ctx.font = "500 16px system-ui";
    ctx.fillText("Mean episode return (not success rate)", 72, 608);
    ctx.fillStyle = white;
    ctx.font = "600 22px system-ui";
    ctx.textAlign = "right";
    ctx.fillText(
      "Iteration " + iteration[ix].toLocaleString("en-US"),
      961,
      584,
    );
    const x0 = 88,
      w = 872,
      y0 = 724,
      gapStart = x0 + (10001 / iteration.at(-1)) * w,
      gapEnd = x0 + (10400 / iteration.at(-1)) * w;
    ctx.fillStyle = P.grid + "44";
    ctx.fillRect(gapStart, 624, Math.max(6, gapEnd - gapStart), 100);
    ctx.fillStyle = mut;
    ctx.font = "500 14px system-ui";
    ctx.textAlign = "center";
    ctx.fillText(
      "10k–10.4k not logged",
      gapStart + (gapEnd - gapStart) / 2,
      748,
    );
    ctx.textAlign = "left";
    ctx.fillText("Stage 1 · 20 m sphere", x0, 640);
    ctx.fillText("Stage 2 · 10 m cylinder", gapEnd + 10, 640);
    ctx.textAlign = "right";
    ctx.fillText("+20", x0 - 8, 666);
    ctx.fillText("0", x0 - 8, 728);
    ctx.strokeStyle = P.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + w, y0);
    ctx.stroke();
    ctx.strokeStyle = cyan;
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i <= ix; i++) {
      const x = x0 + (iteration[i] / iteration.at(-1)) * w,
        y = y0 - returns[i] * 1.86;
      if (!i || iteration[i] - iteration[i - 1] > 300) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      if (i === ix) {
        ctx.fillStyle = white;
        ctx.fillRect(x - 4, y - 4, 8, 8);
      }
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (t < 89.4 || t > 105) return;
  const fadeIn = sat((t - 89.4) / 1.2);
  const fadeOut = sat((105 - t) / 2);
  const alpha = fadeIn * fadeOut;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = P.overlay;
  ctx.fillRect(0, 0, 1040, 820);
  const zoom = 0.96 + 0.04 * fadeIn;
  ctx.save();
  ctx.translate(520, 407);
  ctx.scale(zoom, zoom);
  function ring(r, c) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.strokeStyle = c;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  function text(s, x, y, c, size) {
    ctx.font = "550 " + size + "px system-ui";
    ctx.textAlign = "center";
    ctx.fillStyle = c;
    ctx.fillText(s, x, y);
  }
  const { seconds, complete } = evaluationAt(t),
    z = 1.43;
  for (let r of [110, 220]) ring(r * z, P.ringGrid);
  if(!phone){
  ctx.fillStyle = P.ringLabel;
  ctx.font = "500 14px system-ui";
  ctx.textAlign = "left";
  ctx.fillText("110 m", 6, -110 * z + 16);
  ctx.fillText("220 m", 6, -220 * z + 16);
  for (let j = 0; j < 12; j++) {
    const a = (j * Math.PI) / 6;
    text(j * 30 + "°", Math.sin(a) * 361, -Math.cos(a) * 361 + 6, mut, 20);
  }
  }
  ctx.globalAlpha = alpha;
  ctx.fillStyle = P.cardPink;
  ctx.beginPath();
  ctx.arc(0, 0, 10 * z, 0, Math.PI * 2);
  ctx.fill();
  ring(10 * z, pink);
  ctx.lineWidth = 1.15;
  for (let i = 0; i < paths.length; i++) {
    drawFlight(i, seconds, z, alpha, 22, false);
  }
  if(phone){
      ctx.restore();
      ctx.globalAlpha=alpha;
      ctx.font="600 40px system-ui";
      ctx.textAlign="left";
      ctx.fillStyle=pink;
      ctx.fillText(t < 90 ? "12 test flights" : "Flight paths",32,56);
      ctx.restore();
      return;
    }
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = pink;
  ctx.beginPath();
  ctx.moveTo(12, -12);
  ctx.lineTo(64, -65);
  ctx.lineTo(156, -65);
  ctx.stroke();
  ctx.fillStyle = P.tagBg;
  ctx.fillRect(63, -98, 116, 32);
  text("r = 10 m", 121, -74, pink, 22);
  ctx.restore();

  ctx.globalAlpha = alpha;
  ctx.fillStyle = P.tagBg;
  ctx.fillRect(18, 18, 274, 82);
  ctx.strokeStyle = P.border;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(18, 18, 274, 82);
  ctx.fillStyle = cyan;
  ctx.font = "600 30px system-ui";
  ctx.textAlign = "left";
  ctx.fillText("Flight paths", 32, 56);
  ctx.fillStyle = mut;
  ctx.font = "500 18px system-ui";
  ctx.fillText(complete ? "End of replay" : seconds.toFixed(0)+" s · "+evaluationSpeed+"×",32,84);

  ctx.fillStyle = P.tagBg;
  ctx.fillRect(24, 744, 360, 52);
  ctx.strokeStyle = P.border;
  ctx.strokeRect(24, 744, 360, 52);
  for (const [j, c, name] of [
    [0, white, "Flying"],
    [1, pink, "Arrived"],
    [2, gold, "Miss"],
  ]) {
    const x = 44 + j * 118;
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(x, 770, 6.5, 0, 7);
    ctx.fill();
    ctx.fillStyle = white;
    ctx.font = "500 17px system-ui";
    ctx.textAlign = "left";
    ctx.fillText(name, x + 14, 775);
  }
  ctx.restore();
}

export function study(g, t, { txt, box, edge, panelW }) {
  const P = palette();
  const white = P.ink,
    cyan = P.cyan,
    gold = P.gold,
    mut = P.muted,
    pink = P.pink;
  const ease = (x) => {
    const u = Math.max(0, Math.min(1, x));
    return u * u * (3 - 2 * u);
  };
  const evalBlend = ease((t - 89.2) / 0.8);
  if (evalBlend < 0.5) {
    g.save();
    g.globalAlpha *= 1 - evalBlend * 2;
    learning(g, t, { txt, box, edge, panelW });
    g.restore();
    return;
  }
  g.save();
  g.globalAlpha *= (evalBlend - 0.5) * 2;
  const live = pos(t) < resultsAt;
  txt("Evaluation", 26, 56, white, 34, "left", 660);

  const cards = [
    [
      cyan,
      live ? replayCount(t) : "85.1%",
      live ? replayLabel : "Simulation target entry (RQ1)",
      live ? "12 starting points" : "220 m to 10 m-radius target",
    ],
    [
      white,
      "54.2% – 87.5%",
      "Zero-shot transfer (RQ3)",
      "Across 10 configurations",
    ],
    [
      gold,
      "5 of 21 flagged by CI",
      "Detection and failsafes (RQ4 · RQ5)",
      "No PX4 gyro-bias failsafe triggered",
    ],
    [
      pink,
      "7 of 7",
      "Real UAV flights (RQ6)",
      "Holybro X500/S500 (~52 m, sim-to-real)",
    ],
  ];
  for (let i = 0; i < cards.length; i++) {
    const [col, big, head, sub] = cards[i];
    const y = 96 + i * 164;
    g.fillStyle =
      col === cyan
        ? P.cardCyan
        : col === gold
          ? P.cardGold
          : col === pink
            ? P.cardPink
            : P.cardNeutral;
    g.fillRect(26, y, 508, 138);
    g.strokeStyle = col + "aa";
    g.lineWidth = 1.6;
    g.strokeRect(26, y, 508, 138);
    g.fillStyle = col;
    g.fillRect(26, y, 6, 138);
    txt(big, 48, y + 54, col, big.length > 15 ? 30 : 42, "left", 700, 468);
    txt(head, 48, y + 90, white, 23, "left", 660, 468);
    txt(sub, 48, y + 122, mut, 19, "left", 520, 468);
  }
  g.restore();
}
