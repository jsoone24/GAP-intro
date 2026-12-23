import { presentation } from "./presentation";
// The console's 3-D view: renderer, scene, per-episode objects, layers, camera and painting.
// No React here; Scene3D.tsx owns the DOM controls and calls into this class.
//
// Painting: renders only when something changed (clock time, camera, size, theme, a loaded
// texture) and only while on screen. Every visual is a function of episode time t, except the
// user's camera orbit. Frames: world X = east, Y = up (episode alt), Z = south (-north).
import * as THREE from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { createSample, indexAt, sampleAt, type Episode, type Sample } from "../../../lib/flight/episode";
import { geoUrl, type Geo } from "../../../lib/flight/geo";
import type { SeriesColors } from "../../../lib/flight/colors";
import { createAirframe, frameSpec, type Airframe } from "./airframe";
import { CameraRig, buildRigTrack } from "./camera";
import { createGround, type Ground } from "./ground";
import { DecisionTicks, DynLine, PathLine, TargetCylinder } from "./track";
import { disposeTexture, loadTexture } from "./textures";

import { TARGET_R, UAV_SCALE, type Layer, type View } from "./constants";
/** Visual rotor speed: revolutions per second at full motor command (replay time). */
const ROTOR_REV = 5;
const D = Math.PI / 180;

export interface Overlay {
  beliefText: SVGTextElement;
  beliefLine: SVGLineElement;
  targetText: SVGTextElement;
  /** Solid --background plates behind the two labels (no stroke halo). */
  beliefPlate: SVGRectElement;
  targetPlate: SVGRectElement;
}

export interface EngineOptions {
  reducedMotion: boolean;
  /** Largest texture edge to upload (phones: 2048). */
  maxTexture: number;
  onView?: (v: View) => void;
  onLayerShown?: (l: Layer | null) => void;
  /** Draw the believed (ghost) airframe and its link (default true; offline video renders: false). */
  showBelief?: boolean;
  /** Draw the unflown part of the path and the future decision ticks (default true). */
  showFuture?: boolean;
  /**
   * The page console's framing (default false, so offline video renders keep their look): the follow
   * camera turns closer to the target line and looks less far down, so the target stays in frame
   * below the controls; the target's wall fades out as the UAV closes in (its rings stay); the dark
   * Map layer is lifted so roads and water read.
   */
  pageFraming?: boolean;
}

/** Offline renders: the target's look (see SceneEngine.setTargetStyle). */
export interface TargetStyle {
  /** Opacity 0..1 of the cylinder, its rings and the ground disc (default 1). */
  opacity?: number;
  /** Ring and rim width, px (default 1.5). */
  ringWidth?: number;
  /** Ground-disc fill inside the radius, 0..1 (default: 0.28 light, 0.16 dark). */
  groundFill?: number;
}

/** Offline renders: the believed (ghost) airframe's look (see SceneEngine.setBeliefOverride). */
export interface BeliefOverride {
  /** Opacity 0..1 of the ghost airframe. */
  opacity: number;
  /** Draw the ghost at the true position (the attitude stays the believed one). Default false. */
  atTrue?: boolean;
}

interface World {
  ep: Episode;
  geo: Geo | null;
  ground: Ground;
  uav: Airframe;
  ghost: Airframe;
  past: PathLine;
  future: PathLine;
  head: DynLine;
  drop: DynLine;
  link: DynLine;
  ticks: DecisionTicks;
  target: TargetCylinder;
  shadow: PathLine;
  pts: Float32Array;
  /** Index of the first path sample drawn (attack start). */
  k0: number;
  /** Cumulative motor command integral per rotor of the spec (for blade angles). */
  cum: Float32Array[];
  rotorDir: number[];
  rotorAngles: Float32Array;
  rotorThrust: Float32Array;
  shadowRadius: number;
}

const euler = new THREE.Euler();
const qa = new THREE.Quaternion();
const v3 = new THREE.Vector3();
const v3b = new THREE.Vector3();

/** PX4 attitude (deg: roll right-wing-down +, pitch nose-up +, yaw clockwise from north) -> three.js. */
function setAttitude(o: THREE.Object3D, roll: number, pitch: number, yaw: number) {
  euler.set(pitch * D, -yaw * D, -roll * D, "YXZ");
  o.quaternion.setFromEuler(euler);
}

const mix = (a: string, b: string, k: number) => "#" + new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString();

/** Place a label's plate: 4 px either side, 2 px above and below a 14 px line (baseline y). */
function plate(r: SVGRectElement, x: number, y: number, w: number) {
  r.setAttribute("x", (x - 4).toFixed(1));
  r.setAttribute("y", (y - 13).toFixed(1));
  r.setAttribute("width", (w + 8).toFixed(1));
  r.setAttribute("height", "18");
}

export class SceneEngine {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 1.6, 1, 6000);
  private rig = new CameraRig();
  private hemi = new THREE.HemisphereLight(0xffffff, 0x8a8a8a, 2.6);
  private sun = new THREE.DirectionalLight(0xffffff, 1.7);
  private world: World | null = null;
  private s: Sample = createSample();
  private t = 0;
  private colors: SeriesColors | null = null;
  private layer: Layer = "map";
  private tex = new Map<string, THREE.Texture>();
  private shownKey = "";
  private abort: AbortController | null = null;
  private visible = true;
  private dirty = true;
  private raf = 0;
  private width = 1;
  private height = 1;
  /** Vertical field of view of the follow and side presets (deg); the top view narrows it. */
  private baseFov = 40;
  private ro: ResizeObserver;
  private io: IntersectionObserver;
  private overlay: Overlay | null = null;
  private ghostVis = 1;
  /** Offline renders only (setTargetStyle); null keeps the page's look. */
  private targetStyle: TargetStyle | null = null;
  /** Offline renders only (setBeliefOverride); null keeps the showBelief rule. */
  private beliefOverride: BeliefOverride | null = null;
  private disposed = false;
  private opts: EngineOptions;
  private host: HTMLElement;
  private pending: Promise<unknown> = Promise.resolve();
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private cleanup: (() => void)[] = [];

  constructor(host: HTMLElement, opts: EngineOptions) {
    this.host = host;
    this.opts = opts;
    this.rig.reduced = opts.reducedMotion;
    this.rig.aim = opts.pageFraming === true;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, presentation ? 1.5 : 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.canvas = this.renderer.domElement;
    this.canvas.style.display = "block";
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.canvas.style.touchAction = "pan-y";
    this.canvas.style.cursor = "grab";
    host.appendChild(this.canvas);

    this.sun.position.set(-0.45, 1, 0.35);
    this.scene.add(this.hemi, this.sun);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.io = new IntersectionObserver((entries) => {
      this.visible = entries[entries.length - 1].isIntersecting;
      if (this.visible && this.dirty) this.requestRender();
    });
    this.io.observe(host);
    this.resize();
    this.bindPointer();
    const lost = (e: Event) => e.preventDefault();
    const restored = () => this.requestRender();
    this.canvas.addEventListener("webglcontextlost", lost);
    this.canvas.addEventListener("webglcontextrestored", restored);
    this.cleanup.push(() => {
      this.canvas.removeEventListener("webglcontextlost", lost);
      this.canvas.removeEventListener("webglcontextrestored", restored);
    });
  }

  setOverlay(o: Overlay | null): void {
    this.overlay = o;
    this.requestRender();
  }

  // -------------------------------------------------------------------------------------------
  // Episode

  /** Build everything that depends on the episode and its terrain. Disposes the previous build. */
  setEpisode(ep: Episode, geo: Geo | null): void {
    this.disposeWorld();
    const n = ep.t.length;
    const T = ep.true;
    const pts = new Float32Array(n * 3);
    let minAlt = Infinity;
    let maxAlt = -Infinity;
    let xmin = Infinity;
    let xmax = -Infinity;
    let ymin = Infinity;
    let ymax = -Infinity;
    for (let i = 0; i < n; i++) {
      pts[i * 3] = T.x[i];
      pts[i * 3 + 1] = T.alt[i];
      pts[i * 3 + 2] = -T.y[i];
      minAlt = Math.min(minAlt, T.alt[i]);
      maxAlt = Math.max(maxAlt, T.alt[i]);
      xmin = Math.min(xmin, T.x[i], 0);
      xmax = Math.max(xmax, T.x[i], 0);
      ymin = Math.min(ymin, T.y[i], 0);
      ymax = Math.max(ymax, T.y[i], 0);
    }
    const real = ep.platform === "real";
    const terrain = geo && geo.heights ? geo : null;
    const s0 = sampleAt(ep, 0, createSample());
    const ringR = Math.round(s0.dist);
    // Flat plane: SITL ground is alt 0 (home); real-flight alt is relative to the attack start, so
    // the plane is only a reference placed below the lowest point.
    const planeY = real ? Math.min(0, minAlt) - 8 : minAlt >= 0 ? 0 : minAlt - 2;
    const center: [number, number] = [(xmin + xmax) / 2, (ymin + ymax) / 2];
    const radius = Math.max(Math.hypot(xmax - xmin, ymax - ymin) / 2, ringR) + 30;
    const ground = createGround({ geo: terrain, planeY, center, radius, ringR, targetR: TARGET_R });
    this.scene.add(ground.mesh);

    const spec = frameSpec(ep);
    const uav = createAirframe(spec, "solid");
    const ghost = createAirframe(spec, "ghost");
    uav.group.scale.setScalar(UAV_SCALE);
    ghost.group.scale.setScalar(UAV_SCALE);
    this.scene.add(uav.group, ghost.group);

    // The path is drawn from the attack start (t = 0); before it the UAV only climbs and hovers.
    const k0 = Math.min(indexAt(ep.t, 0), n - 2);
    const attackPts = pts.subarray(k0 * 3);
    const future = new PathLine(attackPts, 1.25);
    future.material.depthWrite = false;
    future.line.renderOrder = 1;
    const past = new PathLine(attackPts, 2);
    past.line.renderOrder = 2;
    const head = new DynLine(2, 2);
    head.line.renderOrder = 2;
    const drop = new DynLine(2, 1);
    const link = new DynLine(2, 1.25);
    link.line.renderOrder = 3;
    future.line.visible = this.opts.showFuture !== false;
    this.scene.add(future.line, past.line, head.line, drop.line, link.line);

    // Decision ticks: non-zero computed bias steps (zero steps after entry mean the attacker stopped).
    const steps = ep.bias_steps.filter(([, bx, by]) => bx !== 0 || by !== 0);
    const tp = new Float32Array(steps.length * 3);
    const tt = new Float32Array(steps.length);
    const tmp = createSample();
    steps.forEach(([ts], k) => {
      sampleAt(ep, ts, tmp);
      tp[k * 3] = tmp.true.x;
      tp[k * 3 + 1] = tmp.true.alt;
      tp[k * 3 + 2] = -tmp.true.y;
      tt[k] = ts;
    });
    const ticks = new DecisionTicks(tp, tt, 5 * this.renderer.getPixelRatio());
    if (this.opts.showFuture === false) ticks.material.uniforms.uFutureAlpha.value = 0;
    this.scene.add(ticks.points);

    // Target cylinder: from the ground at the target to the top of the target region (sim: 120 m).
    const base = ground.heightAt(0, 0);
    const top = real ? maxAlt + 12 : 120;
    const target = new TargetCylinder(TARGET_R, base, top);
    this.scene.add(target.group);

    // Ground shadow of the attack path: a faint line on the ground under the flown path, so the
    // height of the path reads against the terrain or grid. Opaque in a colour pre-mixed toward the
    // background (a translucent Line2 doubles its alpha where segments overlap at the joints, which
    // read as dots), and drawn right after the ground without a depth test, so it never z-fights
    // with the terrain; everything drawn later covers it.
    const shadowPts = new Float32Array(attackPts.length);
    for (let i = 0; i < attackPts.length; i += 3) {
      shadowPts[i] = attackPts[i];
      shadowPts[i + 1] = ground.heightAt(attackPts[i], -attackPts[i + 2]) + 0.6;
      shadowPts[i + 2] = attackPts[i + 2];
    }
    const shadow = new PathLine(shadowPts, 1.25);
    shadow.material.depthTest = false;
    shadow.material.depthWrite = false;
    shadow.line.renderOrder = 0.5;
    this.scene.add(shadow.line);
    if (presentation) {
      shadow.line.visible = false;
      future.line.visible = false;
    }
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh && object.material instanceof LineMaterial) object.material.fog = false;
    });

    // Rotor blade angles: integral of each motor's command over time.
    const dt = n > 1 ? (ep.t[n - 1] - ep.t[0]) / (n - 1) : 0.1;
    const cum = spec.rotors.map((r) => {
      const m = ep.motors[r.motor] ?? [];
      const c = new Float32Array(n);
      let acc = 0;
      for (let i = 0; i < n; i++) {
        c[i] = acc;
        const step = i + 1 < n ? ep.t[i + 1] - ep.t[i] : dt;
        acc += Math.min(Math.max(m[i] ?? 0.5, 0), 1) * step;
      }
      return c;
    });

    this.world = {
      ep,
      geo: terrain,
      ground,
      uav,
      ghost,
      past,
      future,
      head,
      drop,
      link,
      ticks,
      target,
      shadow,
      pts,
      k0,
      cum,
      rotorDir: spec.rotors.map((r) => r.dir),
      rotorAngles: new Float32Array(spec.rotors.length),
      rotorThrust: new Float32Array(spec.rotors.length),
      shadowRadius: UAV_SCALE * Math.max(...spec.rotors.map((rotor) => rotor.r + rotor.prop)),
    };
    const sc = real ? 0.85 : 1;
    this.rig.setTrack(buildRigTrack(ep), { chase: 34 * sc, side: 44 * sc, top: real ? 130 : 170 });
    if (this.colors) this.applyColors(this.colors);
    presentation?.onWorld(this);
    this.shownKey = "";
    this.syncLayer();
    this.requestRender();
  }

  private disposeWorld() {
    const w = this.world;
    if (!w) return;
    this.scene.remove(w.ground.mesh, w.uav.group, w.ghost.group, w.past.line, w.future.line, w.head.line, w.drop.line, w.link.line, w.ticks.points, w.target.group, w.shadow.line);
    w.shadow.dispose();
    w.ground.dispose();
    w.uav.dispose();
    w.ghost.dispose();
    w.past.dispose();
    w.future.dispose();
    w.head.dispose();
    w.drop.dispose();
    w.link.dispose();
    w.ticks.dispose();
    w.target.dispose();
    this.world = null;
  }

  // -------------------------------------------------------------------------------------------
  // Layers (terrain textures; only the active ones are loaded)

  setLayer(layer: Layer): void {
    if (layer === this.layer) return;
    this.layer = layer;
    this.syncLayer();
  }

  private wantedFiles(): string[] {
    const geo = this.world?.geo;
    if (!geo) return [];
    const L = geo.meta.layers;
    const dark = this.colors?.dark ?? false;
    if (this.layer === "aerial") {
      const out = [L.aerial.light];
      if (L.aerial_inset?.light) out.push(L.aerial_inset.light);
      return out.map((f) => geoUrl(geo, f));
    }
    if (this.layer === "relief") {
      const f = dark ? L.relief_dark ?? L.relief : L.relief;
      return f ? [geoUrl(geo, f)] : [];
    }
    return [geoUrl(geo, dark ? L.map.dark : L.map.light)];
  }

  private syncLayer() {
    const w = this.world;
    if (!w || !w.geo) {
      this.abort?.abort();
      for (const t of this.tex.values()) disposeTexture(t);
      this.tex.clear();
      this.shownKey = "";
      this.opts.onLayerShown?.(null);
      return;
    }
    const files = this.wantedFiles();
    const key = this.layer + "|" + files.join("|");
    if (key === this.shownKey) return;
    this.abort?.abort();
    const ac = new AbortController();
    this.abort = ac;
    const layer = this.layer;
    const maxSize = Math.min(this.opts.maxTexture, this.renderer.capabilities.maxTextureSize);
    const anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const load = (url: string): Promise<THREE.Texture> => {
      const have = this.tex.get(url);
      if (have) return Promise.resolve(have);
      return loadTexture(url, { maxSize, anisotropy, signal: ac.signal }).then((t) => {
        if (ac.signal.aborted || this.disposed) {
          disposeTexture(t);
          throw new DOMException("aborted", "AbortError");
        }
        this.tex.set(url, t);
        return t;
      });
    };
    const job = Promise.all(files.map(load)).then(
      (list) => {
        if (ac.signal.aborted || this.disposed || this.world !== w) return;
        const [map, inset] = list;
        w.ground.setLayer(map ?? null, layer === "aerial" ? inset ?? null : null);
        this.shownKey = key;
        this.applyTint();
        // Free every texture the new layer does not use.
        for (const [url, t] of this.tex) {
          if (!files.includes(url)) {
            disposeTexture(t);
            this.tex.delete(url);
          }
        }
        this.opts.onLayerShown?.(layer);
        this.requestRender();
      },
      (err) => {
        if ((err as { name?: string })?.name !== "AbortError") console.warn("[scene3d] layer failed to load:", err);
      },
    );
    this.pending = job;
  }

  private applyTint() {
    const w = this.world;
    const c = this.colors;
    if (!w || !c) return;
    const tint = w.ground.material.uniforms.uTint.value as THREE.Color;
    if (this.layer === "aerial" && c.dark) tint.set("#9a9a9a");
    // Dark Map tiles are near black on the dark page; lift them so roads and water read in 3-D as
    // they do on the 2-D map (page console only).
    else if (this.layer === "map" && c.dark && this.opts.pageFraming) tint.setScalar(2.4);
    else tint.setRGB(1, 1, 1);
  }

  // -------------------------------------------------------------------------------------------
  // Colours

  setColors(c: SeriesColors): void {
    const darkChanged = this.colors?.dark !== c.dark;
    this.colors = c;
    this.renderer.setClearColor(c.bg, 1);
    this.applyColors(c);
    if (darkChanged) this.syncLayer();
    this.requestRender();
  }

  private applyColors(c: SeriesColors) {
    const w = this.world;
    if (!w) return;
    const u = w.ground.material.uniforms;
    const fog = u.uFog.value as THREE.Vector2;
    this.scene.fog = new THREE.Fog(c.bg, fog.x, fog.y);
    (u.uShadowColor.value as THREE.Color).set(c.dark ? 0 : mix(c.fg, "#000000", 0.5));
    (u.uBase.value as THREE.Color).set(w.geo ? mix(c.bg, c.fg, c.dark ? 0.1 : 0.06) : c.bg);
    (u.uEdge.value as THREE.Color).set(c.bg);
    // Dark theme: the start ring, the unflown path and the shadow stay well below the flown path.
    (u.uRingColor.value as THREE.Color).set(c.dark ? c.rule : mix(c.fg, c.bg, 0.3));
    (u.uTargetColor.value as THREE.Color).set(c.target);
    u.uTargetFill.value = c.dark ? 0.16 : 0.28;
    (u.uFootColor.value as THREE.Color).set(c.fg);
    (u.uGridColor.value as THREE.Color).set(c.rule);
    this.applyTint();
    w.uav.setColors({ solid: c.true, bg: c.bg });
    w.ghost.setColors({ solid: c.believed, bg: c.bg });
    // The explainer's photographic map has its own trail colour, even after a theme switch.
    w.past.material.color.set(presentation?.trailColor ?? c.true);
    w.head.material.color.copy(w.past.material.color);
    // Light theme: the unflown path must still read over the pale map, so it is darker and wider
    // there (DESIGN section 4: unplayed parts stay visible at low emphasis).
    w.future.material.color.set(mix(c.true, c.bg, c.dark ? 0.75 : 0.42));
    w.future.material.linewidth = c.dark ? 1.25 : 2;
    w.drop.material.color.set(mix(c.true, c.bg, 0.45));
    w.shadow.material.color.set(mix(c.fg, c.bg, 0.88)); // as a 12% ink line, without overlap doubling
    w.link.material.color.set(c.believed);
    (w.ticks.material.uniforms.uPast.value as THREE.Color).set(c.computed);
    // Unreached decisions stay orange (pale), never pink beside the target colour.
    (w.ticks.material.uniforms.uFuture.value as THREE.Color).set(mix(c.computed, c.bg, c.dark ? 0.4 : 0.35));
    w.target.setColor(c.target, c.dark);
    this.applyTargetStyle();
  }

  /** Offline renders (video frames): override the target's look; null restores the defaults.
   *  The page never calls this. Survives theme changes. */
  setTargetStyle(s: TargetStyle | null): void {
    this.targetStyle = s;
    const w = this.world;
    if (!s && w) {
      w.ground.material.uniforms.uTargetAlpha.value = 1;
      w.target.setStyle(1, 1.5);
      if (this.colors) this.applyColors(this.colors);
    } else this.applyTargetStyle();
    this.requestRender();
  }

  /** Offline renders (video frames): show the believed (ghost) airframe at a fixed opacity,
   *  optionally at the true position, and hide its link line; null restores the showBelief rule.
   *  The page never calls this. */
  setBeliefOverride(o: BeliefOverride | null): void {
    this.beliefOverride = o;
    this.requestRender();
  }

  private applyTargetStyle() {
    const w = this.world;
    const s = this.targetStyle;
    if (!w || !s) return;
    const u = w.ground.material.uniforms;
    u.uTargetAlpha.value = s.opacity ?? 1;
    if (s.groundFill !== undefined) u.uTargetFill.value = s.groundFill;
    w.target.setStyle(s.opacity ?? 1, s.ringWidth ?? 1.5);
  }

  // -------------------------------------------------------------------------------------------
  // Time, camera, rendering

  /** New episode time. `now` renders synchronously (inside the clock's frame); otherwise next frame. */
  setTime(t: number, now = false): void {
    this.t = t;
    if (now && this.visible) this.renderNow();
    else this.requestRender();
  }

  setView(v: View, instant = false): void {
    this.rig.setView(v, performance.now(), instant);
    this.requestRender();
  }

  /** Back to the follow preset (double-click, "0" key). */
  resetView(): void {
    this.setView("chase");
    this.opts.onView?.("chase");
  }

  orbit(dAzDeg: number, dElDeg: number): void {
    this.rig.orbit(dAzDeg * D, dElDeg * D);
    this.requestRender();
  }

  zoom(f: number): void {
    this.rig.zoomBy(f);
    this.requestRender();
  }

  requestRender(): void {
    this.dirty = true;
    if (this.raf || this.disposed || !this.visible) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      if (this.visible) this.renderNow();
    });
  }

  /** Render the frame for time t now, after the active layer has loaded (offline renders). */
  async renderAt(t: number): Promise<void> {
    await this.pending;
    this.t = t;
    this.renderNow();
  }

  /** Screen position (CSS px in the canvas) of a world point under the last rendered camera
   *  (offline overlays). `ok` is false behind the camera. */
  project(x: number, y: number, z: number): { x: number; y: number; ok: boolean } {
    v3.set(x, y, z).project(this.camera);
    return { x: ((v3.x + 1) / 2) * this.width, y: ((1 - v3.y) / 2) * this.height, ok: v3.z > -1 && v3.z < 1 };
  }

  /** Camera position (dev checks). */
  get cameraPosition(): number[] {
    return this.camera.position.toArray();
  }

  /** Ghost airframe opacity factor, 0..1 (dev checks). */
  get ghostOpacity(): number {
    return this.ghostVis;
  }

  /** True once the episode is built and the active layer is on screen (or there is none). */
  get ready(): boolean {
    const w = this.world;
    if (!w) return false;
    return !w.geo || this.shownKey !== "";
  }

  private resize() {
    const r = this.host.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width));
    const h = Math.max(1, Math.round(r.height));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Narrow cells: widen the vertical field a little so the airframe and the target both fit.
    this.baseFov = w / h < 1.45 ? 46 : 40;
    this.camera.fov = this.baseFov * this.rig.fovK;
    this.rig.narrow = w / h < 1.45;
    this.rig.aspect = w / h;
    this.rig.baseFov = this.baseFov;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  private renderNow() {
    if (this.disposed) return;
    this.dirty = false;
    const w = this.world;
    if (w) this.update(w);
    const animating = this.rig.apply(this.camera, this.t, performance.now(), (x, z) => (w ? w.ground.heightAt(x, -z) : 0));
    const fov = this.baseFov * this.rig.fovK;
    if (Math.abs(this.camera.fov - fov) > 1e-3) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    // Top view (not orbited): only the ground disc marks the target, so the rings at altitude do not
    // show as a second circle offset by perspective.
    if (w)
      w.target.update(
        this.s.true.alt,
        this.rig.view === "top" && !this.rig.animating && !this.rig.orbited,
      );
    presentation?.beforeRender(this);
    this.renderer.render(this.scene, this.camera);
    this.updateOverlay();
    if (animating) this.requestRender();
  }

  private update(w: World) {
    const ep = w.ep;
    const s = sampleAt(ep, this.t, this.s);
    const T = s.true;
    const E = s.est;
    w.uav.group.position.set(T.x, T.alt, -T.y);
    setAttitude(w.uav.group, T.roll, T.pitch, T.yawUnwrapped);
    w.ghost.group.position.set(E.x, E.alt, -E.y);
    setAttitude(w.ghost.group, E.roll, E.pitch, E.yawUnwrapped);
    // Before the attack belief and truth coincide (the estimate's yaw sits ~1.6 deg off) and the
    // ghost would only tint the solid airframe, so there it shows only if they differ (hidden
    // below 2 deg and 0.5 m apart, full from 6 deg or 2.5 m). From the attack start it ramps in
    // over 1.5 s and then stays drawn, so it never flickers when the two briefly agree.
    qa.copy(w.uav.group.quaternion);
    const dAng = (2 * Math.acos(Math.min(1, Math.abs(qa.dot(w.ghost.group.quaternion))))) / D;
    const dPos = Math.hypot(E.x - T.x, E.y - T.y, E.alt - T.alt);
    const apart = Math.max((dAng - 2) / 4, (dPos - 0.5) / 2);
    const since = this.t >= 0 ? THREE.MathUtils.smoothstep(this.t, 0, 1.5) : 0;
    this.ghostVis = this.opts.showBelief === false ? 0 : Math.min(1, Math.max(0, apart, since));
    const bo = this.beliefOverride;
    if (bo) {
      this.ghostVis = Math.min(1, Math.max(0, bo.opacity));
      if (bo.atTrue) w.ghost.group.position.set(T.x, T.alt, -T.y);
    }
    w.ghost.setOpacity(this.ghostVis);
    w.link.line.visible = !bo && this.ghostVis > 0.01;

    // Rotors.
    const n = ep.t.length;
    const i = s.i;
    const j = Math.min(i + 1, n - 1);
    const span = ep.t[j] - ep.t[i];
    const f = span > 0 ? Math.min(Math.max((s.t - ep.t[i]) / span, 0), 1) : 0;
    for (let k = 0; k < w.cum.length; k++) {
      const c = w.cum[k];
      const v = c[i] + (c[j] - c[i]) * f;
      w.rotorAngles[k] = (v * ROTOR_REV * Math.PI * 2 * w.rotorDir[k]) % (Math.PI * 2);
      const command = s.motors[w.uav.spec.rotors[k].motor] ?? 0.5;
      w.rotorThrust[k] = Math.min(Math.max(command, 0), 1);
    }
    w.uav.setRotorAngles(w.rotorAngles);
    if (presentation) this.scene.userData.spin?.(s.t);
    w.uav.setRotorThrust?.(w.rotorThrust);

    // Path: solid up to now, faint for the rest.
    const k = indexAt(ep.t, s.t);
    const p = w.pts;
    if (s.t <= ep.t[w.k0]) {
      w.past.setCount(0);
      w.head.geometry.instanceCount = 0;
    } else {
      w.past.setCount(k - w.k0);
      w.head.set2(p[k * 3], p[k * 3 + 1], p[k * 3 + 2], T.x, T.alt, -T.y);
    }
    const gy = w.ground.heightAt(T.x, T.y);
    const height = Math.max(0, T.alt - gy);
    const sun = this.sun.position;
    let drop = height;
    for (let step = 0; step < 2; step++) {
      const floor = w.ground.heightAt(T.x - sun.x * drop / sun.y, T.y + sun.z * drop / sun.y);
      drop = Math.max(0, T.alt - floor);
    }
    (w.ground.material.uniforms.uShadow.value as THREE.Vector4).set(
      T.x - sun.x * drop / sun.y,
      T.y + sun.z * drop / sun.y,
      w.shadowRadius * (1 + 0.015 * height),
      // Soft blob shadow along the sun direction: wider and fainter with height (penumbra).
      (this.colors?.dark ? 0.5 : 0.42) * Math.exp(-height / 90),
    );
    w.drop.set2(T.x, T.alt, -T.y, T.x, gy, -T.y);
    w.link.set2(T.x, T.alt, -T.y, E.x, E.alt, -E.y);
    w.ticks.material.uniforms.uNow.value = s.t + 1e-6;
    (w.ground.material.uniforms.uFoot.value as THREE.Vector3).set(T.x, T.y, 1);
  }

  private updateOverlay() {
    const o = this.overlay;
    const w = this.world;
    if (!o) return;
    if (!w) {
      o.targetText.ownerSVGElement?.querySelector("[data-radius]")?.setAttribute("visibility","hidden");
      o.beliefText.style.visibility = o.beliefLine.style.visibility = o.targetText.style.visibility = "hidden";
      o.beliefPlate.style.visibility = o.targetPlate.style.visibility = "hidden";
      return;
    }
    const W = this.width;
    const H = this.height;
    const cam = this.camera;
    const proj = (x: number, y: number, z: number) => {
      v3.set(x, y, z).project(cam);
      return { x: ((v3.x + 1) / 2) * W, y: ((1 - v3.y) / 2) * H, ok: v3.z > -1 && v3.z < 1 };
    };
    const alt = this.s.true.alt;
    const center = proj(0, alt, 0);
    v3b.setFromMatrixColumn(cam.matrixWorld, 0);
    const dir = center.x > W/2 ? -1 : 1;
    const rim = proj(dir*v3b.x*TARGET_R,alt,dir*v3b.z*TARGET_R);
    const radius = o.targetText.ownerSVGElement?.querySelector<SVGGElement>("[data-radius]");
    const target = center.ok && center.x > 0 && center.x < W && center.y > 55 && center.y < H - 35;
    if (radius) {
      radius.setAttribute("visibility",target ? "visible":"hidden");
      const [line,point,label] = Array.from(radius.children);
      line.setAttribute("x1",String(center.x));line.setAttribute("x2",String(rim.x));
      line.setAttribute("y1",String(center.y));line.setAttribute("y2",String(rim.y));
      point.setAttribute("cx",String(center.x));point.setAttribute("cy",String(center.y));
      label.setAttribute("x",String(Math.max(40,Math.min(W-40,(center.x+rim.x)/2))));
      label.setAttribute("y",String(center.y-12));
    }
    const tw=o.targetText.getComputedTextLength() || 48;
    const tp={x:Math.max(4,Math.min(W-tw-12,center.x-tw/2-4)),y:center.y+20};
    if (target) {
      o.targetText.setAttribute("x", (tp.x + 4).toFixed(1));
      o.targetText.setAttribute("y", (tp.y + 5).toFixed(1));
      plate(o.targetPlate, tp.x + 4, tp.y + 5, tw);
      o.targetText.style.visibility = o.targetPlate.style.visibility = "visible";
    } else o.targetText.style.visibility = o.targetPlate.style.visibility = "hidden";
  }

  // -------------------------------------------------------------------------------------------
  // Pointer: drag to orbit (one finger: horizontal only, so vertical swipes still scroll the page),
  // pinch or ctrl+wheel (trackpad pinch) to zoom, double-click to return to the follow view.

  private bindPointer() {
    const el = this.canvas;
    const down = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      el.setPointerCapture?.(e.pointerId);
      if (this.pointers.size === 2) this.pinch = this.pinchDist();
      if (e.pointerType === "mouse") el.style.cursor = "grabbing";
    };
    const move = (e: PointerEvent) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (this.pointers.size === 2) {
        const d = this.pinchDist();
        if (this.pinch > 0 && d > 0) this.zoom(this.pinch / d);
        this.pinch = d;
        return;
      }
      if (e.pointerType === "touch") this.orbit(-dx * 0.35, 0);
      else this.orbit(-dx * 0.35, dy * 0.25);
    };
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      this.pinch = this.pointers.size === 2 ? this.pinchDist() : 0;
      if (e.pointerType === "mouse") el.style.cursor = "grab";
    };
    const dbl = (e: MouseEvent) => {
      e.preventDefault();
      this.resetView();
    };
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return; // plain wheel scrolls the page
      e.preventDefault();
      this.zoom(Math.exp(e.deltaY * 0.01));
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("dblclick", dbl);
    el.addEventListener("wheel", wheel, { passive: false });
    this.cleanup.push(() => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("dblclick", dbl);
      el.removeEventListener("wheel", wheel);
    });
  }

  private pinchDist(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  // -------------------------------------------------------------------------------------------

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.abort?.abort();
    this.ro.disconnect();
    this.io.disconnect();
    for (const f of this.cleanup) f();
    this.disposeWorld();
    for (const t of this.tex.values()) disposeTexture(t);
    this.tex.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}
