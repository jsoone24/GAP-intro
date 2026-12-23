// Texture loading for the terrain layers. Decodes off the main thread with createImageBitmap when
// the browser supports it (flipped at decode, so the usual north-up UVs apply), and falls back to an
// <img>. `maxSize` downscales (phones get 2048 px instead of the 4096 px OSM map).
import * as THREE from "three";
import { loadGeoImage } from "../../../lib/flight/geo";

export interface TextureOptions {
  maxSize?: number;
  anisotropy?: number;
  signal?: AbortSignal;
}

async function viaBitmap(blob: Blob, maxSize?: number): Promise<ImageBitmap | null> {
  if (typeof createImageBitmap !== "function") return null;
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(blob, { imageOrientation: "flipY" });
  } catch {
    return null;
  }
  if (maxSize && bmp.width > maxSize) {
    try {
      const h = Math.round((bmp.height * maxSize) / bmp.width);
      const small = await createImageBitmap(bmp, { resizeWidth: maxSize, resizeHeight: h, resizeQuality: "high" });
      if (small.width <= maxSize) {
        bmp.close();
        return small;
      }
      small.close();
    } catch {
      /* keep the full-size bitmap */
    }
  }
  return bmp;
}

async function viaImage(blob: Blob, maxSize?: number): Promise<HTMLImageElement | HTMLCanvasElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    if (!maxSize || img.naturalWidth <= maxSize) return img;
    const c = document.createElement("canvas");
    c.width = maxSize;
    c.height = Math.round((img.naturalHeight * maxSize) / img.naturalWidth);
    const g = c.getContext("2d");
    if (!g) return img;
    g.imageSmoothingQuality = "high";
    g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Fetch and decode an sRGB image into a mipmapped texture with standard (north-up) orientation. */
export async function loadTexture(url: string, opts: TextureOptions = {}): Promise<THREE.Texture> {
  // A layer switch cancels this decode, not other users of the same request.
  const blob = await loadGeoImage(url);
  if (opts.signal?.aborted) throw new DOMException("aborted", "AbortError");
  const bmp = await viaBitmap(blob, opts.maxSize);
  let tex: THREE.Texture;
  if (bmp) {
    tex = new THREE.Texture(bmp);
    tex.flipY = false; // already flipped by createImageBitmap
  } else {
    tex = new THREE.Texture(await viaImage(blob, opts.maxSize));
    tex.flipY = true;
  }
  if (opts.signal?.aborted) {
    disposeTexture(tex);
    throw new DOMException("aborted", "AbortError");
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = opts.anisotropy ?? 1;
  tex.needsUpdate = true;
  return tex;
}

/** Free the GPU copy and, for bitmaps, the decoded pixels. */
export function disposeTexture(tex: THREE.Texture | null | undefined): void {
  if (!tex) return;
  const img = tex.image as unknown;
  tex.dispose();
  if (typeof ImageBitmap !== "undefined" && img instanceof ImageBitmap) img.close();
}
