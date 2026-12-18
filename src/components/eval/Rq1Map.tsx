// RQ1 map: every attack path of a separate 1,200-episode PX4 + jMAVSim run replayed from its logs (its
// outcomes are not the RQ1 evaluation) on the OpenStreetMap layer of the simulation area, cropped to
// the 220 m spawn ring. The paths draw themselves on a figure clock: all 1,200 UAVs leave the 12
// start points together. Each method plays over ten seconds. At rest (and under reduced motion) the full ensemble shows; the replay never starts on its own. Clicking a start point keeps
// its 100 paths in focus; a segmented control shows all, reached or missed paths.
// Published rates stay independent: the corpus's own reached / missed split is log-derived, and the only RQ1
// rate on the page is the paper's (Table 3).
//
// Layers: canvas (map texture, paths and target rim), SVG (ring, start points; crisp at any size) and
// HTML (labels, buttons, scale bar, north arrow, attribution). The corpus (~190 KB gzipped) and the
// map texture load only after the island hydrates (client:visible). The figure (and its clock) is
// mounted again once the corpus is in, so the one autoplay is never spent on an empty canvas.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { pathFraction, pathIndex } from "../../lib/flight/pathTime";
import { flightDataUrl } from "../../lib/flight/episode";
import { geoUrl, loadGeo, type Geo } from "../../lib/flight/geo";
import { isDark, onThemeChange, readSeriesColors, type SeriesColors } from "../../lib/flight/colors";
import { NBSP, count } from "../../lib/gap/format";
import { FOCUS, LINK_BTN, SEG_BTN, SEG_GROUP } from "../../lib/gap/ui";
import { useFigureClock } from "../story/useFigureClock";
import Scrubber from "../story/Scrubber";
import { frozenFraction } from "./fig";

/** Half-width of the view, m (ring at 220 m, labels just outside it). */
const E = 290;
const RING = 220;
const LABEL_R = 254;
const TARGET_R = 10;
const CLOCKS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const CARDINAL: Record<number, string> = { 12: "north", 3: "east", 6: "south", 9: "west" };
const DUR = 10;

type Outcome = "all" | "reached" | "missed";

type MethodKey = "gap" | "adaptive" | "directional" | "random";

const pathNotes = {
  gap: "The original GAP flight logs were unavailable, so the map shows paths from a separate run.",
  adaptive: "In this replay, 6 of 24 Adaptive flights reached the target.",
} satisfies Partial<Record<MethodKey, string>>;

interface Tracks {
  bearing_deg: number[];
  reached: number[];
  t_reach_s: (number | null)[];
  t_end_s: number[];
  xy: number[][];
  t_s: number[][];
}
type BaselinesFile = Record<Exclude<MethodKey, "gap">, Tracks>;
interface Corpus {
  clock: Uint8Array;
  reached: Uint8Array;
  xy: Float32Array[];
  times: number[][];
  duration: number;
}

function toCorpus(e: Tracks): Corpus {
  const lastEntry = Math.max(...e.t_reach_s.map(t => t ?? 0));
  return {
    clock: Uint8Array.from(e.bearing_deg, clockOf),
    reached: Uint8Array.from(e.reached),
    xy: e.xy.map(a => Float32Array.from(a)),
    times: e.t_s,
    duration: Math.ceil(lastEntry || Math.max(...e.t_end_s)),
  };
}

const clockOf = (bearing: number) => {
  const c = Math.round(bearing / 30) % 12;
  return c === 0 ? 12 : c;
};

// Rounded so the server-rendered markup and the client agree (Math.sin can differ in the last bit).
const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
const pctX = (x: number) => `${round(50 + (x / (2 * E)) * 100, 3)}%`;
const pctY = (y: number) => `${round(50 - (y / (2 * E)) * 100, 3)}%`;
const onRing = (clock: number, rad: number) => {
  const a = (clock % 12) * (Math.PI / 6);
  return { x: round(rad * Math.sin(a), 2), y: round(rad * Math.cos(a), 2) };
};
const where = (clock: number) => (CARDINAL[clock] ? `${clock} o'clock (${CARDINAL[clock]})` : `${clock} o'clock`);

/** Map textures, cropped once per theme, kept across the figure's remount. */
const maps: { light?: HTMLCanvasElement; dark?: HTMLCanvasElement } = {};

/** Crop the map texture to the view square and keep only that. */
async function cropMap(geo: Geo, dark: boolean, sizePx: number): Promise<HTMLCanvasElement> {
  const file = dark ? geo.meta.layers.map.dark : geo.meta.layers.map.light;
  const url = geoUrl(geo, file);
  const ext = geo.meta.extent_m;
  const box = (w: number, h: number) => ({
    sx: ((-E - ext.xmin) / (ext.xmax - ext.xmin)) * w,
    sy: ((ext.ymax - E) / (ext.ymax - ext.ymin)) * h,
    sw: ((2 * E) / (ext.xmax - ext.xmin)) * w,
    sh: ((2 * E) / (ext.ymax - ext.ymin)) * h,
  });
  const out = document.createElement("canvas");
  out.width = out.height = sizePx;
  const ctx = out.getContext("2d");
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  const px = (geo.meta as unknown as { textures?: Record<string, { px?: number }> }).textures?.[file]?.px;
  let bmp: ImageBitmap | null = null;
  if (px) {
    const b = box(px, px);
    try {
      bmp = await createImageBitmap(blob, Math.round(b.sx), Math.round(b.sy), Math.round(b.sw), Math.round(b.sh), {
        resizeWidth: sizePx,
        resizeHeight: sizePx,
        resizeQuality: "high",
      });
    } catch {
      bmp = null;
    }
  }
  if (bmp) ctx?.drawImage(bmp, 0, 0);
  else {
    bmp = await createImageBitmap(blob);
    const b = box(bmp.width, bmp.height);
    if (ctx) {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bmp, b.sx, b.sy, b.sw, b.sh, 0, 0, sizePx, sizePx);
    }
  }
  bmp.close();
  return out;
}

export default function Rq1Map() {
  const [method, setMethod] = useState<MethodKey>("gap");
  const [corpora, setCorpora] = useState<Partial<Record<MethodKey, Corpus>>>({});
  const [failed, setFailed] = useState(false);
  const [geo, setGeo] = useState<Geo | null>(null);

  useEffect(() => {
    let live = true;
    fetch(flightDataUrl("corpus/rq1-gap.json"))
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<Tracks>;
      })
      .then((f) => {
        if (live) setCorpora((prev) => ({ ...prev, gap: toCorpus(f) }));
      })
      .catch(() => live && setFailed(true));
    fetch(flightDataUrl("corpus/rq1-baselines.json"))
      .then((res) => (res.ok ? (res.json() as Promise<BaselinesFile>) : null))
      .then((b) => {
        if (!live || !b) return;
        setCorpora((prev) => ({
          ...prev,
          adaptive: toCorpus(b.adaptive),
          directional: toCorpus(b.directional),
          random: toCorpus(b.random),
        }));
      })
      .catch(() => {});
    loadGeo("zurich")
      .then((g) => live && setGeo(g))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const activeCorpus = corpora[method] ?? null;
  return <MapFigure key={`${method}-${activeCorpus ? "ready" : "loading"}`} corpus={activeCorpus} method={method} onMethod={setMethod} geo={geo} failed={failed} />;
}

function MapFigure({ corpus, method, onMethod, geo, failed }: { corpus: Corpus | null; method: MethodKey; onMethod: (m: MethodKey) => void; geo: Geo | null; failed: boolean }) {
  const duration = corpus?.duration ?? 1;
  const rootRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dark = useSyncExternalStore(onThemeChange, isDark, () => false);
  const [mapTick, setMapTick] = useState(0);
  const [size, setSize] = useState(0);
  const colors = useMemo<SeriesColors | null>(() => (typeof document === "undefined" ? null : readSeriesColors()), [dark]);
  const [spawn, setSpawn] = useState<number | null>(null);
  const [outcome, setOutcome] = useState<Outcome>("all");

  const frozen = useMemo(frozenFraction, []);
  // No autoplay: the figure rests on its point (every path drawn to entry or termination); Play replays
  // the growth from 0 by hand.
  const clock = useFigureClock(rootRef, DUR, {
    noAutoplay: true,
    restTime: frozen !== null ? frozen * DUR : undefined,
  });

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setSize(Math.round(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!geo || !size) return;
    const key = dark ? "dark" : "light";
    if (maps[key]) return;
    let live = true;
    const px = Math.min(1600, Math.ceil(size * Math.min(2, window.devicePixelRatio || 1)));
    cropMap(geo, dark, px)
      .then((c) => {
        if (!live) return;
        maps[key] = c;
        setMapTick((n) => n + 1);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [geo, dark, size]);

  const missedAt = useMemo(() => {
    if (!corpus) return null;
    const set = new Set<number>();
    for (let i = 0; i < corpus.clock.length; i++) if (!corpus.reached[i]) set.add(corpus.clock[i]);
    return set;
  }, [corpus]);

  const paint = useCallback(
    (t: number) => {
      const cv = canvasRef.current;
      if (!cv || !size || !colors) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const px = Math.round(size * dpr);
      if (cv.width !== px || cv.height !== px) {
        cv.width = px;
        cv.height = px;
      }
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.fillStyle = colors.bg;
      ctx.fillRect(0, 0, size, size);
      const map = maps[colors.dark ? "dark" : "light"];
      if (map) {
        ctx.drawImage(map, 0, 0, size, size);
        // Quiet the basemap to about 40% so the paths carry the figure.
        ctx.globalAlpha = 0.6;
        ctx.fillRect(0, 0, size, size);
        ctx.globalAlpha = 1;
      }
      if (!corpus) return;

      // Locate the current pair of fixes independently for each flight.
      const sim = (t / DUR) * duration;
      const done = t >= DUR - 1e-6;
      const s = size / (2 * E);
      const cx = size / 2;
      const cy = size / 2;
      const heads: number[] = [];
      /** Stroke one path up to the replay time; returns false if it has not ended yet. */
      const one = (i: number, head: boolean): boolean => {
        const xy = corpus.xy[i];
        const n = xy.length / 2;
        const times = corpus.times[i];
        const last = pathIndex(times, sim);
        ctx.beginPath();
        ctx.moveTo(cx + xy[0] * s, cy - xy[1] * s);
        for (let k = 1; k <= last; k++) ctx.lineTo(cx + xy[2 * k] * s, cy - xy[2 * k + 1] * s);
        let hx = xy[2 * last];
        let hy = xy[2 * last + 1];
        const ended = last >= n - 1;
        if (!ended) {
          const frac = pathFraction(times, last, sim);
          hx += (xy[2 * last + 2] - hx) * frac;
          hy += (xy[2 * last + 3] - hy) * frac;
          ctx.lineTo(cx + hx * s, cy - hy * s);
        }
        ctx.stroke();
        if (head && !ended && !done) heads.push(cx + hx * s, cy - hy * s);
        return ended;
      };
      const inFocus = (i: number) =>
        (spawn === null || corpus.clock[i] === spawn) &&
        (outcome === "all" || (outcome === "reached") === (corpus.reached[i] === 1));
      const narrowed = spawn !== null || outcome !== "all";
      const n = corpus.xy.length;
      const few = spawn !== null || method !== "gap";
      const dense = Math.min(1, Math.max(0.5, size / 640));

      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      if (narrowed) {
        ctx.strokeStyle = colors.fg;
        ctx.lineWidth = 0.75;
        ctx.globalAlpha = colors.dark ? 0.012 : 0.02;
        for (let i = 0; i < n; i++) if (!inFocus(i)) one(i, false);
      }
      // Missed first, underneath: muted grey, thin and faint, an open ring where the flight stops.
      ctx.strokeStyle = colors.muted;
      ctx.lineWidth = few ? 1 : 0.6;
      ctx.globalAlpha = few ? 0.45 : dense * (outcome === "missed" ? (colors.dark ? 0.1 : 0.14) : colors.dark ? 0.035 : 0.05);
      const ends: [number, number][] = [];
      for (let i = 0; i < n; i++)
        if (!corpus.reached[i] && inFocus(i)) {
          const xy = corpus.xy[i];
          if (one(i, true)) {
            const ex = xy[xy.length - 2];
            const ey = xy[xy.length - 1];
            if (Math.abs(ex) < E && Math.abs(ey) < E) ends.push([cx + ex * s, cy - ey * s]);
          }
        }
      ctx.globalAlpha = few ? 0.8 : outcome === "missed" ? 0.5 : 0.3;
      ctx.lineWidth = 1;
      for (const [x, y] of ends) {
        ctx.beginPath();
        ctx.arc(x, y, 2.5, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Reached on top: dark ink (the physical path), thin and faint so ~1,000 paths build a density
      // gradient instead of an opaque knot; mark the first in-target samples.
      ctx.strokeStyle = colors.fg;
      ctx.lineWidth = few ? 1.25 : 0.75;
      ctx.globalAlpha = few ? 0.7 : dense * (outcome === "reached" ? (colors.dark ? 0.06 : 0.07) : colors.dark ? 0.035 : 0.045);
      const arrivals: [number, number][] = [];
      for (let i = 0; i < n; i++)
        if (corpus.reached[i] && inFocus(i)) {
          const xy = corpus.xy[i];
          if (one(i, true)) {
            const ex = xy[xy.length - 2];
            const ey = xy[xy.length - 1];
            if (Math.hypot(ex, ey) <= TARGET_R + 0.001) arrivals.push([cx + ex * s, cy - ey * s]);
          }
        }
      // Draw the rim below the arrival dots so it cannot mask first entry.
      ctx.beginPath();
      ctx.arc(cx, cy, TARGET_R * s, 0, Math.PI * 2);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = colors.bg;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = colors.target;
      ctx.globalAlpha = 0.15;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = colors.target;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      if (arrivals.length) {
        ctx.globalAlpha = few ? 1 : 0.45;
        ctx.strokeStyle = colors.bg;
        ctx.lineWidth = 1;
        const ar = few ? 2.8 : 1.6;
        for (const [ax, ay] of arrivals) {
          ctx.beginPath();
          ctx.arc(ax, ay, ar, 0, Math.PI * 2);
          ctx.fill();
          if (few) ctx.stroke();
        }
      }
      // While the replay runs: one dot per UAV still flying.
      if (heads.length) {
        ctx.fillStyle = colors.fg;
        ctx.globalAlpha = few ? 0.9 : colors.dark ? 0.35 : 0.4;
        const r = few ? 2.2 : 1.3;
        ctx.beginPath();
        for (let k = 0; k < heads.length; k += 2) {
          ctx.moveTo(heads[k] + r, heads[k + 1]);
          ctx.arc(heads[k], heads[k + 1], r, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [duration, size, colors, corpus, spawn, outcome, mapTick],
  );

  useEffect(() => {
    const id = requestAnimationFrame(() => paint(clock.t));
    const off = clock.subscribe(paint);
    return () => {
      cancelAnimationFrame(id);
      off();
    };
  }, [paint, clock]);

  const which = spawn === null ? "all 12 start points" : `start ${spawn}`;
  const readout = !missedAt
    ? failed
      ? "The path data could not be loaded."
      : `Loading ${count(method === "gap" ? 1200 : 24)} paths…`
    : outcome === "missed" && spawn !== null && !missedAt.has(spawn)
      ? `Start ${spawn}, from ${where(spawn)}: none of its logged paths missed.`
      : outcome === "all"
        ? spawn === null
          ? ""
          : `Start ${spawn}, from ${where(spawn)}: its ${method === "gap" ? 100 : 2} logged paths.`
        : outcome === "reached"
          ? `Paths from ${which} that reached the 10${NBSP}m target, drawn up to entry.`
          : `Paths from ${which} that missed. An open ring marks the endpoint.`;

  const ringLabel = onRing(4.5, RING);
  const aria =
    "Flight paths from 12 start points on a 220 m circle around the target. Each path ends at first entry into the 10 m target or an earlier flight limit.";

  return (
    // From 64rem the root spans grid rows 2-3 of the RQ1 figure (subgrid): its header (filter, legend,
    // provenance) shares row 2 with the charts' provenance line, so both drawings start on row 3.
    <div ref={rootRef} className="not-prose min-w-0 lg:col-start-1 lg:row-span-2 lg:row-start-2 lg:grid lg:grid-rows-subgrid">
      <span className="sr-only" role="status">{readout}</span>
      <div className="min-w-0">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className={SEG_GROUP} role="group" aria-label="Method trajectories">
          {([
            ["gap", "GAP"],
            ["adaptive", "Adaptive"],
            ["directional", "Directional"],
            ["random", "Random"],
          ] as const).map(([m, lab]) => (
            <button key={m} type="button" className={SEG_BTN + " px-2.5 text-xs"} aria-pressed={method === m} onClick={() => onMethod(m)}>
              {lab}
            </button>
          ))}
        </div>
        <div className={SEG_GROUP} role="group" aria-label="Show paths by outcome">
          {(["all", "reached", "missed"] as const).map((o) => (
            <button key={o} type="button" className={SEG_BTN + " px-2.5 text-xs"} aria-pressed={outcome === o} onClick={() => setOutcome(o)}>
              {o === "all" ? "All" : o === "reached" ? "Reached" : "Missed"}
            </button>
          ))}
        </div>
      </div>
      <p className="m-0 mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-hidden="true">
        <span className="inline-flex items-center gap-1.5">
          <svg width="18" height="10" viewBox="0 0 18 10">
            <path d="M1 8C6 7 11 4 17 2" fill="none" className="stroke-foreground" strokeWidth={1.5} />
          </svg>
          <span className="text-foreground">Reached</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="22" height="10" viewBox="0 0 22 10">
            <path d="M1 8C5 7 9 5 13 5" fill="none" className="stroke-muted-foreground" strokeWidth={1.5} />
            <circle cx="16.5" cy="5" r="3" fill="none" className="stroke-muted-foreground" strokeWidth={1.25} />
          </svg>
          Missed
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="14" height="14" viewBox="-7 -7 14 14">
            <circle r="5.5" className="fill-gap-target/15 stroke-gap-target" strokeWidth={1.5} />
          </svg>
          <span className="text-foreground">Target</span>
        </span>
      </p>
      </div>
      <div className="min-w-0">
      <div className="@container border border-gap-rule bg-background">
        <div ref={frameRef} className="relative aspect-square w-full overflow-hidden">
          <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" role="img" aria-label={aria} />
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            viewBox={`${-E} ${-E} ${2 * E} ${2 * E}`}
            aria-hidden="true"
          >
            <circle r={RING} fill="none" className="stroke-foreground" strokeOpacity={0.45} strokeWidth={1} strokeDasharray="0" vectorEffect="non-scaling-stroke" />
            <circle r={E / 180} className="fill-gap-target" />
            {CLOCKS.map((c) => {
              const p = onRing(c, RING);
              return (
                <circle
                  key={c}
                  cx={p.x}
                  cy={-p.y}
                  r={spawn === c ? 6 : 4.5}
                  className={spawn === null || spawn === c ? "fill-foreground" : "fill-muted-foreground"}
                />
              );
            })}
          </svg>

          {CLOCKS.map((c) => {
            const p = onRing(c, LABEL_R);
            const on = spawn === c;
            return (
              <button
                key={c}
                type="button"
                aria-pressed={on}
                aria-label={`Start ${c}, at ${where(c)}. ${on ? "Show all start points" : "Show only its paths"}.`}
                onClick={() => setSpawn(on ? null : c)}
                className={
                  "absolute flex min-h-11 min-w-11 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center " + FOCUS
                }
                style={{ left: pctX(p.x), top: pctY(p.y) }}
              >
                <span
                  className={
                    "min-w-6 border px-1 text-center text-xs leading-5 whitespace-nowrap tabular-nums " +
                    (on
                      ? "border-foreground bg-foreground font-semibold text-background"
                      : "border-control-border/60 bg-background/90 text-foreground hover:bg-muted")
                  }
                >
                  {on ? `Start${NBSP}${c}` : c}
                </span>
              </button>
            );
          })}

          <span
            className="pointer-events-none absolute -translate-y-1/2 bg-background/90 px-1 text-xs leading-4 font-medium whitespace-nowrap text-gap-target"
            style={{ left: `calc(${pctX(TARGET_R)} + 6px)`, top: `calc(${pctY(0)} + 14px)` }}
            aria-hidden="true"
          >
            target, 10{NBSP}m
          </span>
          <span
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 bg-background/85 px-1 text-xs leading-4 whitespace-nowrap text-muted-foreground"
            style={{ left: pctX(ringLabel.x), top: pctY(ringLabel.y) }}
            aria-hidden="true"
          >
            220{NBSP}m
          </span>
          <span
            className="pointer-events-none absolute top-2 left-2 flex flex-col items-center bg-background/85 px-1.5 py-1 text-xs leading-4 text-foreground"
            aria-hidden="true"
          >
            <svg width="10" height="12" viewBox="0 0 10 12" className="fill-foreground">
              <path d="M5 0 L10 12 L5 9 L0 12 Z" />
            </svg>
            N
          </span>
        <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-between gap-1 bg-background/85 px-2 py-1 text-xs">
          <span className="flex items-center gap-2 text-foreground" aria-hidden="true">
            <span className="block h-1.5 border-x border-b border-foreground" style={{ width: `${round((100 / (2 * E)) * 100, 3)}cqw` }} />
            100{NBSP}m
          </span>
          <a
            href="https://www.openstreetmap.org/copyright"
            className={"relative inline-block text-right text-muted-foreground no-underline hover:text-foreground hover:underline " + FOCUS}
          >
            {geo?.meta.attribution.osm ?? "© OpenStreetMap contributors"}
          </a>
        </div>
        </div>
        <Scrubber
          framed
          disabled={!corpus}
          clock={clock}
          what="the path replay"
          label="Simulated time since the attack started"
          toData={(time) => time / DUR * duration}
          fromData={(seconds) => seconds / duration * DUR}
        />

      </div>
      {/* Reserve the tallest note so switching methods keeps the map in place. */}
      <ul className="gap-notes grid" aria-live="polite">
        {Object.entries(pathNotes).map(([key, note]) => (
          <li key={key} className={key === method ? "col-start-1 row-start-1" : "invisible col-start-1 row-start-1"} style={{ marginTop: 0 }}>
            {note}
          </li>
        ))}
      </ul>
      {spawn !== null && (
        <div className="mt-1.5 flex items-center justify-between gap-x-3">
          <p className="m-0 text-xs text-muted-foreground tabular-nums" aria-live="polite">
            Start {spawn} ({where(spawn)})
          </p>
          <button type="button" className={LINK_BTN} onClick={() => setSpawn(null)}>
            Show all start points
          </button>
        </div>
      )}
      </div>
    </div>
  );
}
