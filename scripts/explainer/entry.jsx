import { heldTime } from "./sample";
import { survey } from "./study";
import { finish } from "./finish.mjs";
import { palette } from "./theme";
import { createRoot } from "react-dom/client";
import { installPresentation } from "../../src/components/console/scene/presentation";
import FlightConsole from "../../src/components/console/FlightConsole.tsx";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
const $ = (s) => document.querySelector(s);
async function loadCraft() {
  const loader = new GLTFLoader();
  if ("DecompressionStream" in window) {
    try {
      const response = await fetch("studio.glb.gz");
      if (!response.ok || !response.body) throw new Error("Model unavailable");
      // Some static hosts already decode .gz responses.
      const data = await response.blob();
      const magic = new Uint8Array(await data.slice(0,2).arrayBuffer());
      const bytes = magic[0]===31 && magic[1]===139
        ? await new Response(data.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()
        : await data.arrayBuffer();
      return await loader.parseAsync(bytes,"");
    } catch {
      // An older preview or host may only have the uncompressed asset.
    }
  }
  return loader.loadAsync("studio.glb");
}
const model = loadCraft().catch(() => null);
const styleCraft = async (e) => {
  const w = e.world,
    asset = await model;
  if (!asset || !w || w !== e.world) return;
  const body = asset.scene.clone(true),
    rotors = [];
  w.uav.group.children.forEach((c) => (c.visible = false));
  body.scale.setScalar(0.116);
  body.traverse((o) => {
    if (o.name.startsWith("Propeller")) rotors.push(o);
    if (o.material) {
      o.material = o.material.clone();
      o.material.metalness *= 0.52;
      if (o.material.name.includes("Carbon")) o.material.color.set("#242932");
      o.material.side = 2;
    }
  });
  w.uav.group.add(body);
  e.scene.userData.spin = (t) =>
    rotors.forEach(
      (r, i) => (r.rotation.y = (i < 2 || (i >= 4 && i < 6) ? 1 : -1) * t * 26),
    );
  const ghost = body.clone(true);
  // A single unlit tint keeps the belief distinct from the lit carbon frame.
  const ghostTint = new T.MeshBasicMaterial({
    color: "#1aabff", transparent:true, opacity:0, depthWrite:false, toneMapped:false, fog:false
  });
  const beliefMeshes = [];
  ghost.traverse((n) => {
    if (n.isMesh) {
      const replay = n.material.clone();
      Object.assign(replay,{transparent:true,opacity:.054,side:T.FrontSide,depthWrite:false,metalness:0});
      replay.color.set("#85dbff");
      replay.emissive.set("#5cadde");
      n.material = replay;
      beliefMeshes.push([n,replay]);
      n.renderOrder = 4;
      if (n.name.includes("Propeller")) n.visible = false;
    }
  });
  w.ghost.group.traverse((n) => {
    if (n.material) {
      n.material.depthTest = false;
      n.material.color.set("#92deff");
    }
  });
  w.ghost.group.add(ghost);
  const shutter = finish(body, e, rotors);
  const rim = new T.DirectionalLight(0xcbdfff, 2.65);
  rim.position.set(3, 5, -4);
  e.scene.add(rim);
  const ground = w.ground.material;
  ground.uniforms.uFocus = { value: 0 };
  ground.fragmentShader =
    "uniform float uFocus;\n" +
    ground.fragmentShader
      .replace("texture2D(uMap, uv)", "texture2D(uMap, uv, 3.6*uFocus)")
      .replace(
        "col = c * uTint;",
        "col = mix(c * uTint, vec3(.003,.003,.005), .73*uFocus);",
      );
  ground.needsUpdate = true;
  const haze = new T.Color(palette().haze);
  e.scene.background = haze;
  ground.uniforms.uEdge.value.copy(haze);
  // The Result replay stops at entry. Leave the post-entry log tail out of the preview.
  w.future.setCount(w.ep.t.findIndex(time => time >= heldTime) - w.k0);
  // Keep the line from cutting through the point sprites at the same depth.
  w.past.material.depthWrite = w.head.material.depthWrite = false;
  w.ticks.material.uniforms.uOutline.value = 1;
  w.ticks.material.uniforms.uSize.value = 11 * e.renderer.getPixelRatio();
  w.ticks.material.uniforms.uFutureAlpha.value = .72;
  w.past.material.linewidth = w.head.material.linewidth = 3;
  e.setTargetStyle({ ringWidth: 2.6, groundFill: 0.41 });
  e.requestRender();
  window.rigData = {
    e,
    body,
    ghost,
    ghostTint,
    beliefMeshes,
    rotors,
    shutter,
    lid:
      body.getObjectByName("Removable_cover") ||
      body.children[0].children.find((o) => o.name.includes("Removable")),
  };
  await e.pending;
  if (e.world === w) {
    e.requestRender();
    window.ready3D = true;
  }
};
const root = createRoot($("#original"));
import * as T from "three";
import { shots, timing, pos, fromPos } from "./shots";
import { attitudeAt, boardPhase, marker, gyroMarkers } from "./motion";

const V = T.Vector3;
import { draw } from "./diagram";
import { portraitFrame, phoneCaption } from "./portrait";
const portrait = matchMedia("(max-width:700px) and (min-height:490px)");
import { oneshotState } from "./bias";
const ctx = $("#ink").getContext("2d");
ctx.scale(2, 2);
const [keys, track, ep, oneshot] = await Promise.all(
  [
    "keys.json",
    "track.json",
    "../data/flight/px4-jmavsim-jmavsim-b270-0994.json",
    "oneshot.json",
  ].map((f) => fetch(f).then((r) => r.json())),
);
const clamp = (v) => Math.max(0, Math.min(1, v)),
  smooth = (v) => clamp(v) ** 2 * (3 - 2 * clamp(v)),
  mix = (a, b, u) => a + (b - a) * u;

function tag(s, x, y, c) {
  const P = palette(),
    col = c ?? P.ink;
  ctx.font = portrait.matches ? "600 40px system-ui" : "540 26px system-ui";
  let r = ctx.measureText(s).width / 2 + 17;
  ctx.fillStyle = P.tagBg;
  ctx.beginPath();
  const half=portrait.matches ? 34 : 24;
  if(portrait.matches) x=Math.max(r+6,Math.min(1034-r,x));
  ctx.roundRect(x - r, y - half, 2 * r, 2*half, 2);
  ctx.fill();
  ctx.strokeStyle = P.border;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.fillStyle = col;
  ctx.fillText(s, x, y + (portrait.matches?13:8));
}
function line(pts, c, w = 2.8) {
  ctx.beginPath();
  for (const [x, y] of pts) ctx.lineTo(x, y);
  ctx.strokeStyle = c;
  ctx.lineWidth = w;
  ctx.stroke();
}
function dot(p, c, r = 6) {
  ctx.fillStyle = c;
  ctx.beginPath();
  ctx.arc(...p, r, 0, Math.PI * 2);
  ctx.fill();
}
function pin(p, x, y, s, c) {
  const P = palette(),
    col = c ?? P.ink;
  line([p, [x, y]], P.strokeHalo, 6);
  line([p, [x, y]], col);
  dot(p, P.strokeHalo, 11);
  dot(p, col);
  tag(s, x, y, col);
}
function filmTime(t) {
  return t < 8.2
    ? Math.min(heldTime, 40 + t)
    : t < 14
      ? heldTime - (heldTime + 3) * smooth((t - 8.2) / 5.8)
      : t < 106
        ? -3
        : t - 109;
}
const seq = [
  [14, 0],
  [21, 7],
  [29, 17],
  [32, 21],
  [36, 23],
  [41, 25],
  [44, 27],
  [50, 35],
  [55, 35],
  [61, 39],
  [67, 42],
  [73, 46],
  [106, 60],
];
function frame(t) {
  for (let i = 1; i < seq.length; i++) {
    let [a, b] = seq[i - 1],
      [c, d] = seq[i];
    if (t > c) continue;
    const v = 30 * mix(b, d, clamp((t - a) / (c - a))),
      j = Math.floor(v);
    return keys[j].map((u, i) => mix(u, keys[Math.min(j + 1, 1800)][i], v - j));
  }
  return keys.at(-1);
}
const startAt = (hash) =>
  ({
    "#replay": -43,
    "#bias": 50,
    "#training": 78,
    "#gap": 73,
    "#evaluation": 90,
    "#bridge": 73,
    "#pixhawk": 29,
    "#hover": 14,
    "#drift": 55,
    "#gyro": 40,
  })[hash] ?? -43;
let t = startAt(location.hash),
  playing = !matchMedia("(prefers-reduced-motion:reduce)").matches,
  rate = 1,
  previous = -1,
  last = 0;

addEventListener("gap-theme-change", () => {
  previous = -1;
  last=0;
  if (window.rigData?.e?.world) {
    const P = palette(),
      h = new T.Color(P.haze);
    window.rigData.e.scene.background = h;
    window.rigData.e.world.ground.material.uniforms.uEdge.value.copy(h);
  }
});

const flightColour = "#77b9eb";
const direct = (e) => {
  if (!window.rigData || window.rigData.e !== e) return;
  const P = palette();
  const mint = P.ink,
    blue = P.belief,
    ref = P.muted,
    pink = P.pink,
    cyan = P.cyan,
    gold = P.gold,
    white = P.ink;
  const { body, lid, rotors } = window.rigData,
    w = e.world,
    dr = w.uav.group,
    gh = w.ghost.group,
    cam = e.camera;
  window.rigData.shutter(1 - smooth((t - 14) / 6) * (1 - smooth((t - 97) / 8)));
  const art = t >= 14 && t < 106,
    k = smooth((t - 14) / 4) * (1 - smooth((t - 100) / 6)),
    a = frame(t);
  if (w.ground.material.uniforms.uFocus)
    w.ground.material.uniforms.uFocus.value = k;
  const center = dr.position.clone(),
    f = filmTime(t),
    re = t >= 8.2 && t < 14;
  // Draw the plots in the same animation frame as the aircraft and its overlay.
  // requestRender queues the next frame, which matters when drift is sped up.
  if (portrait.matches) portraitFrame(t, f, track, oneshot);
  else draw(t, track, f, ep, oneshot);
  const v = new V(-0.52, 0.59, 1).normalize(),
    angle = (1 - smooth((f - 18) / 15)) * 1.04;
  v.applyAxisAngle(new V(0, 1, 0), -angle);
  const far = re ? Math.sin((Math.PI * (t - 8.2)) / 5.8) ** 2 : 0,
    r = 28 + 13 * smooth((f - 10) / 17) - 16 * smooth((f - 34) / 12) + 98 * far;
  let eye = center.clone().addScaledVector(v, r);
  eye.y += far * 67;
  const aim = center
    .clone()
    .lerp(new V(0, center.y, 0), mix(0.026, 0.25, smooth((f - 16) / 14)));
  aim.y += r * 0.05;
  if (re) aim.x += far * (-110 - center.x) * 0.18;
  const basePoint = center.clone();
  if (art) {
    const base = new T.Quaternion().setFromAxisAngle(new V(0, 1, 0), -0.77);
    // Continuous lock across Bias (t=50..55) and Drift (t=55..73): no jump at t=55!
    const lock = smooth((t - 46) / 4) * (1 - smooth((t - 73) / 5));
    const level = 1 - lock;
    // The first 125 ms illustrate the direction of rotation with exaggerated tilt.
    // Bias (t=50..55, 0.01x): dataT in [-0.020, +0.125] s
    //   - Spike [0..0.025]: Ghost tilts LEFT (+12 deg), Actual stays level (0 deg)
    //   - Counteract [0.025..0.065]: Ghost straightens (+12 -> 0 deg), Actual tilts RIGHT (0 -> -12 deg)
    //   - Drift (t=55..73): seamlessly blends from -12 deg into real roll_gt_deg (-38.6 deg -> ~0 deg)
    const att = attitudeAt(t);
    const ost = oneshotState(t, oneshot);
    const useReal = t >= 50 && t < 73;
    let realRollRad = (-att.angle * Math.PI) / 180;
    if (useReal) {
      if (t < 55) {
        const dt = ost.dataT;
        const uCounter = dt <= 0.025 ? 0 : smooth((dt - 0.025) / 0.04);
        realRollRad = (-(-12.0 * uCounter) * Math.PI) / 180; // negative roll = tilts RIGHT in front view
      } else {
        const blend = smooth((t - 55.0) / 0.8);
        const clampedGt = Math.max(-42, Math.min(28, ost.roll_gt_deg));
        const deg = mix(-12.0, clampedGt, blend);
        realRollRad = (-deg * Math.PI) / 180;
      }
    }
    const illustratedRoll = realRollRad;
    const gapMotion = smooth((t - 74) / 0.6) * (1 - smooth((t - 77.5) / 0.5));
    const gapRoll = Math.sin((t - 74) * 2.2) * 0.14 * gapMotion;
    const gapPitch = Math.cos((t - 74) * 1.7) * 0.08 * gapMotion;
    const local = new T.Quaternion().setFromEuler(
      new T.Euler(
        a[9] * level + gapPitch,
        a[11] * level,
        -mix(a[10], illustratedRoll, lock) + gapRoll,
        "YZX",
      ),
    );
    const trial = smooth((t - 79) / 5) * (1 - smooth((t - 96) / 4));
    const offset3d = new V(
      a[6] * 2.8 +
        trial * 1.1 * Math.sin((t - 81) * 0.65) +
        Math.sin((t - 74) * 1.4) * 0.6 * gapMotion,
      a[8] + trial * 0.18 * Math.sin(t),
      -a[7],
    ).applyQuaternion(base);
    local.multiply(
      new T.Quaternion().setFromAxisAngle(
        new V(0, 0, 1),
        trial * 0.13 * Math.sin((t - 79) * 0.65),
      ),
    );
    dr.quaternion.slerp(base.clone().multiply(local), k);
    dr.position.addScaledVector(offset3d, k);
    const scale = mix(0.81, 0.95, smooth((a[2] - 1) / 5));
    const look = new V(a[3], a[5], -a[4]).applyQuaternion(base).add(center);
    const close = new V(a[0], a[2], -a[1])
      .applyQuaternion(base)
      .multiplyScalar(scale)
      .add(center);
    const follow = new V(0.46 * offset3d.x, 0, 0.46 * offset3d.z);
    const frozen = new V(0, 2.8, 11.75)
      .applyQuaternion(base)
      .add(center)
      .add(follow);
    close.lerp(frozen, lock);
    look.lerp(center.clone().add(follow), lock);
    const relative = eye.clone().sub(aim),
      target = close.clone().sub(look);
    const dist = Math.exp(
      mix(Math.log(relative.length()), Math.log(target.length()), k),
    );
    aim.lerp(look, k);
    eye
      .copy(aim)
      .addScaledVector(
        relative.normalize().lerp(target.normalize(), k).normalize(),
        dist,
      );
    lid.position.set(a[12], a[14], -a[13]);
    const motion = pos(t) - 22;
    const ang = mix(
      a[15],
      keys[25 * 30][15] + (motion - 40) * 2.6,
      smooth((t - 38) / 5),
    );
    rotors.forEach((o, i) => (o.rotation.y = (ang + 1) * (-1) ** (i >> 1)));

    // The ghost illustrates apparent rotation before blending into the recorded roll.
    gh.position.copy(dr.position);
    const ostG = oneshotState(t, oneshot);
    let fakeTilt = 0;
    if (t >= 50 && t < 55) {
      const dt = ostG.dataT;
      const uSpike = dt <= 0 ? 0 : smooth(dt / 0.022);
      const uCounter = dt <= 0.025 ? 0 : smooth((dt - 0.025) / 0.04);
      const ghostDeg = 12.0 * uSpike * (1 - uCounter);
      fakeTilt = (ghostDeg * Math.PI) / 180; // +Z rotation = counterclockwise = tilts LEFT in front view
    } else if (t >= 55 && t < 73) {
      fakeTilt =
        (Math.max(-25, Math.min(35, ostG.roll_est_deg)) * Math.PI) / 180;
    }
    gh.quaternion.copy(
      base
        .clone()
        .multiply(
          new T.Quaternion().setFromAxisAngle(new V(0, 0, 1), fakeTilt),
        ),
    );
  } else lid.position.set(0, 0, 0);

  const ghostFade = smooth((t-50.6)/.3)*(1-smooth((t-67.5)/1.8));
  // The cutaway already draws a translucent body and projected rotor rings.
  // Keep the wireframe subtle so the overlapping real motors remain visible.
  w.ghost.setOpacity(art ? .29 * ghostFade : .69);
  const tint = window.rigData.ghostTint;
  tint.opacity = .20*ghostFade;
  if (window.rigData.cutaway !== art) {
    for(const [mesh,replay] of window.rigData.beliefMeshes)mesh.material=art?tint:replay;
    window.rigData.cutaway=art;
  }
  gh.visible = art ? ghostFade > .01 : !re && e.ghostOpacity > .03;
  w.link.line.visible = !art && !re && e.ghostOpacity > 0.03;
  w.target.mat.uniforms.uWall.value = 1;
  w.target.mat.uniforms.uFill.value = 0.15;
  w.target.ringMat.linewidth = 3.1;
  w.drop.line.visible = !art;
  const result = t < 14;
  w.future.line.visible = result && f < heldTime;
  w.ticks.points.visible = result;
  if (result) {
    // These marks sit on the same aerial photo in both themes.
    w.future.material.color.set("#aeb5be");
    w.future.material.linewidth = 2.4;
    const markers = w.ticks.material.uniforms;
    markers.uPast.value.set("#ff7f0e");
    markers.uFuture.value.set("#d3d8df");
  }
  w.target.group.visible = !art || k < 0.55;
  const wide = portrait.matches ? 0 : smooth((t - 72.4) / 0.8) * (1 - smooth((t - 77.6) / 0.8));
  if (wide > 0.001)
    cam.setViewOffset(1040, 820, Math.round(260 * wide), 0, 1040, 820);
  else cam.clearViewOffset();
  cam.position.copy(eye);
  cam.near = 0.08;
  cam.fov = mix(39, 31, k);
  cam.lookAt(aim);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
  ctx.clearRect(0, 0, 1040, 820);
  const screen = (v) => {
    let a = v.clone().project(cam);
    return [(1 + a.x) * 520, (1 - a.y) * 410];
  };
  // WebGL LineLoop is only one device pixel. Project each existing rotor
  // circle into the 2× overlay, preserving the actual pose and camera.
  if (art && gh.visible) {
    gh.updateWorldMatrix(true,true);
    ctx.save();
    ctx.globalAlpha = .32 * ghostFade;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    const centre = screen(gh.getWorldPosition(new V()));
    const v = new V();
    for (const ring of gh.children) {
      if (!ring.isLineLoop) continue;
      const hub = screen(ring.getWorldPosition(v));
      ctx.moveTo(...centre);
      ctx.lineTo(...hub);
      const attr=ring.geometry.attributes.position;
      for (let i=0;i<attr.count;i++) {
        const pt=screen(v.fromBufferAttribute(attr,i).applyMatrix4(ring.matrixWorld));
        if(i===0)ctx.moveTo(...pt);else ctx.lineTo(...pt);
      }
      ctx.closePath();
    }
    ctx.strokeStyle="rgba(3,26,61,.45)";
    ctx.lineWidth=3.5;
    ctx.stroke();
    ctx.strokeStyle="#49d4ff";
    ctx.lineWidth=2;
    ctx.stroke();
    ctx.restore();
  }
  survey(ctx, t, portrait.matches);
  const point = (x, y, z) => screen(body.localToWorld(new V(x, z, -y)));
  const hub = point(0, -0.1, 0.54),
    gp = point(-0.29, 0.52, 1.28),
    imuPt = point(0.117, 0.127, 0.418),
    motor = point(1.556, -1.556, 0.35);
  function signal(pts, color, v) {
    line(pts, P.bg, 6);
    line(pts, color, 2.5);
    if(v<0)return;
    let u = (v % 1) * (pts.length - 1),
      i = Math.floor(u);
    const moving = pts[i].map((n, j) => mix(n, pts[i + 1][j], u - i));
    dot(moving, color + "4a", 14);
    dot(moving, color, 6);
  }
  const board = boardPhase(t);
  if (t >= 19 && t < 29) {
    pin(gp, 150, 96, "GPS", cyan);
    pin(hub, 790, 96, "Flight controller", white);
    pin(imuPt, 830, 260, "IMU (gyro)", gold);
    pin(motor, 840, 695, "Motor", white);
    signal([gp, hub], cyan, board.gps);
    signal([imuPt, hub], gold, board.gyro);
    signal([hub, motor], white, board.motor);
  }
  if (t >= 29 && t < 50) {
    ctx.save();
    ctx.globalAlpha = 1 - smooth((t - 49.3) / 0.7);
    const input = point(-0.116, 0.13, 0.418),
      imu = imuPt,
      cpu = point(0, -0.12, 0.421);
    const start = [Math.max(88, Math.min(910, gp[0])), Math.max(15, gp[1])];
    if (t < 36) {
      pin(input, 168, 156, "GPS", cyan);
      if (t < 32) signal([start, input], cyan, board.input);
      signal([input, point(-0.115, -0.012, 0.427), cpu], cyan, board.gps);
      if (t >= 30) {
        pin(imu, 860, 163, "IMU (gyro)", gold);
        signal([imu, point(0.115, -0.012, 0.427), cpu], gold, board.gyro);
      }
      pin(cpu, 521, 710, "Processor", white);
    } else {
      pin(imu, 850, 344, "IMU (gyro)", gold);
      pin(cpu, 515, 697, "Processor", white);
      const route = [imu, point(0.115, -0.012, 0.427), cpu];
      line(route, P.bg, 6);
      line(route, gold, 2.5);
      const length = route
        .slice(1)
        .reduce(
          (d, p, i) => d + Math.hypot(p[0] - route[i][0], p[1] - route[i][1]),
          0,
        );
      const travel =
        t < 40 ? 0.45 : Math.max(0.08, Math.min(0.25, length / 820));
      gyroMarkers(t, 0, travel, (u, i) =>
        marker(
          ctx,
          route,
          u,
          gold,
          i === null ? 9 : Math.min(6, length / 15),
          6,
        ),
      );
    }
    ctx.restore();
  }
  if (portrait.matches && t >= 50 && t < 73) {
    tag("Actual", 215, 112, mint);
    tag("Autopilot estimate", 751, 112, blue);
    return;
  }
  if (t >= 50 && t < 73) {
    // Legend: blue ghost = Autopilot's belief, solid 3D UAV = Ground truth
    ctx.save();
    ctx.fillStyle = P.tagBg;
    ctx.beginPath();
    ctx.roundRect(22, 22, 226, 74, 4);
    ctx.fill();
    ctx.strokeStyle = P.border;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    dot([44, 46], blue, 7);
    ctx.fillStyle = blue;
    ctx.font = "600 17px system-ui";
    ctx.textAlign = "left";
    ctx.fillText("Autopilot estimate", 62, 52);
    dot([44, 74], mint, 7);
    ctx.fillStyle = mint;
    ctx.font = "600 17px system-ui";
    ctx.fillText("Actual flight", 62, 80);
    ctx.restore();
  }
  if (t >= 50 && t < 55) {
    const ost = oneshotState(t, oneshot);
    const dt = ost.dataT;
    const cy = 410;
    ctx.save();
    ctx.setLineDash([8, 6]);
    line(
      [
        [110, cy],
        [930, cy],
      ],
      ref,
      2.5,
    );
    ctx.restore();
    tag(
      "Slow motion   ·   t = " +
        (dt >= 0 ? "+" : "−") +
        Math.abs(dt).toFixed(3) +
        " s",
      520,
      677,
      cyan,
    );
    if (dt >= 0.004 && dt < 0.04) {
      tag("Autopilot senses a roll", 290, 136, blue);
      tag("Drone nearly level", 765, 136, mint);
    } else if (dt >= 0.04) {
      tag("Sensed rate near zero", 290, 136, blue);
      tag("Drone rolls in response", 765, 136, mint);
    }
  }
  if (t >= 55 && t < 73) {
    const ost = oneshotState(t, oneshot);
    const mid = screen(dr.position),
      a1 = point(-2.6, 0, 0),
      a2 = point(2.6, 0, 0);
    ctx.save();
    ctx.setLineDash([8, 6]);
    line(
      [
        [110, mid[1]],
        [930, mid[1]],
      ],
      ref,
      2.5,
    );
    ctx.restore();
    line([a1, a2], mint, 4);
    if (t >= 56 && t < 66.5) {
      tag("Level reference", 225, 132, ref);
      tag("Actual flight", 810, 132, mint);
    }
    if (t < 66.5) {
      tag(
        "t = " +
          ost.dataT.toFixed(1) +
          " s    Roll  " +
          ost.roll_gt_deg.toFixed(1) +
          "°    Drift  " +
          ost.drift_y_m.toFixed(0) +
          " m",
        520,
        600,
        mint,
      );
      const start = screen(basePoint),
        stop = screen(dr.position);
      if (t > 56) {
        line(
          [
            [start[0], 695],
            [stop[0], 695],
          ],
          mint,
          4,
        );
        dot([start[0], 695], white, 7);
        dot([stop[0], 695], mint, 8);
        tag("Drift", start[0] - 64, 695, mint);
      }
    } else {
      tag(
        ost.dataT >= 60
          ? "Roll returns toward level"
          : "Static vs Dynamic bias",
        520,
        600,
        cyan,
      );
    }
  }
  if (!art) {
    const tick = Math.max(0, Math.min(track.dist.length - 1, (f + 10) * 10)),
      j = Math.floor(tick);
    const d = mix(
      track.dist[j],
      track.dist[Math.min(track.dist.length - 1, j + 1)],
      tick - j,
    );
    if (!re && !portrait.matches) tag(d.toFixed(1) + " m to target", 161, 61, mint);
    if (re) {
      let [x, y] = screen(center);
      ctx.beginPath();
      ctx.arc(x, y, 36, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(3,26,61,.85)";
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = flightColour;
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    if (!re) {
      const axis = new V(0, w.target.ring.position.y, 0);
      const q = screen(axis),
        right = new V().setFromMatrixColumn(cam.matrixWorld, 0);
      const edge = screen(axis.clone().addScaledVector(right, w.target.radius));
      const half = (q[0] + edge[0]) / 2;
      if (q[0] > 0 && q[0] < 1040 && q[1] > 0 && q[1] < 800) {
        line([q, edge], P.bg, 7);
        line([q, edge], pink, 3.5);
        dot(q, pink, 6);
        line(
          [
            [edge[0], edge[1] - 9],
            [edge[0], edge[1] + 9],
          ],
          pink,
          4,
        );
        const lx = Math.max(105, Math.min(935, half)),
          ly = q[1] < 100 ? q[1] + 54 : q[1] - 51;
        tag("r = 10 m", lx, ly, pink);
        const west = screen(
          axis.clone().addScaledVector(right, -w.target.radius),
        );
        const name = [Math.max(87, Math.min(911, west[0] - 92)), ly];
        line([west, name], P.bg, 6);
        line([west, name], pink, 2);
        dot(west, pink, 4);
        tag("Target", ...name, pink);
      }
      if (portrait.matches) {
        // One leader at a time keeps the flight and ghost readable over satellite imagery.
        const belief = gh.visible && pos(t)>=15 && pos(t)<20;
        const [x,y] = screen(belief ? gh.position : center);
        if (x>0 && x<1040 && y>0 && y<820) {
          const labelX = x<520 ? Math.min(x+222,875) : Math.max(165,x-222);
          pin([x,y],labelX,y<625 ? y+125 : y-125,belief?"Estimate":"Actual",belief?blue:white);
        }
        return;
      }
      const [dx, dy] = screen(center);
      pin(
        [dx + 12, dy - 7],
        Math.min(896, dx + 244),
        Math.min(697, dy + 101),
        "Actual flight",
        white,
      );
      if (gh.visible) {
        const h = screen(gh.position);
        if (h[0] > 0 && h[0] < 1040 && h[1] > 0 && h[1] < 790)
          pin(
            [h[0] - 15, h[1] + 6],
            Math.max(164, Math.min(832, h[0] - 225)),
            Math.min(713, h[1] + 118),
            "Autopilot estimate",
            blue,
          );
      }
      if (f >= heldTime) {
        tag("Target reached", 520, 61, pink);
      }
    }
  }
};
const duration = timing.at(-1)[1];
$("#bar").max = duration;
const chapters = [
  [-43, "Result"],
  [14, "Hover"],
  [29, "Controller"],
  [40, "Gyro"],
  [50, "Bias"],
  [55, "Drift"],
  [73, "GAP"],
  [78, "Training"],
  [90, "Evaluation"],
];
$("#nav").style.setProperty("--chapters", chapters.length);
const stamp = (v) =>
  [Math.floor(v / 60), Math.floor(v % 60)]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
for (const [at, name] of chapters) {
  let b = document.createElement("button");
  const sm = document.createElement("small"),
    span = document.createElement("span");
  sm.textContent = stamp(pos(at));
  sm.setAttribute("aria-hidden", "true");
  span.textContent = name;
  b.append(sm, span);
  if (at) {
    let tick = document.createElement("i");
    tick.style.left = (100 * pos(at)) / duration + "%";
    $("#ticks").append(tick);
  }
  b.onclick = () => {
    t = at;
    playing = true;
    last = 0;
  };
  $("#nav").append(b);
}
// Page through the chapter strip without seeking or interrupting playback.
const strip = $("#nav");
const earlier = $("#earlier"), later = $("#later");
function syncChapterButtons() {
  earlier.disabled = strip.scrollLeft <= 1;
  later.disabled = strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 1;
}
function scrollChapters(direction) {
  strip.scrollBy({ left: direction * (strip.clientWidth + 1) });
}
earlier.onclick = () => scrollChapters(-1);
later.onclick = () => scrollChapters(1);
strip.addEventListener("scroll", syncChapterButtons);
new ResizeObserver(syncChapterButtons).observe(strip);
function paint() {
  const P = palette();
  const i = shots.findLastIndex((q) => t >= q[0]);
  if (i !== previous) {
    previous = i;
    const copy = portrait.matches ? phoneCaption(shots[i]) : shots[i][1];
    const re =
      /corrected gyro reading|flight controller|bias estimate|gyro bias|bias|blue outline|autopilot’s estimate|critic|actor|GAP|GPS|10 m|target|EKF/gi;
    const parts = [];
    let lastIdx = 0;
    for (const m of copy.matchAll(re)) {
      if (m.index > lastIdx) parts.push(copy.slice(lastIdx, m.index));
      const em = document.createElement("em");
      em.textContent = m[0];
      em.style.color = /bias estimate|GPS|critic|EKF/i.test(m[0])
        ? P.cyan
        : /blue outline|autopilot’s estimate/i.test(m[0])
          ? P.belief
          : /10 m|target/i.test(m[0])
            ? P.pink
            : /bias|actor|GAP/i.test(m[0])
              ? P.gold
              : P.ink;
      parts.push(em);
      lastIdx = m.index + m[0].length;
    }
    if (lastIdx < copy.length) parts.push(copy.slice(lastIdx));
    $("#caption").replaceChildren(...(parts.length ? parts : [copy]));
    const nav=$("#nav");
    const index=chapters.findLastIndex(c=>t>=c[0]);
    Array.from(nav.children).forEach((button,i)=>{
      const isCurrent=i===index;
      if(button.classList.contains("active")===isCurrent)return;
      button.classList.toggle("active",isCurrent);
      if(isCurrent){
        button.setAttribute("aria-current","step");
        if(nav.scrollWidth>nav.clientWidth)
          nav.scrollLeft=button.offsetLeft-(nav.clientWidth-button.offsetWidth)/2;
      }else button.removeAttribute("aria-current");
    });
  }
  const f = filmTime(t);
  const creditEl = $("#credit");
  if (creditEl) creditEl.style.opacity = t >= 90 && t < 104.5 ? "0" : "1";
  document.documentElement.style.setProperty("--flow", -pos(t) * 0.7 + "s");
  window.filmClock.seek(f);
  window.rigData.e.requestRender();
  $("#rate").textContent = rate + "×";
  $("#play").textContent = playing ? "Ⅱ" : "▶";
  $("#play").setAttribute("aria-label", playing ? "Pause" : "Play");
  $("#bar").value = pos(t);
  $("#bar").setAttribute("aria-valuetext",stamp(pos(t))+" of "+stamp(duration));
  $("#bar").style.setProperty("--p", (100 * pos(t)) / duration + "%");
  $("#time").textContent = stamp(pos(t)) + " / " + stamp(duration);
}
let visible = true, scrubbing = false;
let inView = window === parent;
addEventListener("message", e=>{
  if(e.origin!==location.origin || e.source!==parent || e.data?.type!=="film-in-view") return;
  if(inView!==e.data.active) last=0;
  inView=e.data.active;
});
// A deliberate interaction takes precedence until the parent next changes playback focus.
function focusPlayer() {
  if(inView) return;
  inView=true;
  last=0;
  parent.postMessage({type:"film-focus"},location.origin);
}
for(const name of ["pointerdown","keydown","click"]) document.addEventListener(name,focusPlayer,true);
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  if (visible) last=0;
}).observe(document.querySelector("#app"));
addEventListener("resize", () => { previous=-1; last=0; });
$("#bar").addEventListener("pointerdown", () => { scrubbing=portrait.matches; });
for(const name of ["pointerup","pointercancel","blur"])
  addEventListener(name, () => { if(scrubbing){ scrubbing=false; last=0; } });
function tick(now) {
  if (last && !inView) {last=now;requestAnimationFrame(tick);return;}
  if (last && (!visible || scrubbing || document.hidden || (portrait.matches && now-last<31))) {
    if(!visible || scrubbing || document.hidden) last=now;
    requestAnimationFrame(tick);
    return;
  }
  if (!window.ready3D || !window.filmClock) {
    requestAnimationFrame(tick);
    return;
  }
  if (!last && !$("#loading").classList.contains("ready"))
    requestAnimationFrame(() =>
      requestAnimationFrame(() => $("#loading").classList.add("ready")),
    );
  if ((playing && !document.hidden) || !last) {
    if (last && playing)
      t = fromPos(
        (pos(t) + Math.min(0.5, Math.max(0, now - last) / 1000) * rate) %
          duration,
      );
    paint();
  }
  last = now;
  requestAnimationFrame(tick);
}
$("#play").onclick = () => {
  playing = !playing;
  last = 0;
};
$("#restart").onclick = () => {
  t = -43;
  playing = true;
  last = 0;
};
$("#bar").oninput = (e) => {
  t = fromPos(Number(e.target.value));
  last = 0;
  if (window.ready3D && window.filmClock) paint();
};
$("#rate").onclick = () => {
  rate = rate === 1 ? 2 : rate === 2 ? 0.5 : 1;
  last = 0;
};
$("#full").onclick = () => {
  if (document.fullscreenElement) return document.exitFullscreen();
  if (document.body.classList.contains("expanded")) {
    parent.postMessage({type:"expand-film"},location.origin);
    return;
  }
  const fallback = () => {
    if (parent !== window && portrait.matches) {
      parent.postMessage({type:"expand-film"}, location.origin);
    } else window.open(location.href, "_blank", "noopener");
  };
  if (document.fullscreenEnabled && document.documentElement.requestFullscreen)
    return document.documentElement.requestFullscreen().catch(fallback);
  fallback();
};
addEventListener("message", (e) => {
  if(e.source!==parent || e.origin!==location.origin || e.data?.type!=="film-expanded") return;
  document.body.classList.toggle("expanded",e.data.on);
  $("#full").setAttribute("aria-label", e.data.on ? "Exit full screen" : "Full screen");
  $("#full").textContent=e.data.on ? "×" : "⛶";
});
addEventListener("keydown", (e) => {
  if(e.key==="Escape" && document.body.classList.contains("expanded")) $("#full").click();
  if (e.code === "Space" && e.target.tagName !== "BUTTON") {
    e.preventDefault();
    $("#play").click();
  }
});
addEventListener("message", (e) => {
  if (
    e.source === parent &&
    [
      "replay",
      "start",
      "bias",
      "bridge",
      "gap",
      "training",
      "evaluation",
      "pixhawk",
      "hover",
      "gyro",
      "drift",
    ].includes(e.data)
  ) {
    t = startAt("#" + e.data);
    playing = true;
    last = 0;
  }
});
addEventListener("hashchange", () => {
  t = startAt(location.hash);
  last = 0;
  playing = true;
});
requestAnimationFrame(tick);

installPresentation({
  trailColor: flightColour,
  onClock(clock) {
    window.filmClock = clock;
  },
  onWorld: styleCraft,
  beforeRender: direct,
});
root.render(
  <FlightConsole
    episodes={["px4-jmavsim-jmavsim-b270-0994"]}
    autoplay={false}
    speed={1}
  />,
);
