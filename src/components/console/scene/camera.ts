// Camera rig: three presets (Follow, Top, Side) plus a user orbit on top.
// Every preset is a pure function of episode time: the followed point and the follow bearing come
// from tracks precomputed per episode (Gaussian-smoothed position; bearing from the target, low-
// passed and frozen near the target), so scrubbing back and forth gives the same picture. Only the
// user's orbit offset and the short preset transition carry state.
import * as THREE from "three";
import { indexAt, type Episode } from "../../../lib/flight/episode";
import { MOTION } from "../../../lib/gap/motion";

import type { View } from "./constants";
export type { View };

export interface RigTrack {
  t: Float64Array;
  /** Smoothed true position, world frame (X east, Y up, Z south). */
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  /** Follow bearing (rad, clockwise from north, unwrapped): where the camera sits, seen from the UAV. */
  az: Float32Array;
}

const D = Math.PI / 180;

/** Precompute the smoothed track and follow bearing for an episode. */
export function buildRigTrack(ep: Episode, sigmaS = 0.8, tauS = 2.2): RigTrack {
  const n = ep.t.length;
  const t = Float64Array.from(ep.t);
  const dt = n > 1 ? (t[n - 1] - t[0]) / (n - 1) : 0.1;
  const rad = Math.max(1, Math.round((3 * sigmaS) / dt));
  const kern: number[] = [];
  for (let k = -rad; k <= rad; k++) kern.push(Math.exp(-0.5 * ((k * dt) / sigmaS) ** 2));
  const smooth = (src: number[]) => {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      let w = 0;
      for (let k = -rad; k <= rad; k++) {
        const j = i + k;
        if (j < 0 || j >= n) continue;
        const kw = kern[k + rad];
        s += src[j] * kw;
        w += kw;
      }
      out[i] = s / w;
    }
    return out;
  };
  const ex = smooth(ep.true.x);
  const ny = smooth(ep.true.y);
  const al = smooth(ep.true.alt);
  const z = new Float32Array(n);
  for (let i = 0; i < n; i++) z[i] = -ny[i];

  // Bearing of the UAV seen from the target; weight ~0 near the target (direction undefined there).
  const raw = new Float32Array(n);
  const wt = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    raw[i] = Math.atan2(ex[i], ny[i]);
    const d = Math.hypot(ex[i], ny[i]);
    const s = Math.min(Math.max((d - 12) / 38, 0), 1);
    wt[i] = s * s * (3 - 2 * s);
  }
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  const alpha = 1 - Math.exp(-dt / tauS);
  const fwd = new Float32Array(n);
  // Start from the first well-defined bearing.
  let first = raw[0];
  for (let i = 0; i < n; i++) if (wt[i] > 0.5) { first = raw[i]; break; }
  let s = first;
  for (let i = 0; i < n; i++) {
    s += alpha * wt[i] * wrap(raw[i] - s);
    fwd[i] = s;
  }
  // Backward pass for zero phase lag.
  const az = new Float32Array(n);
  s = fwd[n - 1];
  for (let i = n - 1; i >= 0; i--) {
    s += alpha * wrap(fwd[i] - s);
    az[i] = s;
  }
  return { t, x: ex, y: al, z, az };
}

function sampleTrack(tr: RigTrack, tq: number, out: { x: number; y: number; z: number; az: number }) {
  const n = tr.t.length;
  const i = indexAt(tr.t, tq);
  const j = Math.min(i + 1, n - 1);
  const span = tr.t[j] - tr.t[i];
  const f = span > 0 ? Math.min(Math.max((tq - tr.t[i]) / span, 0), 1) : 0;
  out.x = tr.x[i] + (tr.x[j] - tr.x[i]) * f;
  out.y = tr.y[i] + (tr.y[j] - tr.y[i]) * f;
  out.z = tr.z[i] + (tr.z[j] - tr.z[i]) * f;
  out.az = tr.az[i] + (tr.az[j] - tr.az[i]) * f;
}

export interface RigParams {
  /** Point the camera looks at. */
  lx: number;
  ly: number;
  lz: number;
  /** Bearing (clockwise from north), elevation and distance of the camera from the followed point. */
  az: number;
  el: number;
  dist: number;
  /** Followed point (the camera orbits around it). */
  fx: number;
  fy: number;
  fz: number;
  /** Field-of-view factor on the engine's base field of view (top view: narrow, nearly orthographic). */
  fk: number;
}

/** Top view: a narrow field of view from far away, so the path at altitude registers over the
 *  ground under it and the target reads as two concentric rings rather than a leaning wall. */
const TOP_FOV_K = 0.3;
/** Distance factor that keeps the same ground span in view at the narrow field of view. */
const TOP_DIST_K = Math.tan((40 * Math.PI) / 360) / Math.tan((40 * TOP_FOV_K * Math.PI) / 360);

const smooth = (e0: number, e1: number, x: number) => {
  const k = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1);
  return k * k * (3 - 2 * k);
};

export interface RigScale {
  /** Follow distance (m) and the like scale with the drawn UAV size. */
  chase: number;
  side: number;
  top: number;
}

function ease(progress: number): number {
  if (progress <= 0 || progress >= 1) return Math.min(1, Math.max(0, progress));
  let low = 0;
  let high = 1;
  let param = progress;
  for (let step = 0; step < 24; step++) {
    const error = ((1.6 * param - 1.2) * param + 0.6) * param - progress;
    if (Math.abs(error) < 1e-8) break;
    if (error > 0) high = param;
    else low = param;
    const slope = (4.8 * param - 2.4) * param + 0.6;
    const next = param - error / slope;
    param = next > low && next < high ? next : (low + high) / 2;
  }
  return param * param * (3 - 2 * param);
}
const lerpAngle = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

export class CameraRig {
  view: View = "chase";
  /** User orbit on top of the preset. */
  dAz = 0;
  dEl = 0;
  zoom = 1;
  reduced = false;
  private track: RigTrack | null = null;
  private scale: RigScale = { chase: 30, side: 40, top: 150 };
  /** Narrow frames (phones): keep the UAV nearer the middle, clear of the controls and credits. */
  narrow = false;
  /**
   * Page console framing: the follow camera turns less off the target line and looks less far
   * down, so the target sits well inside the frame, below the control plates (offline video
   * renders keep the wider turn).
   */
  aim = false;
  /** Frame width / height and the engine's base vertical field of view (deg); set on resize. */
  aspect = 1.6;
  baseFov = 40;
  private from: RigParams | null = null;
  private transStart = 0;
  private transDur = 4 * MOTION.slow;
  private last: RigParams = { lx: 0, ly: 0, lz: 0, az: 0, el: 0.3, dist: 30, fx: 0, fy: 0, fz: 0, fk: 1 };
  private tmp = { x: 0, y: 0, z: 0, az: 0 };

  setTrack(track: RigTrack | null, scale: RigScale): void {
    this.track = track;
    this.scale = scale;
    this.from = null;
  }

  get animating(): boolean {
    return this.from !== null;
  }

  /** Switch preset; clears the user orbit. Eases unless reduced motion. */
  setView(view: View, now: number, instant = false): void {
    this.from = this.reduced || instant ? null : { ...this.last };
    this.transStart = now;
    this.view = view;
    this.dAz = 0;
    this.dEl = 0;
    this.zoom = 1;
  }

  orbit(dAz: number, dEl: number): void {
    this.from = null;
    this.dAz += dAz;
    this.dEl += dEl;
  }

  zoomBy(f: number): void {
    this.from = null;
    this.zoom = Math.min(4, Math.max(0.3, this.zoom * f));
  }

  /** Field-of-view factor of the current frame (1 except in and near the top view). */
  get fovK(): number {
    return this.cur.fk;
  }

  get orbited(): boolean {
    return this.dAz !== 0 || this.dEl !== 0 || this.zoom !== 1;
  }

  /** Preset parameters at episode time t (no user orbit, no transition). */
  preset(view: View, t: number, out: RigParams): RigParams {
    const tr = this.track;
    const p = this.tmp;
    if (tr) sampleTrack(tr, t, p);
    else {
      p.x = p.y = p.z = 0;
      p.az = 0;
    }
    out.fx = p.x;
    out.fy = p.y;
    out.fz = p.z;
    out.fk = 1;
    if (view === "chase") {
      // Behind the UAV as seen from the target, a little to the right, looking ahead past it.
      // Narrow frames turn less off the target line, so the target stays inside the frame.
      out.az = p.az + (this.aim ? (this.narrow ? 8 : 12) : this.narrow ? 16 : 28) * D;
      out.el = 21 * D;
      out.dist = this.scale.chase;
      const ah = -this.scale.chase * (this.narrow ? 0.25 : 0.9); // look-ahead along the camera's forward
      out.lx = p.x + Math.sin(out.az) * ah;
      // Look a little below the UAV, so the ground (not the fogged edge of the terrain) fills the
      // top of the frame.
      out.ly = p.y - this.scale.chase * (this.narrow ? 0.0 : this.aim ? 0.07 : 0.17);
      out.lz = p.z - Math.cos(out.az) * ah;
    } else if (view === "side") {
      // Broadside to the line from the target to the UAV, framing both at every distance: follow
      // their midpoint (the UAV itself once it is close) and back off until the separation fits
      // across the frame with a margin. Close to the target this is the plain side view.
      out.az = p.az + 90 * D;
      out.el = 6 * D;
      const sep = Math.hypot(p.x, p.z);
      const k = smooth(15, 60, sep);
      const mx = p.x * (1 - 0.5 * k);
      const mz = p.z * (1 - 0.5 * k);
      const tanH = Math.max(0.2, Math.tan((this.baseFov * D) / 2) * this.aspect);
      out.fx = mx;
      out.fz = mz;
      out.dist = Math.max(this.scale.side, (sep / 2 + 26) / tanH);
      out.lx = mx;
      out.ly = p.y - out.dist * 0.12;
      out.lz = mz;
    } else {
      // North up, looking straight down, framing the UAV and the target together: follow their
      // midpoint and widen the view until both fit with a margin (at least the preset's span).
      out.az = 180 * D; // camera south of the point: north is up on screen
      out.el = 89.4 * D;
      out.fk = TOP_FOV_K;
      const tanV = Math.tan((this.baseFov * TOP_FOV_K * D) / 2);
      const margin = 34;
      const spanV = 1.15 * Math.max(Math.abs(p.z) + 2 * margin, (Math.abs(p.x) + 2 * margin) / Math.max(0.5, this.aspect));
      out.dist = Math.max(this.scale.top * TOP_DIST_K, spanV / (2 * tanV));
      out.fx = p.x / 2;
      out.fz = p.z / 2;
      out.lx = out.fx;
      out.ly = p.y;
      out.lz = out.fz;
    }
    return out;
  }

  private cur: RigParams = { ...this.last };
  private goal: RigParams = { ...this.last };

  /** Place the camera for time t. `ground(x, z)` keeps it above the terrain. Returns true while a transition runs. */
  apply(camera: THREE.PerspectiveCamera, t: number, now: number, ground: (x: number, z: number) => number): boolean {
    const g = this.preset(this.view, t, this.goal);
    g.az += this.dAz;
    g.el = Math.min(89.4 * D, Math.max(1 * D, g.el + this.dEl));
    g.dist *= this.zoom;
    const c = this.cur;
    let running = false;
    if (this.from) {
      const k = Math.min(1, (now - this.transStart) / this.transDur);
      const e = ease(k);
      const f = this.from;
      c.az = lerpAngle(f.az, g.az, e);
      c.el = f.el + (g.el - f.el) * e;
      c.dist = f.dist + (g.dist - f.dist) * e;
      c.lx = f.lx + (g.lx - f.lx) * e;
      c.ly = f.ly + (g.ly - f.ly) * e;
      c.lz = f.lz + (g.lz - f.lz) * e;
      c.fk = f.fk + (g.fk - f.fk) * e;
      c.fx = f.fx + (g.fx - f.fx) * e;
      c.fy = g.fy;
      c.fz = f.fz + (g.fz - f.fz) * e;
      if (k >= 1) this.from = null;
      else running = true;
    } else Object.assign(c, g);
    const ce = Math.cos(c.el);
    const cx = c.fx + c.dist * ce * Math.sin(c.az);
    let cy = c.fy + c.dist * Math.sin(c.el);
    const cz = c.fz - c.dist * ce * Math.cos(c.az);
    const floor = ground(cx, cz) + 3;
    if (cy < floor) cy = floor;
    camera.position.set(cx, cy, cz);
    // For the user orbit, keep looking at the followed point; for presets, at the preset look point.
    const lx = this.orbited ? c.fx : c.lx;
    const ly = this.orbited ? c.fy : c.ly;
    const lz = this.orbited ? c.fz : c.lz;
    camera.up.set(0, 1, 0);
    camera.lookAt(lx, ly, lz);
    Object.assign(this.last, c);
    if (this.orbited) {
      this.last.lx = lx;
      this.last.ly = ly;
      this.last.lz = lz;
    }
    return running;
  }
}
