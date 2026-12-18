// The ground under the replay: swisstopo terrain with a draped layer (Zurich episodes), or a quiet
// 10 m reference grid (every other episode). One unlit shader draws both, plus the marks that lie on
// the ground: the start ring, the target disc and the UAV's foot point. Lines are anti-aliased in
// screen space (fwidth), so they stay 1 to 2 px wide at any distance and never z-fight.
//
// Frames: world X = east, Y = up (episode alt), Z = south (-north). Inside the shader p = (east, north).
import * as THREE from "three";
import type { Geo } from "../../../lib/flight/geo";

const vertex = /* glsl */ `
varying vec3 vWorld;
varying float vDist;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vec4 mv = viewMatrix * wp;
  vDist = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const fragment = /* glsl */ `
uniform vec3 uBase;
uniform vec3 uTint;
uniform vec3 uEdge;
uniform vec4 uFade;          // centre x (east), centre y (north), r0, r1 (m)
uniform vec2 uFog;           // view-distance fog near, far (m)
uniform vec4 uShadow;
uniform vec3 uShadowColor;
uniform float uRingR;        // start ring radius (m), 0 = none
uniform vec3 uRingColor;
uniform float uTargetR;
uniform vec3 uTargetColor;
uniform float uTargetFill;
uniform float uTargetAlpha;  // offline renders only (default 1)
uniform vec3 uFoot;          // east, north, visible (0/1)
uniform vec3 uFootColor;
#ifdef USE_MAP
uniform sampler2D uMap;
uniform vec4 uMapExt;        // xmin, ymin, width, height (m)
#endif
#ifdef USE_INSET
uniform sampler2D uInset;
uniform vec4 uInsetExt;
#endif
#ifdef USE_GRID
uniform vec3 uGridColor;
uniform float uGridStep;
#endif
varying vec3 vWorld;
varying float vDist;

float band(float d, float halfPx) {
  // d in pixels from the line centre
  return 1.0 - smoothstep(halfPx - 0.5, halfPx + 0.5, d);
}

void main() {
  vec2 p = vec2(vWorld.x, -vWorld.z);
  vec3 col = uBase;
#ifdef USE_MAP
  vec2 uv = (p - uMapExt.xy) / uMapExt.zw;
  vec3 c = texture2D(uMap, uv).rgb;
#ifdef USE_INSET
  vec2 iuv = (p - uInsetExt.xy) / uInsetExt.zw;
  vec2 em = min(iuv, 1.0 - iuv) * uInsetExt.zw;   // metres inside the inset edge
  float m = smoothstep(0.0, 32.0, min(em.x, em.y));
  if (m > 0.0) c = mix(c, texture2D(uInset, clamp(iuv, 0.0, 1.0)).rgb, m);
#endif
  col = c * uTint;
#endif
#ifdef USE_GRID
  vec2 g = p / uGridStep;
  vec2 fw = max(fwidth(g), vec2(1e-5));
  vec2 gd = abs(fract(g - 0.5) - 0.5) / fw;
  float line = 1.0 - min(min(gd.x, gd.y), 1.0);
  float keep = 1.0 - smoothstep(0.12, 0.35, max(fw.x, fw.y));
  col = mix(col, uGridColor, line * keep);
#endif
  float shade = uShadow.w * (1.0 - smoothstep(0.35 * uShadow.z, uShadow.z, distance(p, uShadow.xy)));
  col = mix(col, uShadowColor, shade);
  float r = length(p);
  float fr = max(fwidth(r), 1e-4);
  if (uRingR > 0.0) col = mix(col, uRingColor, band(abs(r - uRingR) / fr, 0.75) * 0.85);
  float tIn = 1.0 - smoothstep(-0.5, 0.5, (r - uTargetR) / fr);
  col = mix(col, uTargetColor, max(band(abs(r - uTargetR) / fr, 0.9), tIn * uTargetFill) * uTargetAlpha);
  if (uFoot.z > 0.5) {
    vec2 q = p - uFoot.xy;
    float fq = max(max(fwidth(p.x), fwidth(p.y)), 1e-4);
    col = mix(col, uFootColor, band(length(q) / fq, 3.0) * 0.75);
  }
  float fade = smoothstep(uFade.z, uFade.w, length(p - uFade.xy));
  float fog = smoothstep(uFog.x, uFog.y, vDist);
  col = mix(col, uEdge, max(fade, fog));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export interface GroundOptions {
  /** Terrain heights from geo; null draws a flat grid plane at `planeY`. */
  geo: Geo | null;
  planeY: number;
  /** Centre (east, north) and radius (m) the flat plane must cover. */
  center: [number, number];
  radius: number;
  ringR: number;
  targetR: number;
}

export interface Ground {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  /** Terrain (or plane) height under (east, north). */
  heightAt(x: number, y: number): number;
  setLayer(map: THREE.Texture | null, inset: THREE.Texture | null): void;
  dispose(): void;
}

function makeMaterial(defines: Record<string, string>, geo: Geo | null, o: GroundOptions, fadeR: [number, number], fogR: [number, number]) {
  const ext = geo?.meta.extent_m;
  const inset = geo?.meta.layers.aerial_inset?.extent_m;
  return new THREE.ShaderMaterial({
    defines,
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      uBase: { value: new THREE.Color() },
      uTint: { value: new THREE.Color(1, 1, 1) },
      uEdge: { value: new THREE.Color() },
      uShadow: { value: new THREE.Vector4(0, 0, 1, 0) },
      uShadowColor: { value: new THREE.Color(0) },
      uFade: { value: new THREE.Vector4(o.center[0], o.center[1], fadeR[0], fadeR[1]) },
      uFog: { value: new THREE.Vector2(fogR[0], fogR[1]) },
      uRingR: { value: o.ringR },
      uRingColor: { value: new THREE.Color() },
      uTargetR: { value: o.targetR },
      uTargetColor: { value: new THREE.Color() },
      uTargetFill: { value: 0.28 },
      uTargetAlpha: { value: 1 },
      uFoot: { value: new THREE.Vector3(0, 0, 0) },
      uFootColor: { value: new THREE.Color() },
      uMap: { value: null },
      uMapExt: { value: ext ? new THREE.Vector4(ext.xmin, ext.ymin, ext.xmax - ext.xmin, ext.ymax - ext.ymin) : new THREE.Vector4(0, 0, 1, 1) },
      uInset: { value: null },
      uInsetExt: { value: inset ? new THREE.Vector4(inset.xmin, inset.ymin, inset.xmax - inset.xmin, inset.ymax - inset.ymin) : new THREE.Vector4(0, 0, 1, 1) },
      uGridColor: { value: new THREE.Color() },
      uGridStep: { value: 10 },
    },
  });
}

/** Build the terrain mesh (geo) or the reference grid plane (no geo). */
export function createGround(o: GroundOptions): Ground {
  const geo = o.geo;
  if (geo && geo.heights) {
    const e = geo.meta.extent_m;
    const W = e.xmax - e.xmin;
    const H = e.ymax - e.ymin;
    const g = new THREE.PlaneGeometry(W, H, geo.width - 1, geo.height - 1);
    g.rotateX(-Math.PI / 2); // row 0 -> north (-Z), column 0 -> west (-X)
    g.translate((e.xmin + e.xmax) / 2, 0, -(e.ymin + e.ymax) / 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const hs = geo.heights;
    for (let k = 0; k < pos.count; k++) pos.setY(k, hs[k]);
    pos.needsUpdate = true;
    g.computeBoundingSphere();
    g.deleteAttribute("normal");
    g.deleteAttribute("uv");
    // Fade the square edge into the page: start inside the inscribed circle of the extent.
    const half = Math.min(W, H) / 2;
    const material = makeMaterial({}, geo, o, [half * 0.72, half * 0.99], [900, 2200]);
    const mesh = new THREE.Mesh(g, material);
    mesh.renderOrder = 0;
    const heightAt = (x: number, y: number) => terrainHeight(geo, x, y);
    let current = "";
    return {
      mesh,
      material,
      heightAt,
      setLayer(map, inset) {
        const key = `${map ? 1 : 0}${inset ? 1 : 0}`;
        material.uniforms.uMap.value = map;
        material.uniforms.uInset.value = inset;
        if (key !== current) {
          current = key;
          const d: Record<string, string> = {};
          if (map) d.USE_MAP = "";
          if (map && inset) d.USE_INSET = "";
          material.defines = d;
          material.needsUpdate = true;
        }
      },
      dispose() {
        g.dispose();
        material.dispose();
      },
    };
  }
  // Flat reference plane with a 10 m grid.
  const size = Math.max(200, o.radius * 2 + 240);
  const g = new THREE.PlaneGeometry(size, size, 1, 1);
  g.rotateX(-Math.PI / 2);
  g.translate(o.center[0], o.planeY, -o.center[1]);
  const material = makeMaterial({ USE_GRID: "" }, null, o, [o.radius + 20, size / 2 - 4], [700, 1800]);
  const mesh = new THREE.Mesh(g, material);
  return {
    mesh,
    material,
    heightAt: () => o.planeY,
    setLayer() {},
    dispose() {
      g.dispose();
      material.dispose();
    },
  };
}

/** Height of the terrain mesh surface itself (triangle interpolation matching PlaneGeometry's split). */
function terrainHeight(geo: Geo, x: number, y: number): number {
  const H = geo.heights;
  if (!H) return 0;
  const e = geo.meta.extent_m;
  const fx = Math.min(Math.max((x - e.xmin) / (e.xmax - e.xmin), 0), 1) * (geo.width - 1);
  const fy = Math.min(Math.max((e.ymax - y) / (e.ymax - e.ymin), 0), 1) * (geo.height - 1);
  const i = Math.min(Math.floor(fx), geo.width - 2);
  const j = Math.min(Math.floor(fy), geo.height - 2);
  const u = fx - i;
  const v = fy - j;
  const w = geo.width;
  const a = H[j * w + i]; // NW
  const b = H[(j + 1) * w + i]; // SW
  const c = H[(j + 1) * w + i + 1]; // SE
  const d = H[j * w + i + 1]; // NE
  // PlaneGeometry splits each cell into (a, b, d) and (b, c, d).
  if (u + v <= 1) return a + (d - a) * u + (b - a) * v;
  return c + (b - c) * (1 - u) + (d - c) * (1 - v);
}
