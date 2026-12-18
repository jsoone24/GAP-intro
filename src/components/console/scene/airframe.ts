// Low-poly airframes built in code (no downloaded models). Model frame: X = right, Y = up,
// Z = back (forward = -Z), metres at real size; the engine scales the group (UAV_SCALE).
//
// Layouts: PX4 quad X and ArduPilot quad + follow the motor order in meta.motors.note. Other
// ArduPilot frames are drawn as their class (arm count, coaxial pairs) with rotors driven in series
// order; that motor-to-arm assignment is not verified against the logs.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Episode } from "../../../lib/flight/episode";

export interface RotorSpec {
  /** Clockwise from forward, deg (seen from above). */
  angle: number;
  /** Distance from the centre, m. */
  r: number;
  /** Height of the rotor plane above the arm plane, m. */
  h: number;
  /** Propeller radius, m. */
  prop: number;
  /** Index into ep.motors. */
  motor: number;
  /** Spin sense: 1 counter-clockwise from above, -1 clockwise. */
  dir: 1 | -1;
}

export interface FrameSpec {
  kind: "multi" | "single" | "coax";
  /** Arm directions (deg) and length (m). */
  arms: { angle: number; r: number }[];
  rotors: RotorSpec[];
  /** Short description for the key, e.g. "quad X". */
  name: string;
}

const PX4_X = [45, 225, 315, 135]; // motors 1..4: front-right, rear-left, front-left, rear-right
const PX4_X_DIR: (1 | -1)[] = [1, 1, -1, -1];
const AP_PLUS = [90, 270, 0, 180]; // ArduPilot quad +: 1 right, 2 left, 3 front, 4 back
const AP_PLUS_DIR: (1 | -1)[] = [1, 1, -1, -1];

function even(n: number, start = 0): number[] {
  return Array.from({ length: n }, (_, i) => start + (360 * i) / n);
}

/** Frame layout from the episode's airframe and meta.motors. */
export function frameSpec(ep: Episode): FrameSpec {
  const meta = ep.meta.motors as { n?: number; note?: string } | undefined;
  const n = Math.max(1, ep.motors.length || meta?.n || 4);
  const note = (meta?.note ?? "").toLowerCase();
  const af = (ep.airframe ?? "").toLowerCase();
  const alt = (i: number): 1 | -1 => (i % 2 === 0 ? 1 : -1);

  if (n === 1 || af.includes("single")) {
    return {
      kind: "single",
      arms: [],
      rotors: [{ angle: 0, r: 0, h: 0.1, prop: 0.2, motor: 0, dir: 1 }],
      name: "single rotor",
    };
  }
  if (af.includes("coax") || n === 2) {
    return {
      kind: "coax",
      arms: [],
      rotors: [
        { angle: 0, r: 0, h: 0.13, prop: 0.2, motor: 0, dir: 1 },
        { angle: 0, r: 0, h: 0.07, prop: 0.2, motor: Math.min(1, n - 1), dir: -1 },
      ],
      name: "coaxial",
    };
  }
  if (n === 4 && (note.includes("quad x") || ep.platform.startsWith("px4") || ep.platform === "real")) {
    return {
      kind: "multi",
      arms: PX4_X.map((a) => ({ angle: a, r: 0.25 })),
      rotors: PX4_X.map((a, i) => ({ angle: a, r: 0.25, h: 0.045, prop: 0.127, motor: i, dir: PX4_X_DIR[i] })),
      name: "quad X",
    };
  }
  if (n === 4) {
    return {
      kind: "multi",
      arms: AP_PLUS.map((a) => ({ angle: a, r: 0.25 })),
      rotors: AP_PLUS.map((a, i) => ({ angle: a, r: 0.25, h: 0.045, prop: 0.127, motor: i, dir: AP_PLUS_DIR[i] })),
      name: "quad +",
    };
  }
  if (n === 3 || af.includes("tri")) {
    const angles = [60, 300, 180];
    return {
      kind: "multi",
      arms: angles.map((a) => ({ angle: a, r: 0.27 })),
      rotors: angles.slice(0, n).map((a, i) => ({ angle: a, r: 0.27, h: 0.045, prop: 0.13, motor: i, dir: alt(i) })),
      name: "tri",
    };
  }
  // Coaxial pairs on 3 (y6), 4 (octaquad) or 6 (dodeca-hexa) arms.
  const coaxArms = af.includes("y6") ? 3 : af.includes("octaquad") || af.includes("octa-quad") ? 4 : af.includes("dodeca") ? 6 : 0;
  if (coaxArms && n === coaxArms * 2) {
    const angles = coaxArms === 3 ? [60, 300, 180] : coaxArms === 4 ? [45, 135, 225, 315] : even(6);
    const r = coaxArms === 6 ? 0.3 : 0.27;
    const prop = coaxArms === 6 ? 0.12 : 0.13;
    const rotors: RotorSpec[] = [];
    angles.forEach((a, k) => {
      rotors.push({ angle: a, r, h: 0.05, prop, motor: 2 * k, dir: 1 });
      rotors.push({ angle: a, r, h: -0.035, prop, motor: 2 * k + 1, dir: -1 });
    });
    return { kind: "multi", arms: angles.map((a) => ({ angle: a, r })), rotors, name: `${coaxArms} arms, coaxial` };
  }
  // Flat multirotor: one rotor per arm.
  const r = n >= 8 ? 0.31 : 0.28;
  const prop = Math.min(0.127, r * Math.sin(Math.PI / n) * 0.92);
  const angles = even(n);
  return {
    kind: "multi",
    arms: angles.map((a) => ({ angle: a, r })),
    rotors: angles.map((a, i) => ({ angle: a, r, h: 0.045, prop, motor: i, dir: alt(i) })),
    name: `${n} rotors`,
  };
}

const D = Math.PI / 180;
const dirOf = (deg: number) => new THREE.Vector3(Math.sin(deg * D), 0, -Math.cos(deg * D));

/** Static body parts (everything except the spinning blades and the rotor discs), real size. */
function bodyGeometry(spec: FrameSpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, m: THREE.Matrix4) => {
    g.applyMatrix4(m);
    // mergeGeometries needs identical attribute sets
    g.deleteAttribute("uv");
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  const M = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s1 = new THREE.Vector3(1, 1, 1);

  if (spec.kind === "multi") {
    for (const height of [-0.014, 0.014]) {
      add(new THREE.CylinderGeometry(0.089, 0.089, 0.005, 8).rotateY(Math.PI / 8), M.makeTranslation(0, height, 0));
    }
    add(new THREE.BoxGeometry(0.069, 0.029, 0.087), M.makeTranslation(0, 0.031, 0));
    add(new THREE.BoxGeometry(0.06, 0.034, 0.145), M.makeTranslation(0, -0.033, 0));
    add(new THREE.ConeGeometry(0.03, 0.075, 3).rotateX(-Math.PI / 2), M.makeTranslation(0, 0.033, -0.079));
    for (const arm of spec.arms) {
      const axis = dirOf(arm.angle);
      const length = arm.r - 0.078;
      const tube = new THREE.CylinderGeometry(0.01, 0.01, length, 6).rotateX(Math.PI / 2);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -arm.angle * D);
      add(tube, M.compose(axis.clone().multiplyScalar(arm.r - length / 2), q, s1));
      add(new THREE.BoxGeometry(0.03, 0.024, 0.035), M.compose(axis.multiplyScalar(0.078), q, s1));
    }
    for (const rotor of spec.rotors) {
      const pos = dirOf(rotor.angle).multiplyScalar(rotor.r);
      const sign = Math.sign(rotor.h);
      const canHeight = Math.abs(rotor.h) - 0.018;
      add(new THREE.CylinderGeometry(0.018, 0.018, canHeight, 11), M.makeTranslation(pos.x, sign * canHeight / 2, pos.z));
      add(new THREE.CylinderGeometry(0.022, 0.022, 0.012, 11), M.makeTranslation(pos.x, rotor.h - sign * 0.012, pos.z));
      add(new THREE.CylinderGeometry(0.004, 0.004, 0.009, 4), M.makeTranslation(pos.x, rotor.h - sign * 0.003, pos.z));
    }
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) {
        const leg = new THREE.CylinderGeometry(0.006, 0.006, Math.hypot(0.118, 0.032), 6);
        leg.rotateZ(side * Math.atan2(0.032, 0.118));
        add(leg, M.makeTranslation(side * 0.069, -0.071, end * 0.05));
      }
      const skid = new THREE.CylinderGeometry(0.007, 0.007, 0.26, 6).rotateX(Math.PI / 2);
      add(skid, M.makeTranslation(side * 0.085, -0.13, 0));
    }
  } else {
    // Single / coaxial: upright fuselage, duct ring, four control fins.
    add(new THREE.CylinderGeometry(0.05, 0.06, 0.26, 10), M.makeTranslation(0, -0.06, 0));
    const ring = new THREE.TorusGeometry(0.22, 0.012, 6, 32);
    ring.rotateX(Math.PI / 2);
    add(ring, M.makeTranslation(0, spec.rotors[0].h - 0.02, 0));
    for (let k = 0; k < 4; k++) {
      const a = k * 90;
      const d = dirOf(a);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a * D);
      add(new THREE.BoxGeometry(0.008, 0.11, 0.13), M.compose(d.multiplyScalar(0.11).setY(-0.15), q, s1));
      add(new THREE.BoxGeometry(0.008, 0.008, 0.17), M.compose(dirOf(a).multiplyScalar(0.135).setY(spec.rotors[0].h - 0.02), q, s1));
    }
    const nose = new THREE.ConeGeometry(0.025, 0.06, 3);
    nose.rotateX(-Math.PI / 2);
    add(nose, M.makeTranslation(0, 0.05, -0.07));
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  merged.computeVertexNormals();
  return merged;
}

function outlineGeometry(spec: FrameSpec): THREE.BufferGeometry {
  if (spec.kind !== "multi") return bodyGeometry(spec);
  const parts: THREE.BufferGeometry[] = [new THREE.BoxGeometry(0.14, 0.034, 0.16)];
  for (const arm of spec.arms) {
    const length = arm.r - 0.07;
    parts.push(new THREE.BoxGeometry(0.02, 0.018, length).translate(0, 0, -arm.r + length / 2).rotateY(-arm.angle * D));
  }
  for (const rotor of spec.rotors) {
    const pos = dirOf(rotor.angle).multiplyScalar(rotor.r);
    parts.push(new THREE.CylinderGeometry(0.021, 0.021, Math.abs(rotor.h), 8).translate(pos.x, rotor.h / 2, pos.z));
  }
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      parts.push(new THREE.BoxGeometry(0.01, 0.122, 0.01).rotateZ(side * 0.265).translate(side * 0.069, -0.071, end * 0.05));
    }
    parts.push(new THREE.BoxGeometry(0.012, 0.012, 0.26).translate(side * 0.085, -0.13, 0));
  }
  const hull = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return hull;
}

function propGeometry(rotor: RotorSpec): THREE.BufferGeometry {
  const blade = new THREE.BoxGeometry(rotor.prop, 0.003, 0.025).translate(rotor.prop / 2, 0, 0);
  const positions = blade.attributes.position;
  for (let index = 0; index < positions.count; index++) {
    if (positions.getX(index) > 0) positions.setZ(index, positions.getZ(index) * 0.48);
  }
  blade.rotateX(rotor.dir * 8 * D);
  const opposite = blade.clone().rotateY(Math.PI);
  const hub = new THREE.CylinderGeometry(0.011, 0.011, 0.014, 8);
  const prop = mergeGeometries([blade, opposite, hub]);
  blade.dispose();
  opposite.dispose();
  hub.dispose();
  return prop;
}

export interface AirframeColors {
  ink: string;
  disc: string;
}

export interface Airframe {
  group: THREE.Group;
  spec: FrameSpec;
  /** Set each rotor's blade angle (rad), in spec.rotors order. */
  setRotorAngles(angles: ArrayLike<number>): void;
  setRotorThrust?(levels: ArrayLike<number>): void;
  setColors(c: { solid: string; bg: string }): void;
  /** Ghost only: fade the whole airframe (0..1). */
  setOpacity(f: number): void;
  dispose(): void;
}

/**
 * The true airframe: solid ink, flat-shaded, rotor discs as faint fills with spinning blades.
 * The ghost: the same body as an outline only, rotor discs as rings, no blades.
 */
export function createAirframe(spec: FrameSpec, style: "solid" | "ghost"): Airframe {
  const group = new THREE.Group();
  const body = style === "solid" ? bodyGeometry(spec) : outlineGeometry(spec);
  const disposables: { dispose(): void }[] = [body];
  const blades: THREE.Object3D[] = [];

  let solidMat: THREE.MeshLambertMaterial | null = null;
  let edgeMat: THREE.LineBasicMaterial | null = null;
  const discs: THREE.MeshBasicMaterial[] = [];
  let ringMat: THREE.LineBasicMaterial | null = null;

  if (style === "solid") {
    // Quad: 798 body + 4 × (56 prop + 40 disc) = 1,182 triangles.
    // Pulled slightly toward the camera so a coinciding ghost (before the attack) stays behind it.
    solidMat = new THREE.MeshLambertMaterial({ color: 0x000000, flatShading: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
    const mesh = new THREE.Mesh(body, solidMat);
    mesh.renderOrder = 2;
    group.add(mesh);
    const discMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide });
    const bladeMat = solidMat;
    disposables.push(solidMat, discMat);
    for (const r of spec.rotors) {
      const p = dirOf(r.angle).multiplyScalar(r.r);
      const disc = new THREE.CircleGeometry(r.prop, 40);
      disc.rotateX(-Math.PI / 2);
      const material = discMat.clone();
      discs.push(material);
      const dm = new THREE.Mesh(disc, material);
      dm.position.set(p.x, r.h + (r.h >= 0 ? 0.004 : -0.004), p.z);
      dm.renderOrder = 3;
      group.add(dm);
      disposables.push(disc, material);
      const blade = spec.kind === "multi" ? propGeometry(r) : new THREE.BoxGeometry(r.prop * 1.94, 0.005, 0.024);
      const bm = new THREE.Mesh(blade, bladeMat);
      const pivot = new THREE.Group();
      pivot.position.set(p.x, spec.kind === "multi" ? r.h : r.h + Math.sign(r.h) * 0.008, p.z);
      pivot.add(bm);
      group.add(pivot);
      blades.push(pivot);
      disposables.push(blade);
    }
  } else {
    // Outline only (no body fill), so a ghost over the true airframe never merges into one shape.
    edgeMat = new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.9, depthWrite: false, fog: false });
    ringMat = new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.85, depthWrite: false, fog: false });
    const edges = new THREE.EdgesGeometry(body, 25);
    const lines = new THREE.LineSegments(edges, edgeMat);
    lines.renderOrder = 5;
    group.add(lines);
    disposables.push(edgeMat, ringMat, edges);
    for (const r of spec.rotors) {
      const p = dirOf(r.angle).multiplyScalar(r.r);
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k < 48; k++) {
        const a = (k / 48) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r.prop, 0, Math.sin(a) * r.prop));
      }
      const rg = new THREE.BufferGeometry().setFromPoints(pts);
      const loop = new THREE.LineLoop(rg, ringMat);
      loop.position.set(p.x, r.h, p.z);
      loop.renderOrder = 5;
      group.add(loop);
      disposables.push(rg);
    }
  }

  return {
    group,
    spec,
    setRotorAngles(angles) {
      for (let i = 0; i < blades.length; i++) blades[i].rotation.y = angles[i] ?? 0;
    },
    setRotorThrust(levels) {
      for (let index = 0; index < discs.length; index++) {
        discs[index].opacity = 0.08 + 0.1 * (levels[index] ?? 0.5);
      }
    },
    setColors({ solid }) {
      solidMat?.color.set(solid);
      for (const disc of discs) disc.color.set(solid);
      edgeMat?.color.set(solid);
      ringMat?.color.set(solid);
    },
    setOpacity(f) {
      const k = Math.min(Math.max(f, 0), 1);
      if (edgeMat) edgeMat.opacity = 0.9 * k;
      if (ringMat) ringMat.opacity = 0.85 * k;
      group.visible = k > 0.01;
    },
    dispose() {
      for (const d of disposables) d.dispose();
      group.clear();
    },
  };
}
