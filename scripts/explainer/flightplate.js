import { pos } from "./shots";
import { controllerFlow, sensorFlow } from "./flow.mjs";
import { iconTitle } from "./icons";

const roles = {
  Navigator:"target", "Position ctrl":"gps", "Velocity ctrl":"signal",
  "Attitude ctrl":"layers", "Rate controller":"learn", Motors:"drone",
  GPS:"gps", "GPS · 10 Hz":"gps", "IMU (gyro)":"chip", "Gyro · 200 Hz":"chip",
  "Sensor fusion":"layers", "Corrected gyro":"signal",
};
import { pulse, glow, boardPhase, marker, sensorsAt } from "./motion";
import { palette } from "./theme";
const sat = (v) => Math.max(0, Math.min(1, v));
const smooth = (v) => {
  const x = sat(v);
  return x * x * (3 - 2 * x);
};
const mix = (a, b, u) => a + (b - a) * u;
export function controlPlate(g, t, { edge, txt }) {
  const P = palette();
  const white = P.ink,
    faint = P.muted,
    orange = P.gold,
    blue = P.cyan,
    tint = P.cyan,
    gold = P.gold;
  const seconds = pos(t),
    board = boardPhase(t);
  const path = (p, c, w = 2) => {
    g.strokeStyle = c;
    g.lineWidth = w;
    g.beginPath();
    for (const q of p) g.lineTo(...q);
    g.stroke();
  };
  const dots = (p, c, k) => {
    path(p, c, 2.5);
    marker(g, p, k, c, 8.5, 8);
  };
  function chip(x, y, w, h, c) {
    g.fillStyle = P.panel;
    g.fillRect(x, y, w, h);
    g.strokeStyle = c;
    g.lineWidth = 2;
    g.strokeRect(x, y, w, h);
    for (let j = 0; j < 8; j++) {
      let f = (j + 0.5) / 8;
      for (const s of [-1, 1]) {
        const a = x + (s === 1 ? w : 0),
          b = y + (s === 1 ? h : 0);
        path(
          [
            [a, y + h * f],
            [a + 8 * s, y + h * f],
          ],
          c,
          2,
        );
        path(
          [
            [x + w * f, b],
            [x + w * f, b + 8 * s],
          ],
          c,
          2,
        );
      }
    }
  }
  function rect(x, y, w, h, col) {
    g.fillStyle = col;
    g.fillRect(x, y, w, h);
  }
  function node(x, y, w, h, name, sub, col, alpha = 1, gPower = 0) {
    if (alpha <= 0.01) return;
    g.save();
    g.globalAlpha *= alpha;
    const warm = col === gold;
    rect(x, y, w, h, warm ? P.cardGold : col === tint ? P.cardCyan : P.panel);
    if (gPower > 0) {
      g.save();
      g.globalAlpha *= gPower * 0.18;
      rect(x, y, w, h, col);
      g.restore();
    }
    g.lineWidth = 1.6 + gPower * 1.8;
    g.strokeStyle = gPower > 0.15 ? col : col + "88";
    g.strokeRect(x, y, w, h);
    const padW = w - 16;
    iconTitle(g,txt,roles[name],name,x+w/2,y+h/2+(sub?-5:8),padW,w<235?20:24,col);
    if (sub)
      txt(
        sub,
        x + w / 2,
        y + h / 2 + 21,
        white,
        w < 235 ? 16 : 18,
        "center",
        520,
        padW,
      );
    g.restore();
  }
  function rail(p, c, alpha = 0.7) {
    if (alpha <= 0.01) return;
    g.save();
    g.globalAlpha *= alpha;
    edge(p, c, -1);
    g.restore();
  }

  function drawHover(alpha) {
    if (alpha <= 0.01) return;
    g.save();
    g.globalAlpha *= alpha * Math.min(1, 0.35 + (t - 14) * 0.28);
    const x = 34,
      y = 138,
      w = 492,
      h = 442;
    g.fillStyle = P.panel;
    g.fillRect(x, y, w, h);
    g.strokeStyle = P.border;
    g.lineWidth = 2;
    g.strokeRect(x, y, w, h);
    for (const a of [x + 20, x + w - 20])
      for (const b of [y + 20, y + h - 20]) {
        g.beginPath();
        g.arc(a, b, 6, 0, 7);
        g.stroke();
      }
    const active = t >= 19.0;
    chip(84, 218, 77, 64, active ? blue : faint);
    chip(215, 294, 130, 108, white);
    chip(417, 224, 56, 84, active ? orange : faint);
    txt("Processor", 280, 432, white, 22, "center", 600);
    if (active) {
      path(
        [
          [122, 218],
          [122, 98],
        ],
        blue,
      );
      txt("GPS", 122, 78, blue, 26, "center", 640);
      dots(
        [
          [162, 250],
          [189, 250],
          [189, 330],
          [215, 330],
        ],
        blue,
        board.gps,
      );
      glow(g, 84, 218, 77, 64, blue, pulse(board.gps % 1, 0, 0.48));

      path(
        [
          [445, 224],
          [445, 98],
        ],
        orange,
      );
      txt("IMU (gyro)", 434, 78, orange, 26, "center", 640);
      dots(
        [
          [416, 266],
          [381, 266],
          [381, 330],
          [346, 330],
        ],
        orange,
        board.gyro,
      );
      glow(g, 417, 224, 56, 84, orange, pulse(board.gyro % 1, 0, 0.48));

      glow(
        g,
        215,
        294,
        130,
        108,
        white,
        board.processor,
      );
      dots(
        [
          [280, 438],
          [280, 502],
        ],
        white,
        board.motor,
      );
      txt("Motor commands", 296, 480, faint, 17, "left", 560);
    } else {
      path(
        [
          [280, 438],
          [280, 502],
        ],
        faint,
      );
    }
    node(
      185,
      504,
      190,
      48,
      "Motors",
      null,
      white,
      1,
      active ? board.arrival : 0,
    );

    txt("Flight controller", 280, 632, white, 32, "center", 650);
    txt("Small computer running autopilot software", 280, 668, faint, 21);
    txt("PX4   /   ArduPilot", 280, 706, blue, 24, "center", 620);
    txt("Reads sensors and computes motor commands", 280, 744, white, 19);
    g.restore();
  }

  function drawControllerAndGyro(alpha) {
    if (alpha <= 0.01) return;
    g.save();
    g.globalAlpha *= alpha;

    const m = smooth((t - 39.1) / 1.8);
    const rateBlend = smooth((t - 35.6) / 0.85);
    const cascadeAlpha = (1 - 0.76 * rateBlend) * (1 - m);
    const sideAlpha = mix(0.58 + 0.42 * rateBlend, 1, m);

    const slow = t >= 40;
    const ticks = sensorsAt(t);
    const flow = slow ? sensorFlow(ticks.elapsed) : controllerFlow(seconds - pos(29));
    const pulseCol = slow && flow.light("correction") > 0 ? tint : gold;
    const source=(id)=>flow.dot(id)<0?0:1-smooth(flow.dot(id)*2);
    const route=(points,id,color)=>marker(g,points,flow.dot(id),color,8,0);

    if (m < 1) {
      g.save();
      g.globalAlpha *= 1 - m;
      txt("Inside the autopilot", 22, 42, white, 31, "left", 660);
      txt(
        rateBlend > 0.5
          ? "Rate control & corrected gyro"
          : "Cascaded flight control",
        22,
        74,
        rateBlend > 0.5 ? gold : tint,
        20,
        "left",
        600,
      );
      g.restore();
    }
    if (m > 0) {
      g.save();
      g.globalAlpha *= m;
      txt("Why gyro correction lags", 26, 44, white, 31, "left", 660);
      txt(
        "0.2× speed · Each orange dot represents 10 samples",
        26,
        76,
        tint,
        19,
        "left",
        600,
      );
      g.restore();
    }

    // Wider right-side boxes (w=244 at m=0) so enlarged text never touches borders!
    const gX = 24,
      gY = mix(96, 118, m),
      gW = 242,
      gH = mix(62, 80, m);
    const iX = mix(290, 294, m),
      iY = mix(96, 118, m),
      iW = 242,
      iH = mix(62, 80, m);
    const eX = mix(290, 24, m),
      eY = mix(208, 255, m),
      eW = mix(204, 242, m),
      eH = mix(68, 78, m);
    const cX = mix(290, 24, m),
      cY = mix(418, 417, m),
      cW = mix(242, 512, m),
      cH = mix(76, 84, m);
    const rX = mix(18, 24, m),
      rY = mix(626, 567, m),
      rW = mix(234, 512, m),
      rH = mix(66, 74, m);
    const mX = mix(18, 24, m),
      mY = mix(738, 703, m),
      mW = mix(234, 512, m),
      mH = mix(56, 64, m);

    if (cascadeAlpha > 0.01) {
      const boxes=["navigator","position","velocity","attitude","rate"];
      const stages = [
        ["Navigator", "Target position", "Pos. setpoint"],
        ["Position ctrl", "Tracks position", "Vel. setpoint"],
        ["Velocity ctrl", "Acceleration", "Att. setpoint"],
        ["Attitude ctrl", "Tracks tilt", "Rate setpoint"],
      ];
      g.save();
      g.globalAlpha *= cascadeAlpha;
      for (let i = 0; i < 4; i++) {
        const y = 208 + i * 104;
        node(18,y,234,64,stages[i][0],stages[i][1],white,1,flow.light(boxes[i])||source(boxes[i+1]));
        const out=[[135,y+65],[135,i===3?rY-1:y+103]];
        rail(out,white,.75);
        route(out,boxes[i+1],tint);
        txt(stages[i][2], 146, y + 90, faint, 15, "left", 540);
      }
      const busX = 270;
      path([[eX, 241], [busX, 241], [busX, 550]], tint, 2.4);
      for (const y of [342, 446, 550])
        rail(
          [
            [busX, y],
            [253, y],
          ],
          tint,
          0.75,
        );
      route([[eX,241],[busX,241],[busX,550],[253,550]],"state",tint);
      txt("State",busX,198,tint,14,"center",600);
      g.restore();
    }

    g.save();
    g.globalAlpha *= sideAlpha;
    rect(14, mix(88, 102, m), 532, mix(78, 112, m), P.cardCyan);
    node(
      gX,
      gY,
      gW,
      gH,
      m > 0.5 ? "GPS · 10 Hz" : "GPS",
      slow ? ticks.gps + " fixes" : "5–10 Hz position",
      tint,
      1,
      source("gps"),
    );
    node(
      iX,
      iY,
      iW,
      iH,
      m > 0.5 ? "Gyro · 200 Hz" : "IMU (gyro)",
      slow ? ticks.gyro + " samples" : "200 Hz angular rate",
      gold,
      1,
      Math.max(source("imu"),source("sample")),
    );

    const gpsRoute = [
      [gX + 120, gY + gH + 1],
      [gX + 120, mix(178, 226, m)],
      [eX + 56, mix(178, 226, m)],
      [eX + 56, eY - 1],
    ];
    const imuEkfRoute = [
      [iX + 68, iY + iH + 1],
      [iX + 68, mix(192, 226, m)],
      [eX + eW - 56, mix(192, 226, m)],
      [eX + eW - 56, eY - 1],
    ];
    rail(gpsRoute, tint, 0.82);
    rail(imuEkfRoute, gold, 0.72);
    route(gpsRoute,"gps",tint);
    route(imuEkfRoute,"imu",gold);

    // Clean box title + subtitle that NEVER touch box borders
    node(
      eX,
      eY,
      eW,
      eH,
      "Sensor fusion",
      slow ? ticks.bias + (ticks.bias === 1 ? " bias update" : " bias updates") : "EKF · gyro bias",
      tint,
      1,
      flow.light("fusion"),
    );

    const fastTop = [
      [mix(516, 456, m), iY + iH + 1],
      [mix(516, 456, m), mix(396, 356, m)],
      [cX + cW - 58, mix(396, 356, m)],
      [cX + cW - 58, cY - 1],
    ];
    rail(fastTop, gold, 0.9);
    route(fastTop,"sample",gold);
    if (m > .5) txt("200 Hz",mix(516,456,m)-12,312,gold,18,"right",640);

    const biasLine = [
      [mix(368, 146, m), eY + eH + 1],
      [mix(368, 146, m), cY - 1],
    ];
    rail(biasLine, tint, 0.9);
    route(biasLine,"estimate",tint);
    if (m>.5) txt(slow && flow.light("correction") > 0 ? "New estimate" : "Bias update · ~1 Hz",160,376,tint,18,"left",640);
    else txt("Est. bias",376,348,tint,16,"left",580);

    node(
      cX,
      cY,
      cW,
      cH,
      "Corrected gyro",
      slow ? "Each sample uses the latest estimate" : "Measured − Est. bias",
      tint,
      1,
      flow.light("correction"),
    );
    g.restore();

    const cgOut =
      m > 0.92
        ? [
            [280, cY + cH + 1],
            [280, rY - 1],
          ]
        : [
            [mix(290, 280, m), mix(456, cY + cH + 1, m)],
            [mix(274, 280, m), mix(456, cY + cH + 1, m)],
            [mix(274, 280, m), mix(658, rY - 1, m)],
            [mix(253, 280, m), mix(658, rY - 1, m)],
          ];
    rail(cgOut, m > 0.5 ? pulseCol : rateBlend > 0.5 ? gold : white, sideAlpha);
    route(cgOut,"corrected",m>.5?pulseCol:gold);

    node(
      rX,
      rY,
      rW,
      rH,
      "Rate controller",
      m > 0.5 ? "Uses each new sample" : "Tracks target rate",
      m > 0.5 || rateBlend > 0.5 ? gold : white,
      1,
      flow.light("rate"),
    );

    const motLine = [
      [rX + rW / 2, rY + rH + 1],
      [mX + mW / 2, mY - 1],
    ];
    rail(motLine, m > 0.5 || rateBlend > 0.5 ? gold : white, 0.9);
    route(motLine,"motors",gold);
    txt(
      m > 0.5 ? "Immediate motor commands" : "Motor cmds",
      rX + rW / 2 + 14,
      (rY + rH + mY) / 2 + 6,
      m > 0.5 ? gold : faint,
      16,
      "left",
      600,
    );
    node(
      mX,
      mY,
      mW,
      mH,
      "Motors",
      m > 0.5 ? "Change thrust" : "Spin propellers",
      white,
      1,
      flow.light("motors"),
    );
    g.restore();
  }

  const cBlend = smooth((t - 28.5) / 0.8);
  if (cBlend < 1) drawHover(1 - cBlend);
  if (cBlend > 0) drawControllerAndGyro(cBlend);
}
