// Terrain and map tiles for simulated episodes (public/data/geo/<name>/meta.json). No React.
//
// Frame: target-relative ENU metres, the same x/y as Episode (x east, y north of the target).
// Images and the heightmap are north-up: row 0 is the north edge (ymax), column 0 the west edge
// (xmin). Pixel centres span the extent edge to edge.
//
// Attribution must sit next to every view that shows a layer: "©swisstopo" for aerial / relief /
// height, "© OpenStreetMap contributors" for the map layer (use geo.meta.attribution strings).
import { flightDataUrl } from "./episode";

export type GeoName = "zurich";

export interface Extent {
  xmin: number;
  xmax: number;
  ymin: number;
  ymax: number;
}

export interface GeoMeta {
  /** Target-relative ENU metres covered by every layer (except aerial_inset, which has its own). */
  extent_m: Extent;
  /** Terrain height at the target minus the simulator's flat ground (m). */
  ground_alt_offset_m: number;
  /** Texture file names relative to the geo folder (.webp). swisstopo: aerial*, relief*; OSM: map. */
  layers: {
    aerial: { light: string; dark?: string };
    /** Sharper aerial over a smaller extent around the target. */
    aerial_inset?: { light: string; extent_m: Extent; note?: string };
    map: { light: string; dark: string };
    relief?: string;
    relief_dark?: string;
    [key: string]: unknown;
  };
  height: {
    file: string;
    width: number;
    height: number;
    min_m: number;
    max_m: number;
    /** "float32" (.bin, little-endian), "uint16" (.bin, little-endian, min..max), "png16" / "png8" (grey PNG, min..max). */
    encoding: string;
  };
  attribution: { swisstopo: string; osm: string; [key: string]: string };
  [key: string]: unknown;
}

export interface Geo {
  name: GeoName;
  meta: GeoMeta;
  /** URL of the geo folder, ending in "/". Resolve layer files with geoUrl(). */
  base: string;
  /** Decoded heightmap in metres (row-major, north row first), or null if it failed to load. */
  heights: Float32Array | null;
  width: number;
  height: number;
}

const cache = new Map<GeoName, Promise<Geo>>();

// Share the compressed files, including in-flight requests, across the 3D
// terrain, top-down canvas and evaluation figures. Each owns its decoded copy.
const blobCache = new Map<string, Promise<Blob>>();
export function loadGeoImage(url: string): Promise<Blob> {
  let p = blobCache.get(url);
  if (!p) {
    p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.blob();
    });
    p.catch(() => blobCache.delete(url));
    blobCache.set(url, p);
  }
  return p;
}

/** Absolute URL of a file in the geo folder, e.g. geoUrl(geo, geo.meta.layers.map.light). */
export function geoUrl(geo: Geo, file: string): string {
  return geo.base + file.replace(/^\/+/, "");
}

/**
 * Load meta.json and the heightmap of a geo set. Cached; a failed load is not cached. A missing or
 * undecodable heightmap does not fail the load: `heights` is then null and heightAt returns 0.
 */
export function loadGeo(name: GeoName): Promise<Geo> {
  let p = cache.get(name);
  if (!p) {
    p = (async () => {
      const base = flightDataUrl(`geo/${name}/`);
      const res = await fetch(base + "meta.json");
      if (!res.ok) throw new Error(`Could not load ${base}meta.json (HTTP ${res.status})`);
      const meta = (await res.json()) as GeoMeta;
      const geo: Geo = { name, meta, base, heights: null, width: meta.height?.width ?? 0, height: meta.height?.height ?? 0 };
      try {
        geo.heights = await loadHeights(base + meta.height.file, meta.height);
      } catch (err) {
        console.warn(`[geo] heightmap unavailable for ${name}:`, err);
      }
      return geo;
    })();
    p.catch(() => cache.delete(name));
    cache.set(name, p);
  }
  return p;
}

async function loadHeights(url: string, h: GeoMeta["height"]): Promise<Float32Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = await res.arrayBuffer();
  const n = h.width * h.height;
  const enc = h.encoding.toLowerCase();
  const scale = (v: number, max: number) => h.min_m + (v / max) * (h.max_m - h.min_m);
  if (enc.includes("float32") || enc === "f32") {
    const out = new Float32Array(buf.slice(0, n * 4));
    if (out.length !== n) throw new Error(`expected ${n} floats, got ${out.length}`);
    return out;
  }
  if ((enc.includes("uint16") || enc === "u16") && !enc.includes("png")) {
    const dv = new DataView(buf);
    if (dv.byteLength < n * 2) throw new Error(`expected ${n * 2} bytes, got ${dv.byteLength}`);
    const out = new Float32Array(n);
    for (let k = 0; k < n; k++) out[k] = scale(dv.getUint16(k * 2, true), 65535);
    return out;
  }
  if (enc.includes("png")) {
    const img = await decodeGreyPng(new Uint8Array(buf));
    if (img.width * img.height !== n) throw new Error(`PNG is ${img.width}x${img.height}, meta says ${h.width}x${h.height}`);
    const max = img.depth === 16 ? 65535 : 255;
    const out = new Float32Array(n);
    for (let k = 0; k < n; k++) out[k] = scale(img.data[k], max);
    return out;
  }
  throw new Error(`unknown height encoding "${h.encoding}"`);
}

/** Minimal PNG reader for 8- or 16-bit greyscale, non-interlaced (the heightmap format). */
async function decodeGreyPng(bytes: Uint8Array): Promise<{ width: number; height: number; depth: number; data: Uint16Array }> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0) !== 0x89504e47) throw new Error("not a PNG");
  let off = 8;
  let width = 0;
  let height = 0;
  let depth = 0;
  let colour = -1;
  const idat: Uint8Array[] = [];
  while (off < bytes.length) {
    const len = dv.getUint32(off);
    const type = String.fromCharCode(...bytes.subarray(off + 4, off + 8));
    const body = bytes.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      const h = new DataView(body.buffer, body.byteOffset, body.byteLength);
      width = h.getUint32(0);
      height = h.getUint32(4);
      depth = body[8];
      colour = body[9];
      if (body[12] !== 0) throw new Error("interlaced PNG not supported");
    } else if (type === "IDAT") idat.push(body);
    else if (type === "IEND") break;
    off += 12 + len;
  }
  if (colour !== 0 || (depth !== 8 && depth !== 16)) throw new Error(`PNG must be 8/16-bit grey (colour ${colour}, depth ${depth})`);
  const joined = new Uint8Array(idat.reduce((s, c) => s + c.length, 0));
  let p = 0;
  for (const c of idat) {
    joined.set(c, p);
    p += c.length;
  }
  const raw = new Uint8Array(await new Response(new Blob([joined]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());
  const bpp = depth / 8;
  const stride = width * bpp;
  const pix = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const ft = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const row = pix.subarray(y * stride, (y + 1) * stride);
    const up = y > 0 ? pix.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? row[x - bpp] : 0;
      const b = up ? up[x] : 0;
      const c = up && x >= bpp ? up[x - bpp] : 0;
      let v = src[x];
      if (ft === 1) v += a;
      else if (ft === 2) v += b;
      else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) {
        const pp = a + b - c;
        const pa = Math.abs(pp - a);
        const pb = Math.abs(pp - b);
        const pc = Math.abs(pp - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      row[x] = v & 0xff;
    }
  }
  const data = new Uint16Array(width * height);
  for (let k = 0; k < data.length; k++) data[k] = depth === 16 ? (pix[k * 2] << 8) | pix[k * 2 + 1] : pix[k];
  return { width, height, depth, data };
}

/**
 * Texture coordinates (0..1, three.js convention: u east, v north, v = 0 at the south edge) of the
 * point (x, y). Values outside 0..1 lie outside the extent. Pass `extent` for a layer with its own
 * extent (layers.aerial_inset.extent_m).
 */
export function uvForXY(geo: Geo, x: number, y: number, extent: Extent = geo.meta.extent_m): { u: number; v: number } {
  const e = extent;
  return { u: (x - e.xmin) / (e.xmax - e.xmin), v: (y - e.ymin) / (e.ymax - e.ymin) };
}

/** Inverse of uvForXY: target-relative metres of texture coordinate (u, v). */
export function xyForUV(geo: Geo, u: number, v: number, extent: Extent = geo.meta.extent_m): { x: number; y: number } {
  const e = extent;
  return { x: e.xmin + u * (e.xmax - e.xmin), y: e.ymin + v * (e.ymax - e.ymin) };
}

/**
 * Terrain height at (x, y) in the heightmap's own metres (min_m..max_m as encoded), bilinear,
 * clamped to the extent. 0 when no heightmap is loaded.
 */
export function heightAt(geo: Geo, x: number, y: number): number {
  const H = geo.heights;
  if (!H || geo.width < 2 || geo.height < 2) return 0;
  const { u, v } = uvForXY(geo, x, y);
  const fx = Math.min(Math.max(u, 0), 1) * (geo.width - 1);
  const fy = Math.min(Math.max(1 - v, 0), 1) * (geo.height - 1); // row 0 = north
  const x0 = Math.min(Math.floor(fx), geo.width - 2);
  const y0 = Math.min(Math.floor(fy), geo.height - 2);
  const tx = fx - x0;
  const ty = fy - y0;
  const w = geo.width;
  const h00 = H[y0 * w + x0];
  const h10 = H[y0 * w + x0 + 1];
  const h01 = H[(y0 + 1) * w + x0];
  const h11 = H[(y0 + 1) * w + x0 + 1];
  return (h00 * (1 - tx) + h10 * tx) * (1 - ty) + (h01 * (1 - tx) + h11 * tx) * ty;
}

/**
 * Terrain height at (x, y) in the episode's altitude frame (alt = 0 on the simulator's flat ground):
 * heightAt(x, y) - heightAt(0, 0) + ground_alt_offset_m. The zurich heightmap is already stored in
 * that frame (its target sample equals the offset), so this equals heightAt there; it also stays
 * right for a heightmap stored in absolute metres. Use it to place terrain under a replay.
 */
export function groundAlt(geo: Geo, x: number, y: number): number {
  return heightAt(geo, x, y) - heightAt(geo, 0, 0) + (geo.meta.ground_alt_offset_m ?? 0);
}
