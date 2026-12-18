// Path marks in the air: the flown path (past solid, future faint), 1 Hz decision ticks, the drop
// line to the ground, the true-to-believed connector and the target cylinder.
import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";

/** A Line2 whose points can be rewritten in place (no allocation per frame). */
export class DynLine {
  readonly line: Line2;
  readonly geometry: LineGeometry;
  readonly material: LineMaterial;
  private seg: Float32Array;

  constructor(maxPoints: number, width: number) {
    this.geometry = new LineGeometry();
    const init = new Float32Array(Math.max(2, maxPoints) * 3);
    this.geometry.setPositions(init);
    this.seg = (this.geometry.attributes.instanceStart as THREE.InterleavedBufferAttribute).data.array as Float32Array;
    this.material = new LineMaterial({ color: 0x000000, linewidth: width, worldUnits: false });
    this.line = new Line2(this.geometry, this.material);
    this.line.frustumCulled = false;
    this.geometry.instanceCount = 0;
  }

  /** Set a polyline of n points from xyz triples. */
  set(points: ArrayLike<number>, n: number): void {
    const s = this.seg;
    const segs = Math.max(0, n - 1);
    for (let k = 0; k < segs; k++) {
      const a = k * 3;
      const o = k * 6;
      s[o] = points[a];
      s[o + 1] = points[a + 1];
      s[o + 2] = points[a + 2];
      s[o + 3] = points[a + 3];
      s[o + 4] = points[a + 4];
      s[o + 5] = points[a + 5];
    }
    (this.geometry.attributes.instanceStart as THREE.InterleavedBufferAttribute).data.needsUpdate = true;
    this.geometry.instanceCount = segs;
  }

  /** Two-point line. */
  set2(ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
    const s = this.seg;
    s[0] = ax;
    s[1] = ay;
    s[2] = az;
    s[3] = bx;
    s[4] = by;
    s[5] = bz;
    (this.geometry.attributes.instanceStart as THREE.InterleavedBufferAttribute).data.needsUpdate = true;
    this.geometry.instanceCount = 1;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** Static polyline (whole path); draw a prefix with setCount. */
export class PathLine {
  readonly line: Line2;
  readonly geometry: LineGeometry;
  readonly material: LineMaterial;
  readonly segments: number;

  constructor(points: Float32Array, width: number) {
    this.geometry = new LineGeometry();
    this.geometry.setPositions(points);
    this.segments = points.length / 3 - 1;
    this.material = new LineMaterial({ color: 0x000000, linewidth: width, worldUnits: false });
    this.line = new Line2(this.geometry, this.material);
    this.line.computeLineDistances();
    this.line.frustumCulled = false;
  }

  setCount(segments: number): void {
    this.geometry.instanceCount = Math.max(0, Math.min(this.segments, segments));
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

const tickVertex = /* glsl */ `
attribute float aTime;
uniform float uNow;
uniform float uSize;
varying float vPast;
void main() {
  vPast = aTime <= uNow ? 1.0 : 0.0;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (vPast > 0.5 ? 1.0 : 0.8);
}`;

const tickFragment = /* glsl */ `
uniform vec3 uPast;
uniform vec3 uFuture;
uniform float uFutureAlpha;
uniform float uOutline;
varying float vPast;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  float a = (1.0 - smoothstep(0.7, 1.0, d)) * mix(uFutureAlpha, 1.0, vPast);
  if (a <= 0.0) discard;
  vec3 color = mix(uFuture, uPast, vPast);
  if (uOutline > 0.5) {
    // Light inner rim and dark outer edge keep points legible across the aerial imagery.
    color = mix(color, vec3(1.0), smoothstep(0.48, 0.65, d));
    color = mix(color, vec3(0.015), smoothstep(0.66, 0.83, d));
    a = (1.0 - smoothstep(0.81, 1.0, d)) * mix(uFutureAlpha, 1.0, vPast);
  }
  gl_FragColor = vec4(color, a);
  #include <colorspace_fragment>
}`;

/** Round dots at the 1 Hz policy decisions; past ones full colour, future ones pale. */
export class DecisionTicks {
  readonly points: THREE.Points;
  readonly material: THREE.ShaderMaterial;
  private geometry: THREE.BufferGeometry;

  constructor(positions: Float32Array, times: Float32Array, sizePx: number) {
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    this.geometry.setAttribute("aTime", new THREE.BufferAttribute(times, 1));
    this.material = new THREE.ShaderMaterial({
      vertexShader: tickVertex,
      fragmentShader: tickFragment,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uNow: { value: 0 },
        uSize: { value: sizePx },
        uPast: { value: new THREE.Color() },
        uFuture: { value: new THREE.Color() },
        /** Opacity factor of future ticks (1 on the page; 0 hides them). */
        uFutureAlpha: { value: 1 },
        uOutline: { value: 0 },
      },
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

const cylVertex = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
varying float vY;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal);
  vV = normalize(cameraPosition - wp.xyz);
  vY = wp.y;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const cylFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uFill;
uniform float uLine;
uniform float uWall;
uniform float uAlpha;
varying vec3 vN;
varying vec3 vV;
varying float vY;
void main() {
  float d = abs(dot(normalize(vN), normalize(vV)));
  float w = max(fwidth(d), 1e-4);
  // Silhouette: a hairline at the two visible edges of the cylinder.
  float edge = 1.0 - smoothstep(w * 0.8, w * 1.8, d);
  // Flat fill, the same alpha from the ground to the top (no gradient).
  float a = max(uFill, edge * uLine) * uWall * uAlpha;
  if (a <= 0.002) discard;
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}`;

/**
 * Target region: the 10 m cylinder from the ground at the target to the top of the target region.
 * Drawn as a faint flat wall (front faces only, so a camera near or inside it never sees a
 * full-frame wash) with hairline silhouettes, a rim ring at the top and a ring at the UAV's current
 * altitude. The ground ring is drawn by the ground shader. The wall hides when the camera is near
 * the axis; in the top view the wall and both rings hide, leaving the ground disc alone.
 */
export class TargetCylinder {
  readonly group = new THREE.Group();
  private mat: THREE.ShaderMaterial;
  private geo: THREE.CylinderGeometry;
  private ring: Line2;
  private rim: Line2;
  private ringGeo: LineGeometry;
  private ringMat: LineMaterial;
  readonly radius: number;

  constructor(radius: number, base: number, top: number) {
    this.radius = radius;
    const h = Math.max(1, top - base);
    this.geo = new THREE.CylinderGeometry(radius, radius, h, 96, 1, true);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: cylVertex,
      fragmentShader: cylFragment,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      uniforms: {
        uColor: { value: new THREE.Color() },
        uFill: { value: 0.05 },
        uLine: { value: 0.55 },
        uWall: { value: 1 },
        uAlpha: { value: 1 },
      },
    });
    const mesh = new THREE.Mesh(this.geo, this.mat);
    mesh.position.set(0, base + h / 2, 0);
    mesh.renderOrder = 1;
    this.group.add(mesh);

    const n = 96;
    const pts = new Float32Array((n + 1) * 3);
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts[i * 3] = Math.cos(a) * radius;
      pts[i * 3 + 1] = 0;
      pts[i * 3 + 2] = Math.sin(a) * radius;
    }
    this.ringGeo = new LineGeometry();
    this.ringGeo.setPositions(pts);
    this.ringMat = new LineMaterial({ color: 0x000000, linewidth: 1.5, worldUnits: false, transparent: true, depthWrite: false });
    this.ring = new Line2(this.ringGeo, this.ringMat);
    this.ring.computeLineDistances();
    this.ring.frustumCulled = false;
    this.ring.renderOrder = 2;
    this.group.add(this.ring);
    // Rim at the top of the target region (shares the ring's geometry and material).
    this.rim = new Line2(this.ringGeo, this.ringMat);
    this.rim.computeLineDistances();
    this.rim.frustumCulled = false;
    this.rim.renderOrder = 2;
    this.rim.position.y = top;
    this.group.add(this.rim);
  }

  /**
   * Per frame: the ring follows the UAV's altitude; the wall hides when the camera is within 6 m
   * of the wall or `top` (top view), and the rings hide in the top view too. With `uavDist` (the
   * UAV's horizontal distance from the axis; page console only) the wall also fades out as the UAV
   * closes in, from 2.5 radii to the radius, so at entry the rings alone mark the region instead of
   * a translucent band across the view.
   */
  update(uavAlt: number, top: boolean): void {
    this.ring.position.y = uavAlt;
    // Keep the cylinder in view through entry, even at close camera distances.
    this.mat.uniforms.uWall.value = top ? 0 : 1;
    this.ring.visible = !top;
    this.rim.visible = !top;
  }

  setColor(c: string, dark: boolean): void {
    (this.mat.uniforms.uColor.value as THREE.Color).set(c);
    this.mat.uniforms.uFill.value = dark ? 0.07 : 0.05;
    this.ringMat.color.set(c);
  }

  /** Offline renders: overall opacity (0..1) of the wall and both rings, and the ring width (px).
   *  The page never calls this; the defaults are 1 and 1.5. */
  setStyle(alpha: number, ringWidth: number): void {
    this.mat.uniforms.uAlpha.value = alpha;
    this.ringMat.opacity = alpha;
    this.ringMat.linewidth = ringWidth;
    this.group.visible = alpha > 0;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.ringGeo.dispose();
    this.ringMat.dispose();
  }
}
