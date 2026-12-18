// Top-down map of one episode in the target frame (x east, y north of the target, metres; north up,
// equal aspect). Simulated Zurich episodes sit on the OpenStreetMap layer cropped around the path;
// every other episode (real flights, Gazebo, ArduPilot) gets a relative grid in metres, no basemap.
//
// Marks: true path (ink; played part solid, the rest faint so the resting frame shows the whole run),
// the path the autopilot believes (thin, --gap-believed), one dot per policy decision (--gap-computed),
// the start ring, the 10 m target circle (--gap-target), t = 0, the UAV with its true heading, a scale
// bar and a north arrow. Static marks are painted once per layout / theme / episode into an offscreen
// layer; each clock tick blits it and paints only the played part.
import { useEffect, useMemo, useRef, useState } from "react";
import { createSample, sampleAt, type Episode } from "../../lib/flight/episode";
import { geoUrl, type Geo } from "../../lib/flight/geo";
import { metres, sec } from "../../lib/gap/format";
import {
  alpha,
  blit,
  label,
  makeLayer,
  niceStep,
  num,
  onFontsReady,
  sizeCanvas,
  ticks,
  usePalette,
  useSize,
  type Layer,
  type Palette,
} from "./parts/canvas";
import {
  closestApproach,
  compass16,
  decisionTimes,
  entryMarkTime,
  entryPrintTime,
  isReal,
  spawnBearing,
  startRing,
} from "./parts/info";
import { Credit } from "./parts/Attribution";
import type { ConsoleChildProps } from "./types";

const TARGET_R = 10;

interface Bounds {
  xmin: number;
  xmax: number;
  ymin: number;
  ymax: number;
}

/** Bounds of what the map must show: the true path, the target circle and the start point. */
function pathBounds(ep: Episode): Bounds {
  const b = {
    xmin: -TARGET_R * 1.6,
    xmax: TARGET_R * 1.6,
    ymin: -TARGET_R * 1.6,
    ymax: TARGET_R * 1.6,
  };
  const { x, y } = ep.true;
  for (let i = 0; i < x.length; i++) {
    if (x[i] < b.xmin) b.xmin = x[i];
    if (x[i] > b.xmax) b.xmax = x[i];
    if (y[i] < b.ymin) b.ymin = y[i];
    if (y[i] > b.ymax) b.ymax = y[i];
  }
  return b;
}

/** The figure's takeaway, for screen readers (16-point directions, as in the captions). */
function mapSummary(ep: Episode): string {
  const ring = startRing(ep);
  const from = `from ${metres(ring.r, ring.r >= 100 ? 0 : 1)} ${compass16(spawnBearing(ep))} of the target`;
  const entry = entryPrintTime(ep);
  if (ep.outcome === "success" && entry)
    return `Top-down map: the UAV flies ${from} and enters the 10 m target circle ${entry.table6 ? `in ${sec(entry.t)}` : `at ${sec(entry.t)}`}. The path the autopilot believes is drawn thin beside the true path.`;
  const c = closestApproach(ep);
  return `Top-down map: the UAV flies ${from}, passes ${metres(c.d)} from the target at ${sec(c.t)} and drifts away without entering the 10 m circle.`;
}

// ---------------------------------------------------------------------------------------------
// Basemap: the OSM layer cropped once per (episode, theme) around the path. The 4096 px source is
// about 64 MB decoded, so only a crop is kept, and it is closed when replaced.

const blobCache = new Map<string, Promise<Blob>>();
function fetchBlob(url: string): Promise<Blob> {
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

interface Basemap {
  image: ImageBitmap;
  /** Metres covered by the image. */
  area: Bounds;
}

function cropArea(geo: Geo, b: Bounds): Bounds {
  const e = geo.meta.extent_m;
  const cx = (b.xmin + b.xmax) / 2;
  const cy = (b.ymin + b.ymax) / 2;
  const side = Math.min(
    e.xmax - e.xmin,
    2.4 * Math.max(b.xmax - b.xmin, b.ymax - b.ymin) + 80,
  );
  return {
    xmin: Math.max(e.xmin, cx - side / 2),
    xmax: Math.min(e.xmax, cx + side / 2),
    ymin: Math.max(e.ymin, cy - side / 2),
    ymax: Math.min(e.ymax, cy + side / 2),
  };
}

async function loadBasemap(
  geo: Geo,
  dark: boolean,
  b: Bounds,
): Promise<Basemap> {
  const file = dark ? geo.meta.layers.map.dark : geo.meta.layers.map.light;
  const textures = (geo.meta.textures ?? {}) as Record<string, { px?: number }>;
  const px = textures[file]?.px ?? 4096;
  const e = geo.meta.extent_m;
  const ppm = px / (e.xmax - e.xmin);
  const area = cropArea(geo, b);
  const sx = Math.round((area.xmin - e.xmin) * ppm);
  const sy = Math.round((e.ymax - area.ymax) * ppm); // row 0 = north
  const sw = Math.max(1, Math.round((area.xmax - area.xmin) * ppm));
  const sh = Math.max(1, Math.round((area.ymax - area.ymin) * ppm));
  const blob = await fetchBlob(geoUrl(geo, file));
  const max = 2048;
  const k = Math.min(1, max / Math.max(sw, sh));
  let image: ImageBitmap;
  try {
    image =
      k < 1
        ? await createImageBitmap(blob, sx, sy, sw, sh, {
            resizeWidth: Math.round(sw * k),
            resizeHeight: Math.round(sh * k),
            resizeQuality: "high",
          })
        : await createImageBitmap(blob, sx, sy, sw, sh);
  } catch {
    image = await createImageBitmap(blob, sx, sy, sw, sh);
  }
  // Snap the covered area to the pixels actually cut.
  return {
    image,
    area: {
      xmin: e.xmin + sx / ppm,
      xmax: e.xmin + (sx + sw) / ppm,
      ymax: e.ymax - sy / ppm,
      ymin: e.ymax - (sy + sh) / ppm,
    },
  };
}

// ---------------------------------------------------------------------------------------------

interface Geometry {
  s: number; // px per metre
  X: (x: number) => number;
  Y: (y: number) => number;
  /** Screen polyline of the true / believed path, one point per sample. */
  tx: Float32Array;
  ty: Float32Array;
  bx: Float32Array;
  by: Float32Array;
  /** 1 where the believed path jumps more than BREAK_M from the previous sample (an estimator
   *  reset or lane switch): the line is broken there instead of drawn as a long straight chord. */
  bBreak: Uint8Array;
  decisions: { t: number; x: number; y: number }[];
}

/** A believed-position jump larger than this between two 10 Hz samples is a reset, not motion. */
const BREAK_M = 15;

/** Stroke the believed polyline from sample 0 to `last`, broken at resets. */
function believedPath(ctx: CanvasRenderingContext2D, g: Geometry, last: number) {
  ctx.beginPath();
  ctx.moveTo(g.bx[0], g.by[0]);
  for (let k = 1; k <= last; k++) {
    if (g.bBreak[k]) ctx.moveTo(g.bx[k], g.by[k]);
    else ctx.lineTo(g.bx[k], g.by[k]);
  }
}

export default function MapView({
  ep,
  clock,
  geo,
  compact,
  title,
}: ConsoleChildProps & {
  /** Optional title at the start of the legend row, e.g. "Flight track". */
  title?: string;
}) {
  const [wrap, size] = useSize<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [themeV, setThemeV] = useState(0);
  const pal = usePalette(() => setThemeV((v) => v + 1));
  const [dark, setDark] = useState(false);
  const [basemap, setBasemap] = useState<Basemap | null>(null);
  const layer = useRef<Layer | null>(null);
  const overlay = useRef<Layer | null>(null);
  const geom = useRef<Geometry | null>(null);
  const sample = useRef(createSample());
  const paintRef = useRef<(t: number) => void>(() => {});
  // Height of the overlaid legend: it wraps to two or three rows in narrow consoles, and the fit
  // keeps the plot below it.
  const legendRef = useRef<HTMLDivElement>(null);
  const [legendH, setLegendH] = useState(0);
  useEffect(() => {
    const el = legendRef.current;
    if (compact || !el) {
      setLegendH(0);
      return;
    }
    const ro = new ResizeObserver(() => setLegendH(Math.ceil(el.offsetHeight)));
    ro.observe(el);
    setLegendH(Math.ceil(el.offsetHeight));
    return () => ro.disconnect();
  }, [compact]);

  const bounds = useMemo(() => pathBounds(ep), [ep]);
  const summary = useMemo(() => mapSummary(ep), [ep]);
  const real = isReal(ep);
  const showBase = !!geo && !real;

  useEffect(() => {
    setDark(pal.current?.dark ?? false);
  }, [themeV, pal]);

  // Basemap crop for the current episode and theme. A crop that arrives after its request was
  // superseded is closed at once; the crop in state is closed only after a newer one (or none) has
  // replaced it and the static layer has been repainted (see below), never while it may be drawn.
  useEffect(() => {
    if (!showBase || !geo) {
      setBasemap(null);
      return;
    }
    let live = true;
    loadBasemap(geo, dark, bounds)
      .then((b) => {
        if (live) setBasemap(b);
        else b.image.close();
      })
      .catch(() => {
        // Keep the previous crop on a failed reload rather than flashing an empty map.
      });
    return () => {
      live = false;
    };
  }, [geo, showBase, dark, bounds]);
  const shownBitmap = useRef<ImageBitmap | null>(null);

  // Static layer and geometry: once per size, theme, episode, basemap.
  useEffect(() => {
    const p = pal.current;
    const cv = canvas.current;
    if (!p || !cv || size.w < 10 || size.h < 10) return;
    const { w, h } = size;
    const pad = compact ? 14 : 18;
    // Below the overlaid legend (8 px from the top edge, then 8 px clear); compact: the legend
    // sits above the map.
    const top = compact ? 12 : Math.max(40, legendH + 16);
    const bw = bounds.xmax - bounds.xmin;
    const bh = bounds.ymax - bounds.ymin;
    // Reserved, outside the data extent: a right column for the north arrow, a bottom band for
    // the scale bar (and the attribution over the basemap).
    const padR = pad + 22;
    const bottom = showBase ? 44 : 36; // attribution band only over the basemap
    const s = Math.min((w - pad - padR) / bw, (h - top - pad - bottom) / bh);
    const mx = (bounds.xmin + bounds.xmax) / 2;
    const my = (bounds.ymin + bounds.ymax) / 2;
    const cx = pad + (w - pad - padR) / 2;
    const cy = top + (h - top - bottom) / 2;
    const X = (x: number) => cx + (x - mx) * s;
    const Y = (y: number) => cy - (y - my) * s;
    const n = ep.t.length;
    const g: Geometry = {
      s,
      X,
      Y,
      tx: new Float32Array(n),
      ty: new Float32Array(n),
      bx: new Float32Array(n),
      by: new Float32Array(n),
      bBreak: new Uint8Array(n),
      decisions: [],
    };
    for (let i = 0; i < n; i++) {
      g.tx[i] = X(ep.true.x[i]);
      g.ty[i] = Y(ep.true.y[i]);
      g.bx[i] = X(ep.est.x[i]);
      g.by[i] = Y(ep.est.y[i]);
      if (
        i > 0 &&
        Math.hypot(ep.est.x[i] - ep.est.x[i - 1], ep.est.y[i] - ep.est.y[i - 1]) > BREAK_M
      )
        g.bBreak[i] = 1;
    }
    const tmp = createSample();
    for (const t of decisionTimes(ep)) {
      sampleAt(ep, t, tmp);
      g.decisions.push({ t, x: X(tmp.true.x), y: Y(tmp.true.y) });
    }
    geom.current = g;

    const L = makeLayer(w, h, undefined, layer.current);
    if (!L) return;
    layer.current = L;
    const O = makeLayer(w, h, undefined, overlay.current);
    if (!O) return;
    overlay.current = O;
    paintStatic(L.ctx, O.ctx, w, h, top, p, g, ep, basemap, compact ?? false);
    sizeCanvas(cv, w, h);
    paintRef.current(clock.t);
  }, [size, themeV, ep, basemap, compact, bounds, clock, pal, showBase, legendH]);

  // Close a replaced crop once the layer above has been repainted without it (effects run in
  // order), and the last one on unmount.
  useEffect(() => {
    const prev = shownBitmap.current;
    shownBitmap.current = basemap?.image ?? null;
    if (prev && prev !== shownBitmap.current) prev.close();
  }, [basemap]);
  useEffect(
    () => () => {
      shownBitmap.current?.close();
      shownBitmap.current = null;
    },
    [],
  );

  // Per-frame paint.
  useEffect(() => {
    const entryT = entryMarkTime(ep);
    paintRef.current = (t: number) => {
      const cv = canvas.current;
      const L = layer.current;
      const g = geom.current;
      const p = pal.current;
      if (!cv || !L || !g || !p) return;
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(L.ratio, 0, 0, L.ratio, 0, 0);
      ctx.clearRect(0, 0, L.w, L.h);
      blit(ctx, L);
      const s = sampleAt(ep, t, sample.current);
      const i = s.i;
      const entered = entryT !== null && t >= entryT;

      if (entered) {
        ctx.beginPath();
        ctx.arc(g.X(0), g.Y(0), TARGET_R * g.s, 0, Math.PI * 2);
        ctx.fillStyle = alpha(p.target, 0.22);
        ctx.fill();
      }

      ctx.lineJoin = "round";
      ctx.lineCap = "round";

      // Continue from the interpolated position, underneath both played tracks.
      if (!real && i + 1 < g.tx.length) {
        ctx.strokeStyle = alpha(p.muted, 0.52);
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        ctx.moveTo(g.X(s.true.x), g.Y(s.true.y));
        for (let k = i + 1; k < g.tx.length; k++) ctx.lineTo(g.tx[k], g.ty[k]);
        ctx.stroke();
      }

      // Believed path, played part.
      ctx.strokeStyle = p.believed;
      ctx.lineWidth = 1.25;
      believedPath(ctx, g, i);
      if (!(i + 1 < g.bBreak.length && g.bBreak[i + 1]))
        ctx.lineTo(g.X(s.est.x), g.Y(s.est.y));
      ctx.stroke();

      // Actual, played part.
      ctx.strokeStyle = p.true;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(g.tx[0], g.ty[0]);
      for (let k = 1; k <= i; k++) ctx.lineTo(g.tx[k], g.ty[k]);
      ctx.lineTo(g.X(s.true.x), g.Y(s.true.y));
      ctx.stroke();

      // Decisions made so far.
      for (const d of g.decisions) {
        if (d.t > t) break;
        ctx.beginPath();
        ctx.arc(d.x, d.y, 2.75, 0, Math.PI * 2);
        ctx.fillStyle = p.computed;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = p.bg;
        ctx.stroke();
      }

      if (overlay.current) blit(ctx, overlay.current);

      // Same silhouette for both headings. The blue outline stays visible at overlap.
      const heading = (pose: typeof s.true, ghost: boolean) => {
        ctx.save();
        ctx.translate(g.X(pose.x), g.Y(pose.y));
        ctx.rotate((pose.yaw * Math.PI) / 180);
        if (ghost) ctx.scale(1.3, 1.3);
        ctx.beginPath();
        ctx.moveTo(0, -8);
        ctx.lineTo(5.5, 6);
        ctx.lineTo(0, 3);
        ctx.lineTo(-5.5, 6);
        ctx.closePath();
        ctx.lineJoin = "round";
        ctx.strokeStyle = p.bg;
        ctx.lineWidth = ghost ? 3 : 2;
        ctx.stroke();
        if (ghost) {
          ctx.strokeStyle = p.believed;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        } else {
          ctx.fillStyle = p.true;
          ctx.fill();
        }
        ctx.restore();
      };
      heading(s.true, false);
      heading(s.est, true);

      // Target ring stroked again on top, so the UAV arrow never hides it at entry.
      ctx.beginPath();
      ctx.arc(g.X(0), g.Y(0), TARGET_R * g.s, 0, Math.PI * 2);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = p.target;
      ctx.stroke();
    };
    paintRef.current(clock.t);
  }, [ep, clock, pal, real]);

  useEffect(() => clock.subscribe((t) => paintRef.current(t)), [clock]);
  useEffect(() => onFontsReady(() => setThemeV((v) => v + 1)), []);

  // Legend: over the map, kept clear of the north arrow at the top right; on phones a row above
  // the map, so it never covers the start ring.
  const legend = (
    <div
      ref={compact ? undefined : legendRef}
      className={
        "bg-background text-muted-foreground pointer-events-none flex items-center gap-2 whitespace-nowrap px-2 py-1 text-xs " +
        (compact
          ? "border-gap-rule border-b px-3 py-2"
          : "absolute top-2 left-2 max-w-[calc(100%-3rem)]")
      }
    >
      {title && <span className="text-foreground font-medium">{title}</span>}
      <span className="inline-flex items-center gap-1.5">
        <svg width="16" height="8" aria-hidden="true">
          <line x1="1" y1="4" x2="15" y2="4" stroke="var(--gap-true)" strokeWidth="2" strokeLinecap="round" />
        </svg>
        Actual
      </span>
      <span className="inline-flex items-center gap-1.5">
        <svg width="16" height="8" aria-hidden="true">
          <line x1="1" y1="4" x2="15" y2="4" stroke="var(--gap-believed)" strokeWidth="1.25" strokeLinecap="round" />
        </svg>
        Belief
      </span>
      <span className="inline-flex items-center gap-1.5">
        <svg width="8" height="8" aria-hidden="true">
          <circle cx="4" cy="4" r="3" fill="var(--gap-computed)" />
        </svg>
        Decision
      </span>
    </div>
  );

  return (
    <div className="flex h-full w-full flex-col">
      {compact && legend}
      <div ref={wrap} className="relative min-h-0 w-full flex-1">
        <canvas
          ref={canvas}
          className="absolute inset-0 h-full w-full"
          role="img"
          aria-label={summary}
        />
        {!compact && legend}
        {showBase && basemap && geo && (
          <span className="bg-background text-muted-foreground pointer-events-none absolute right-0 bottom-0 px-1.5 py-0.5 text-xs">
            {/* A tab stop of its own: the 3-D view credits OpenStreetMap only on its Map layer. */}
            <Credit text={geo.meta.attribution.osm} osm={geo.meta.attribution.osm} />
          </span>
        )}
      </div>
    </div>
  );
}

function paintStatic(
  ctx: CanvasRenderingContext2D,
  /** Transparent overlay for labels, north arrow and scale bar: blitted over the played path. */
  oc: CanvasRenderingContext2D,
  w: number,
  h: number,
  top: number,
  p: Palette,
  g: Geometry,
  ep: Episode,
  base: Basemap | null,
  compact: boolean,
) {
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, w, h);

  // Ground: map crop, or a relative grid in metres. A closed bitmap (width 0) is skipped rather than
  // drawn (drawImage would throw) and rather than replaced by the grid (a metre grid would flash).
  let gridStep = 0;
  if (base && base.image.width > 0) {
    const a = base.area;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      base.image,
      g.X(a.xmin),
      g.Y(a.ymax),
      (a.xmax - a.xmin) * g.s,
      (a.ymax - a.ymin) * g.s,
    );
  } else if (!base) {
    const xmin = (0 - g.X(0)) / g.s;
    const xmax = (w - g.X(0)) / g.s;
    const ymax = (g.Y(0) - 0) / g.s;
    const ymin = (g.Y(0) - h) / g.s;
    const step = niceStep(Math.max(xmax - xmin, ymax - ymin), compact ? 4 : 6);
    gridStep = step;
    ctx.lineWidth = 1;
    ctx.strokeStyle = alpha(p.rule, 0.8);
    ctx.beginPath();
    for (const x of ticks(xmin, xmax, step)) {
      const px = Math.round(g.X(x)) + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
    }
    for (const y of ticks(ymin, ymax, step)) {
      const py = Math.round(g.Y(y)) + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(w, py);
    }
    ctx.stroke();
    // No tick labels: the scale bar below spans one grid cell, as on the other maps of the page.
  }

  const X0 = g.X(0);
  const Y0 = g.Y(0);

  // Start ring (solid hairline: a reference, not an assumption).
  // Clipped below the legend row, so it never runs under the legend.
  const ring = startRing(ep);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, top, w, h - top);
  ctx.clip();
  ctx.beginPath();
  ctx.arc(X0, Y0, ring.r * g.s, 0, Math.PI * 2);
  ctx.lineWidth = 1;
  ctx.strokeStyle = p.muted;
  ctx.stroke();
  ctx.restore();

  // Target circle, 10 m.
  ctx.beginPath();
  ctx.arc(X0, Y0, TARGET_R * g.s, 0, Math.PI * 2);
  ctx.fillStyle = alpha(p.target, 0.12);
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = p.target;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(X0, Y0, 1, 0, Math.PI * 2);
  ctx.fillStyle = p.target;
  ctx.fill();

  const n = g.tx.length;
  // t = 0: where the attack starts.
  const i0 = Math.max(
    0,
    ep.t.findIndex((t) => t >= 0),
  );
  const sx = g.tx[i0];
  const sy = g.ty[i0];
  ctx.beginPath();
  ctx.arc(sx, sy, 3.5, 0, Math.PI * 2);
  ctx.fillStyle = p.true;
  ctx.fill();

  // Labels. Place each where it does not sit on the path, inside the frame.
  // Does a label box sit on either path? (Counts samples inside the box, padded.)
  const onPath = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    from = 0,
  ) => {
    for (let k = from; k < n; k++) {
      const a =
        g.tx[k] >= x0 - 3 &&
        g.tx[k] <= x1 + 3 &&
        g.ty[k] >= y0 - 3 &&
        g.ty[k] <= y1 + 3;
      const b =
        g.bx[k] >= x0 - 2 &&
        g.bx[k] <= x1 + 2 &&
        g.by[k] >= y0 - 2 &&
        g.by[k] <= y1 + 2;
      if (a || b) return true;
    }
    return false;
  };
  // How many path samples (true and believed) fall in a label box: used to pick the least covered
  // spot when no spot is clear (paths that loop around the target or cross the start ring).
  const hits = (x0: number, y0: number, x1: number, y1: number, from = 0) => {
    let c = 0;
    for (let k = from; k < n; k++) {
      if (g.tx[k] >= x0 - 3 && g.tx[k] <= x1 + 3 && g.ty[k] >= y0 - 3 && g.ty[k] <= y1 + 3) c++;
      if (g.bx[k] >= x0 - 2 && g.bx[k] <= x1 + 2 && g.by[k] >= y0 - 2 && g.by[k] <= y1 + 2) c++;
    }
    return c;
  };
  const startAng = Math.atan2(sy - Y0, sx - X0);
  // Boxes of the labels already drawn, so later labels never sit on them.
  const placed: [number, number, number, number][] = [];
  // North arrow (top right) and scale bar (bottom left): their reserved boxes come first.
  const nx = w - 18;
  const ny = Math.max(58, top + 18);
  const sTarget = Math.min(w * 0.22, 140);
  const sLen =
    gridStep > 0 && gridStep * g.s <= w * 0.45 ? gridStep : niceStep(sTarget / g.s, 1);
  const sPx = sLen * g.s;
  const bx0 = 14;
  const by0 = h - 30;
  placed.push([nx - 9, ny - 15, nx + 9, ny + 19], [bx0 - 4, by0 - 7, bx0 + sPx + 4, by0 + 18]);
  const overlaps = (x0: number, y0: number, x1: number, y1: number) =>
    placed.some(([a0, b0, a1, b1]) => x0 < a1 + 4 && x1 > a0 - 4 && y0 < b1 + 2 && y1 > b0 - 2);
  {
    // t = 0: outward from the target along the radius through the start, so the start ring (which
    // passes through the start point) never runs through the text. Where the frame edge cuts that
    // off: just inside the ring, to either side of the path; then above or below.
    oc.font = `400 14px ${p.font}`;
    const tw0 = oc.measureText("t = 0").width;
    const rr = ring.r * g.s;
    const rot = (a: number): [number, number] => [Math.cos(startAng + a), Math.sin(startAng + a)];
    // [direction, clamp x into the frame, extra distance]
    const dirs: [number, number, boolean, number][] = [
      [...rot(0), false, 0],
      [...rot(Math.PI - 0.6), false, 8],
      [...rot(Math.PI + 0.6), false, 8],
      [0, -1, true, 0],
      [0, 1, true, 0],
    ];
    const cands: [number, number][] = [];
    for (const [ux, uy, clamp, extra] of dirs) {
      const off = 5 + 8 + extra + Math.abs(ux) * (tw0 / 2) + Math.abs(uy) * 7;
      let lx = sx + ux * off;
      if (clamp) lx = Math.min(Math.max(lx, 8 + tw0 / 2), w - 8 - tw0 / 2);
      const ly = sy + uy * off;
      if (lx - tw0 / 2 >= 8 && lx + tw0 / 2 <= w - 8 && ly - 7 >= top + 2 && ly + 7 <= h - 30)
        cands.push([lx, ly]);
    }
    // Does the start ring cross the label box? (Corner distances to the target straddle the radius.)
    const onRing = (lx: number, ly: number) => {
      const ds = [-1, 1].flatMap((i) =>
        [-1, 1].map((j) => Math.hypot(lx + (i * (tw0 / 2 + 2)) - X0, ly + j * 8 - Y0)),
      );
      return Math.min(...ds) < rr && Math.max(...ds) > rr;
    };
    const offPath = (c: [number, number]) =>
      !onPath(c[0] - tw0 / 2, c[1] - 6, c[0] + tw0 / 2, c[1] + 6) &&
      !overlaps(c[0] - tw0 / 2, c[1] - 7, c[0] + tw0 / 2, c[1] + 7);
    const [lx, ly] = cands.find((c) => offPath(c) && !onRing(...c)) ??
      cands.find(offPath) ??
      cands[0] ?? [
        Math.min(Math.max(sx, 8 + tw0 / 2), w - 8 - tw0 / 2),
        Math.min(Math.max(sy - 15, top + 8), h - 30),
      ];
    label(oc, "t = 0", lx, ly, p, { align: "center", plate: true });
    placed.push([lx - tw0 / 2, ly - 7, lx + tw0 / 2, ly + 7]);
  }

  // Start ring label: along the arc near the start, inside the ring, fully in view.
  const ringText = compact
    ? `${metres(ring.r, ring.r >= 100 ? 0 : 1)}`
    : ring.label;
  oc.font = `400 14px ${p.font}`;
  const rw = oc.measureText(ringText).width;
  const inView = (x0: number, y0: number, x1: number, y1: number) =>
    x0 >= 8 && x1 <= w - 8 && y0 >= top + 4 && y1 <= h - 34;
  let ringFallback: [number, number, boolean, number] | null = null;
  let ringPlaced = false;
  ringSearch: for (let k = 1; k <= 60; k++) {
    for (const sgn of [1, -1]) {
      const a = startAng + sgn * k * 0.025;
      const rx = X0 + Math.cos(a) * ring.r * g.s;
      const ry = Y0 + Math.sin(a) * ring.r * g.s;
      if (Math.hypot(rx - sx, ry - sy) < 48) continue;
      // Inside the ring: step toward the target, then align the text away from the arc.
      const right = Math.cos(a) < 0; // arc on the left of the target: text runs to the right
      const ix = rx - Math.cos(a) * 6;
      const iy =
        ry -
        Math.sin(a) * 6 +
        (Math.sin(a) < -0.7 ? 10 : Math.sin(a) > 0.7 ? -10 : 0);
      const x0 = right ? ix : ix - rw;
      if (inView(x0, iy - 8, x0 + rw, iy + 8) && !overlaps(x0, iy - 8, x0 + rw, iy + 8)) {
        if (!onPath(x0, iy - 8, x0 + rw, iy + 8)) {
          label(oc, ringText, ix, iy, p, {
            size: 14,
            align: right ? "left" : "right",
            color: p.muted,
            plate: true,
          });
          placed.push([x0, iy - 8, x0 + rw, iy + 8]);
          ringPlaced = true;
          break ringSearch;
        }
        // No clear spot yet: keep the least covered one.
        const c = hits(x0, iy - 8, x0 + rw, iy + 8);
        if (!ringFallback || c < ringFallback[3]) ringFallback = [ix, iy, right, c];
      }
    }
  }
  if (!ringPlaced && ringFallback) {
    const [ix, iy, right] = ringFallback;
    label(oc, ringText, ix, iy, p, {
      size: 14,
      align: right ? "left" : "right",
      color: p.muted,
      plate: true,
    });
    const x0 = right ? ix : ix - rw;
    placed.push([x0, iy - 8, x0 + rw, iy + 8]);
  }

  // Target label: the first spot around the circle (listed below) clear of the last
  // 15 s of the path (where the run converges on the target), then of the whole path.
  const tr = TARGET_R * g.s;
  const tText = compact ? "target" : "target, 10 m";
  oc.font = `500 14px ${p.font}`;
  const tw = oc.measureText(tText).width;
  const tEnd = ep.t[n - 1];
  let k15 = n - 1;
  while (k15 > 0 && ep.t[k15 - 1] >= tEnd - 15) k15--;
  const far = sx < X0 ? 1 : -1;
  // Four diagonal spots just outside the circle, then the four sides, then all eight further out
  // (paths that circle the target, as in some RQ3 replays, can cover every near spot).
  const spots: [number, number, CanvasTextAlign][] = [];
  for (const gap of [6, 24]) {
    const d = (tr + gap) * Math.SQRT1_2;
    const e = tr + gap;
    const side = (k: number): CanvasTextAlign => (k > 0 ? "left" : "right");
    spots.push(
      [X0 + far * d, Y0 + d + 7, side(far)],
      [X0 + far * d, Y0 - d - 7, side(far)],
      [X0 - far * d, Y0 + d + 7, side(-far)],
      [X0 - far * d, Y0 - d - 7, side(-far)],
      [X0 + far * e, Y0 + 5, side(far)],
      [X0 - far * e, Y0 + 5, side(-far)],
      [X0, Y0 - e - 6, "center"],
      [X0, Y0 + e + 14, "center"],
    );
  }
  const box = ([lx, ly, al]: [number, number, CanvasTextAlign]) => {
    const x0 = al === "left" ? lx : al === "center" ? lx - tw / 2 : lx - tw;
    return [x0, ly - 8, x0 + tw, ly + 8] as const;
  };
  const fits = spots.filter((sp) => inView(...box(sp)));
  // Least covered spot, the end of the run (where it converges on the target) weighing most; ties
  // keep the order above.
  let spot: [number, number, CanvasTextAlign] | undefined;
  let best = Infinity;
  for (const sp of fits) {
    const c = hits(...box(sp)) + 3 * hits(...box(sp), k15) + (overlaps(...box(sp)) ? 1e6 : 0);
    if (c < best) {
      best = c;
      spot = sp;
    }
    if (c === 0) break;
  }
  if (spot)
    label(oc, tText, spot[0], spot[1], p, {
      size: 14,
      color: p.target,
      align: spot[2],
      weight: 500,
      plate: true,
    });

  // North arrow and scale bar, each on a plate (over the grid the bar spans one cell).
  oc.fillStyle = p.bg;
  oc.fillRect(nx - 9, ny - 15, 18, 34);
  oc.beginPath();
  oc.moveTo(nx, ny - 12);
  oc.lineTo(nx + 5, ny + 2);
  oc.lineTo(nx, ny - 1);
  oc.lineTo(nx - 5, ny + 2);
  oc.closePath();
  oc.fillStyle = p.fg;
  oc.fill();
  label(oc, "N", nx, ny + 12, p, { align: "center", color: p.fg, plate: true });

  oc.fillStyle = p.bg;
  oc.fillRect(bx0 - 4, by0 - 7, sPx + 8, 9);
  oc.strokeStyle = p.fg;
  oc.lineWidth = 1.5;
  oc.beginPath();
  oc.moveTo(bx0, by0 - 4);
  oc.lineTo(bx0, by0);
  oc.lineTo(bx0 + sPx, by0);
  oc.lineTo(bx0 + sPx, by0 - 4);
  oc.stroke();
  label(oc, `${num(sLen)} m`, bx0 + sPx / 2, by0 + 10, p, {
    align: "center",
    color: p.fg,
    plate: true,
  });
}
