import { pos } from "./shots";
import { ease, glow, marker } from "./motion";
import { learningFlow } from "./flow.mjs";
import { icon, iconTitle } from "./icons";

const roles = {
  "State Observer":"observe","Reward Mgr":"reward","Learning Mgr":"learn",
  "Critic · LSTM":"critic","UAV":"drone","Attack Injector":"signal",
  "Actor · LSTM":"actor","GAP · Actor":"actor","Target":"target","External Obs.":"observe",
};
import { palette } from "./theme";

function layer(g, opacity, draw) {
  if (opacity <= 0) return;
  g.save();
  g.globalAlpha *= Math.min(1, opacity);
  draw();
  g.restore();
}
function panel(g, P, x, y, w, h, c) {
  g.fillStyle =
    c === P.gold
      ? P.cardGold
      : c === P.cyan
        ? P.cardCyan
        : c === P.pink
          ? P.cardPink
          : P.cardNeutral;
  g.fillRect(x, y, w, h);
  g.strokeStyle = c;
  g.lineWidth = 1.7;
  g.strokeRect(x, y, w, h);
}
function card(
  g,
  P,
  txt,
  x,
  y,
  w,
  name,
  detail,
  c,
  power = 0,
  h = 76,
  detail2 = "",
) {
  panel(g, P, x, y, w, h, c);
  glow(g, x, y, w, h, c, power);
  const padW = w - 16;
  const titleSize = w < 180 ? 20 : 24;
  const subSize = w < 170 ? 19 : 21;
  if (detail2) {
    iconTitle(g,txt,roles[name],name,x+w/2,y+26,padW,titleSize,c);
    txt(detail, x + w / 2, y + 50, P.ink, subSize, "center", 580, padW);
    txt(
      detail2,
      x + w / 2,
      y + 70,
      P.muted,
      subSize - 1,
      "center",
      520,
      padW,
    );
  } else {
    iconTitle(g,txt,roles[name],name,x+w/2,y+(h>66?33:28),padW,titleSize,c);
    if (detail)
      txt(
        detail,
        x + w / 2,
        y + (h > 66 ? 58 : 50),
        P.ink,
        subSize,
        "center",
        560,
        padW,
      );
  }
}
function wire(g, edge, pts, c, u, dashed = false) {
  layer(g, u >= 0 ? 1 : 0.68, () => {
    g.save();
    if (dashed) g.setLineDash([5, 5]);
    edge(pts, c, -1);
    g.restore();
  });
  if (u >= 0) marker(g, pts, u, c, 7.5, 6);
}

// Draw a crisp opaque pill behind wire labels so they never clash with frame borders!
function wireTag(g, P, txt, s, x, y, c, align = "center", size = 19) {
  g.save();
  g.font = "620 " + size + "px system-ui";
  const w = g.measureText(s).width + 10;
  const rx =
    align === "left" ? x - 5 : align === "right" ? x - w + 5 : x - w / 2;
  g.fillStyle = P.bg;
  g.fillRect(rx, y - size + 1, w, size + 6);
  g.restore();
  txt(s, x, y, c, size, align, 620);
}

function drawRewardFormula(g, x, y, col) {
  const terms = [
    ["r", null],
    [" = ", null],
    ["r", "dist"],
    [" + ", null],
    ["r", "vel"],
    [" + ", null],
    ["r", "time"],
    [" + ", null],
    ["r", "term"],
  ];
  let cx = x;
  for (const [base, sub] of terms) {
    g.fillStyle = col;
    g.font = (sub ? "italic " : "") + "660 24px system-ui";
    g.textAlign = "left";
    g.fillText(base, cx, y);
    cx += g.measureText(base).width;
    if (sub) {
      g.font = "620 15px system-ui";
      g.fillText(sub, cx + 1, y + 6);
      cx += g.measureText(sub).width + 2;
    }
  }
}

// GAP (t=73..78): USENIX Slide 18 overlapping TRAINING / DEPLOY Venn architecture + 3-beat presentation animation
function gapDesign(g, t, ui) {
  const P = palette();
  const { txt, edge, panelW = 960 } = ui;
  const sec = Math.max(0, pos(t) - pos(73));
  const flow = learningFlow(sec);
  const ink = P.ink,
    dim = P.muted,
    cyan = P.cyan,
    gold = P.gold,
    pink = P.pink,
    assumed = P.assumed;

  const toTrain = ease((sec - 0.25) / 0.65) * (1 - ease((sec - 10.15) / 0.55));
  const toDeploy = ease((sec - 10.15) / 0.55);
  const trainOnlyAlpha = 1 - 0.58 * toDeploy;
  const deployOnlyAlpha = 1 - 0.58 * toTrain;
  const modeLabel =
    toDeploy > 0.5 ? "DEPLOY" : toTrain > 0.5 ? "TRAINING" : "OVERVIEW";
  const pillCol = toDeploy > 0.5 ? gold : toTrain > 0.5 ? cyan : ink;

  const sx = panelW / 960;
  g.save();
  if (Math.abs(sx - 1) > 0.01) g.scale(sx, 1);

  txt("GAP (Gyroscope Attack Policy)", 32, 46, ink, 33, "left", 680, 695);
  txt(
    "GAP uses flight observations to choose a gyro bias once a second.",
    32,
    80,
    gold,
    18,
    "left",
    600,
  );

  g.fillStyle =
    toDeploy > 0.5 ? P.cardGold : toTrain > 0.5 ? P.cardCyan : P.panelAlt;
  g.fillRect(786, 20, 144, 38);
  g.strokeStyle = pillCol;
  g.lineWidth = 1.6;
  g.strokeRect(786, 20, 144, 38);
  txt(modeLabel, 858, 45, pillCol, 16, "center", 700);

  // 1. Overlapping Venn Frames: TRAINING (x=24..710) & DEPLOY (x=492..936)
  g.save();
  g.globalAlpha *= Math.max(0.25, trainOnlyAlpha);
  g.fillStyle = cyan + "12";
  g.fillRect(24, 98, 686, 556);
  g.strokeStyle = cyan;
  g.lineWidth = toTrain > 0.5 ? 2.5 : 1.5;
  g.strokeRect(24, 98, 686, 556);
  txt("TRAINING", 44, 129, cyan, 18, "left", 700);
  g.restore();

  g.save();
  g.globalAlpha *= Math.max(0.28, deployOnlyAlpha);
  g.fillStyle = gold + "12";
  g.fillRect(492, 98, 444, 556);
  g.strokeStyle = gold;
  g.lineWidth = toDeploy > 0.5 ? 2.5 : 1.5;
  g.strokeRect(492, 98, 444, 556);
  txt("DEPLOY", 918, 129, gold, 18, "right", 700);
  g.restore();

  // 2. TRAINING-ONLY Left Column (explicit sigma_t state bus -> Reward, Learning, AND Critic! 0 penetrations, 0 crossings)
  layer(g, trainOnlyAlpha, () => {

    card(
      g,
      P,
      txt,
      126,
      144,
      246,
      "State Observer",
      "78-D full state (σₜ)",
      ink,
      flow.light("observer"),
      78,
      "23 inputs + 55 internal values",
    );

    wire(
      g,
      edge,
      [
        [125, 183],
        [34, 183],
        [34, 574],
        [124, 574],
      ],
      cyan,
      flow.dot("criticInput"),
    );
    wireTag(g, P, txt, "Full state", 49, 420, cyan, "left", 15);

    wire(
      g,
      edge,
      [
        [184, 223],
        [184, 256],
        [120, 256],
        [120, 290],
      ],
      ink,
      flow.dot("scoreInput"),
    );
    wire(
      g,
      edge,
      [
        [314, 223],
        [314, 256],
        [346, 256],
        [346, 290],
      ],
      ink,
      flow.dot("learnerInput"),
    );
    wireTag(g, P, txt, "State", 249, 258, cyan, "center", 16);

    card(
      g,
      P,
      txt,
      46,
      292,
      150,
      "Reward Mgr",
      "Scores progress",
      ink,
      flow.light("reward"),
      76,
    );
    card(
      g,
      P,
      txt,
      258,
      292,
      176,
      "Learning Mgr",
      "APPO + V-trace",
      ink,
      flow.light("learner"),
      76,
    );
    wire(
      g,
      edge,
      [
        [197, 330],
        [256, 330],
      ],
      cyan,
      flow.dot("reward"),
    );
    wireTag(g, P, txt, "Reward", 227, 315, cyan, "center", 14);

    card(
      g,
      P,
      txt,
      126,
      532,
      246,
      "Critic · LSTM",
      "Value estimate (78-D)",
      cyan,
      flow.light("critic"),
      84,
      "Predicts future reward",
    );
    wire(
      g,
      edge,
      [
        [278, 531],
        [278, 370],
      ],
      cyan,
      flow.dot("value"),
    );
    wireTag(g, P, txt, "Value est.", 268, 454, cyan, "right", 16);
    wire(
      g,
      edge,
      [
        [346, 369],
        [346, 531],
      ],
      cyan,
      flow.dot("criticLoss"),
    );
    wireTag(g, P, txt, "Loss", 356, 454, dim, "left", 16);

    wire(
      g,
      edge,
      [
        [509, 183],
        [374, 183],
      ],
      ink,
      flow.dot("motion"),
    );
    wireTag(g, P, txt, "Motion", 442, 171, dim, "center", 16);
    wire(g, edge, [[373,208],[486,208],[486,552],[508,552]], gold, flow.dot("actorInput"));
    wireTag(g, P, txt, "23 inputs", 431, 230, gold, "center", 15);
    wire(
      g,
      edge,
      [
        [435, 346],
        [466, 346],
        [466, 574],
        [508, 574],
      ],
      gold,
      flow.dot("actorUpdate"),
    );
    wireTag(g, P, txt, "Update", 466, 334, gold, "center", 15);
  });

  // 3. SHARED OVERLAP CENTER COLUMN
  card(
    g,
    P,
    txt,
    510,
    144,
    166,
    "UAV",
    toDeploy > 0.5 ? "Target flight" : "Simulated flight",
    ink,
    flow.light("uav"),
    78,
  );
  wire(
    g,
    edge,
    [
      [534, 291],
      [534, 224],
    ],
    assumed,
    flow.dot("delivery"),
    true,
  );
  wireTag(g, P, txt, "Assumed delivery", 550, 262, assumed, "left", 15);
  card(
    g,
    P,
    txt,
    510,
    292,
    166,
    "Attack Injector",
    "±0.06 rad/s @ 1 Hz",
    gold,
    flow.light("injector"),
    76,
    "Before fusion",
  );
  wire(
    g,
    edge,
    [
      [534, 531],
      [534, 370],
    ],
    gold,
    flow.dot("output"),
  );
  wireTag(g, P, txt, "Action (bₓ, bᵧ)", 550, 454, gold, "left", 16);
  card(
    g,
    P,
    txt,
    510,
    532,
    166,
    toDeploy > 0.5 ? "GAP · Actor" : "Actor · LSTM",
    "Dynamic 1 Hz policy",
    gold,
    flow.light("actor"),
    84,
    "23 inputs",
  );

  // 4. DEPLOY-ONLY Right Column
  layer(g, deployOnlyAlpha, () => {

    card(
      g,
      P,
      txt,
      746,
      144,
      168,
      "Target",
      "r = 10 m cylinder",
      pink,
      flow.light("target"),
      78,
    );
    wire(
      g,
      edge,
      [
        [677, 183],
        [744, 183],
      ],
      pink,
      flow.dot("target"),
    );

    wire(
      g,
      edge,
      [
        [677, 208],
        [716, 208],
        [716, 434],
        [734, 434],
      ],
      cyan,
      flow.dot("tracking"),
    );
    wireTag(g, P, txt, "Motion", 724, 318, cyan, "left", 16);

    card(
      g,
      P,
      txt,
      736,
      392,
      178,
      "External Obs.",
      "External state",
      cyan,
      flow.light("outside"),
      84,
      "Pos, vel, att, rate",
    );
    wire(
      g,
      edge,
      [
        [825, 477],
        [825, 574],
        [678, 574],
      ],
      cyan,
      flow.dot("observation"),
    );
    wireTag(g, P, txt, "Outer state σ̃ₜ", 815, 560, cyan, "right", 16);
  });

  // 5. Concise 2-line takeaway bar (y=668..800, 132px tall, ZERO em-dashes!)
  g.fillStyle = P.panelAlt;
  g.fillRect(24, 668, 912, 132);
  g.fillStyle = pillCol;
  g.fillRect(24, 668, 6, 132);
  if (toDeploy > 0.5) {
    txt(
      "Only the actor runs during deployment.",
      48,
      718,
      gold,
      25,
      "left",
      680,
      868,
    );
    txt(
      "The actor uses 21 observations and its two previous outputs. Its weights stay fixed.",
      48,
      762,
      ink,
      20,
      "left",
      520,
      868,
    );
  } else if (toTrain > 0.5) {
    txt(
      "The actor chooses an action. The simulator scores the result.",
      48,
      718,
      cyan,
      25,
      "left",
      680,
      868,
    );
    txt(
      "The learner uses batches of recorded steps to update the actor and critic.",
      48,
      762,
      ink,
      20,
      "left",
      520,
      868,
    );
  } else {
    txt(
      "Only the actor is needed in flight.",
      48,
      742,
      ink,
      25,
      "left",
      680,
      868,
    );
  }
  g.restore();
}

// Training (t=78..90): Clean 4 implementation cards with larger fonts & proper subscripts
export function learning(g, t, ui) {
  if (t < 78) return gapDesign(g, t, ui);

  const P = palette();
  const { txt } = ui;
  const sec = Math.max(0, pos(t) - pos(78));
  const activeIdx = Math.min(3, Math.floor((sec / 19) * 4));

  txt("How we trained GAP", 26, 60, P.ink, 32, "left", 680);

  const items = [
    [
      P.cyan,
      "1. Parallel Simulation",
      "Ray RLlib · 30 parallel workers",
      "30 headless PX4 v1.15.4 + jMAVSim instances",
      "Workers sample trajectories concurrently at 6× speed",
    ],
    [
      P.gold,
      "2. Algorithm & Networks",
      "APPO + V-trace (asymmetric)",
      "Actor (23-D): 3×FC 512 + 2-layer LSTM 512",
      "Critic (78-D): 4×FC 1024 + 2-layer LSTM 1024",
    ],
    [
      P.pink,
      "3. Two-Stage Curriculum",
      "20 m sphere → 10 m cylinder",
      "Spawn: 220 m circle, 60 m alt, random azimuth",
      "Stage 1 (~10k iters) → Stage 2 (~6k iters, >80%)",
    ],
    [
      P.blue,
      "4. Reward Shaping",
      null,
      "Dense 3-D distance & closing velocity guidance",
      "−0.01/step penalty · +20 target entry · −20 fail",
    ],
  ];

  items.forEach(([col, kicker, head, line1, line2], idx) => {
    const y = 104 + idx * 172;
    const on = idx === activeIdx;
    g.fillStyle =
      col === P.cyan
        ? P.cardCyan
        : col === P.gold
          ? P.cardGold
          : col === P.pink
            ? P.cardPink
            : P.panel;
    g.fillRect(26, y, 508, 152);
    g.strokeStyle = on ? col : P.border;
    g.lineWidth = on ? 2.2 : 1.2;
    g.strokeRect(26, y, 508, 152);
    g.fillStyle = col;
    g.fillRect(26, y, 6, 152);
    if (on) glow(g, 26, y, 508, 152, col, 0.35);

    icon(g,["sim","actor","target","reward"][idx],48,y+13,22,col);
    txt(kicker, 80, y + 32, col, 18, "left", 700, 436);
    if (head) {
      txt(head, 48, y + 68, P.ink, 24, "left", 660, 468);
    } else {
      drawRewardFormula(g, 48, y + 68, P.ink);
    }
    txt(line1, 48, y + 104, P.muted, 18, "left", 520, 468);
    txt(line2, 48, y + 134, P.muted, 18, "left", 520, 468);
  });
}
