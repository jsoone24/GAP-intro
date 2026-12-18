
// The console's 3-D view: the logged flight over the terrain (simulated Zurich episodes) or over a
// 10 m reference grid (ArduPilot, Gazebo, real flights). The solid airframe is the true attitude;
// the ghost is the position and attitude the autopilot believes (est.*). Camera presets (Follow, Top,
// Side) follow the UAV; drag to orbit, double-click to return to the follow view.
//
// three.js loads lazily (./scene/engine) so the rest of the console paints first. The engine
// renders on demand (clock time, camera, size, theme, textures) and only while on screen, and
// disposes everything on unmount and on episode change.
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { prefersReducedMotion } from "../../lib/flight/clock";
import { readSeriesColors, onThemeChange } from "../../lib/flight/colors";
import { reachTime, loadFlightIndex, type Episode } from "../../lib/flight/episode";
import { loadGeo, type Geo, type GeoName } from "../../lib/flight/geo";
import { BTN, SEG_BTN, SEG_GROUP, SEG_LABEL } from "../../lib/gap/ui";
import { Credit } from "./parts/Attribution";
import { presentation } from "./scene/presentation";
import { UAV_SCALE, type Layer, type View } from "./scene/constants";
import type { SceneEngine } from "./scene/engine";
import type { ConsoleChildProps } from "./types";

const VIEW_KEY = "gap-console-view";
const VIEWS: { id: View; label: string }[] = [
  { id: "chase", label: "Follow" },
  { id: "top", label: "Top" },
  { id: "side", label: "Side" },
];
const LAYERS: { id: Layer; label: string }[] = [
  { id: "map", label: "Map" },
  { id: "aerial", label: "Aerial" },
  { id: "relief", label: "Relief" },
];

/** Terrain the episode should be drawn on, from index.json (real flights never get a basemap). */
function useGround(ep: Episode, geo: Geo | null | undefined) {
  const [ground, setGround] = useState<{ id: string; geo: Geo | null } | null>(null);
  useEffect(() => {
    let live = true;
    const fallback = ep.platform !== "real" && geo ? geo.name : null;
    loadFlightIndex()
      .then(
        (list) => (list.find((e) => e.id === ep.id)?.geo ?? null) as GeoName | null,
        () => fallback,
      )
      .then((name) => (name ? (geo && geo.name === name ? geo : loadGeo(name)) : null))
      .then(
        (g) => live && setGround((prev) => (prev && prev.id === ep.id && prev.geo === g ? prev : { id: ep.id, geo: g })),
        () => live && setGround({ id: ep.id, geo: null }),
      );
    return () => {
      live = false;
    };
  }, [ep.id, ep.platform, geo]);
  return ground && ground.id === ep.id ? ground : null;
}

/** Largest tilt difference between truth and belief during the attack, deg (for the label). */
function maxTiltGap(ep: Episode): number {
  let end = ep.t[ep.t.length - 1];
  for (const e of ep.events) if (e.type === "target_reached") end = Math.min(end, e.t);
  let m = 0;
  for (let i = 0; i < ep.t.length; i++) if (ep.t[i] >= 0 && ep.t[i] <= end) m = Math.max(m, ep.derived.tilt_err[i] ?? 0);
  return Math.round(m);
}

export default function Scene3D({
  ep,
  clock,
  geo,
  compact,
  creditFocusable = false,
}: ConsoleChildProps & {
  /** Make the credit links tab stops (when no map cell with its own credit link is mounted). */
  creditFocusable?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const beliefText = useRef<SVGTextElement>(null);
  const beliefLine = useRef<SVGLineElement>(null);
  const targetText = useRef<SVGTextElement>(null);
  const beliefPlate = useRef<SVGRectElement>(null);
  const targetPlate = useRef<SVGRectElement>(null);
  const [engine, setEngine] = useState<SceneEngine | null>(null);
  // "webgl": the renderer could not be created; "load": the 3-D code itself failed to load.
  const [failed, setFailed] = useState<"webgl" | "load" | null>(null);
  const [view, setView] = useState<View>("chase");
  const rememberView = useCallback((preset: View) => {
    setView(preset);
    try {
      sessionStorage.setItem(VIEW_KEY, preset);
    } catch {}
  }, []);
  const [layer, setLayer] = useState<Layer>(presentation ? "aerial" : "map");
  const [shown, setShown] = useState<Layer | null>(null);
  const ground = useGround(ep, geo);
  const terrain = !!ground?.geo;

  // Renderer: created once, lazily.
  useEffect(() => {
    let live = true;
    let eng: SceneEngine | null = null;
    import("./scene/engine")
      .then(({ SceneEngine }) => {
        if (!live || !host.current) return;
        const coarse = matchMedia("(pointer: coarse)").matches || window.innerWidth < 768;
        try {
          eng = new SceneEngine(host.current, {
            reducedMotion: prefersReducedMotion(),
            maxTexture: coarse ? 2048 : 4096,
            pageFraming: true,
            onView: rememberView,
            onLayerShown: setShown,
          });
        } catch (err) {
          console.warn("[scene3d] WebGL unavailable:", err);
          setFailed("webgl");
          return;
        }
        eng.setColors(readSeriesColors());
        try {
          const saved = sessionStorage.getItem(VIEW_KEY);
          if (saved === "top" || saved === "side") {
            eng.setView(saved, true);
            setView(saved);
          }
        } catch {}
        setEngine(eng);
      })
      .catch((err) => {
        console.warn("[scene3d] 3-D view could not be loaded:", err);
        if (live) setFailed("load");
      });
    return () => {
      live = false;
      eng?.dispose();
      setEngine(null);
    };
  }, [rememberView]);

  useEffect(() => {
    if (!engine || !beliefText.current || !beliefLine.current || !targetText.current || !beliefPlate.current || !targetPlate.current) return;
    engine.setOverlay({
      beliefText: beliefText.current,
      beliefLine: beliefLine.current,
      targetText: targetText.current,
      beliefPlate: beliefPlate.current,
      targetPlate: targetPlate.current,
    });
    return () => engine.setOverlay(null);
  }, [engine]);

  // A stable legend identifies the ghost at every camera angle.
  const reached = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const entry = reachTime(ep);
    const paint = (time:number) => {
      if(reached.current) reached.current.hidden = entry === null || time < entry;
    };
    paint(clock.t);
    return clock.subscribe(paint);
  }, [ep, clock]);

  // Episode and terrain.
  useEffect(() => {
    if (!engine || !ground) return;
    engine.setEpisode(ep, ground.geo);
    engine.setTime(clock.t);
  }, [engine, ep, ground, clock]);

  // Clock: paint inside the clock's own frame while playing.
  useEffect(() => {
    if (!engine) return;
    return clock.subscribe((t) => engine.setTime(t, clock.playing));
  }, [engine, clock]);

  // Theme.
  useEffect(() => {
    if (!engine) return;
    return onThemeChange(() => engine.setColors(readSeriesColors()));
  }, [engine]);

  useEffect(() => {
    engine?.setLayer(layer);
  }, [engine, layer]);

  // Offline renders in development: window.__gapScene.renderAt(t).
  useEffect(() => {
    if (!engine || !import.meta.env.DEV) return;
    const w = window as unknown as { __gapScene?: unknown };
    w.__gapScene = {
      get ready() {
        return engine.ready;
      },
      renderAt: (t: number) => engine.renderAt(t),
      setView: (v: View) => {
        setView(v);
        engine.setView(v);
      },
      setLayer: (l: Layer) => setLayer(l),
      orbit: (a: number, e: number) => engine.orbit(a, e),
      info: () => ({ ...engine.renderer.info.memory, calls: engine.renderer.info.render.calls, frame: engine.renderer.info.render.frame, triangles: engine.renderer.info.render.triangles, programs: engine.renderer.info.programs?.length ?? 0, cam: engine.cameraPosition, ghost: engine.ghostOpacity }),
    };
    return () => {
      delete w.__gapScene;
    };
  }, [engine]);

  const choose = useCallback(
    (v: View) => {
      rememberView(v);
      engine?.setView(v);
    },
    [engine, rememberView],
  );

  const onKey = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (!engine || e.target !== e.currentTarget) return;
      const k = e.key;
      if (k === "ArrowLeft") engine.orbit(-10, 0);
      else if (k === "ArrowRight") engine.orbit(10, 0);
      else if (k === "ArrowUp") engine.orbit(0, 6);
      else if (k === "ArrowDown") engine.orbit(0, -6);
      else if (k === "+" || k === "=") engine.zoom(0.85);
      else if (k === "-" || k === "_") engine.zoom(1.18);
      else if (k === "0" || k === "Home") engine.resetView();
      else return;
      e.preventDefault();
    },
    [engine],
  );

  const real = ep.platform === "real";
  const tiltGap = useMemo(() => maxTiltGap(ep), [ep]);
  const label =
    `3-D replay of the logged flight. Solid airframe: the UAV's ${real ? "attitude reconstructed from its gyro" : "true attitude"}; ` +
    `ghost: the position and attitude the autopilot believes. During the attack they differ by up to ${tiltGap}° of tilt, ` +
    (ep.outcome === "success" ? "and the UAV enters the 10 m target cylinder." : "and the UAV misses the 10 m target cylinder.");
  const descId = useId();
  useEffect(() => {
    if (!engine) return;
    engine.canvas.setAttribute("role", "img");
    engine.canvas.setAttribute("aria-label", label);
    engine.canvas.id = descId;
  }, [engine, label, descId]);

  const attribution = useMemo(() => {
    const a = ground?.geo?.meta.attribution;
    if (!a) return null;
    // The terrain mesh itself is swisstopo; the draped map adds OpenStreetMap.
    return shown === "map" || (shown === null && layer === "map") ? [a.swisstopo, a.osm] : [a.swisstopo];
  }, [ground, shown, layer]);
  const keyText = terrain ? null : real ? "Altitude relative to the attack start" : null;
  const scaleNote = `UAV ${compact ? "" : "drawn "}${UAV_SCALE}× actual size${terrain ? "" : "; 10 m grid"}`;
  const osmText = ground?.geo?.meta.attribution.osm ?? "";

  if (failed) {
    return (
      <div className="flex h-full w-full items-center justify-center p-6">
        <p className="text-sm text-muted-foreground" role="status">
          {failed === "webgl"
            ? "The 3-D view needs WebGL, which is not available in this browser."
            : "The 3-D view could not be loaded."}
        </p>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden select-none">
      <div
        ref={host}
        // Inset ring: the cell clips anything outside it (FOCUS's +2 px offset would be cut off).
        className="absolute inset-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary-accent"
        tabIndex={0}
        // A named group (a generic div may not carry a name), described by the canvas's takeaway.
        role="group"
        aria-roledescription="3-D view"
        aria-label="3-D view. Drag or use the arrow keys to turn the camera, plus and minus to zoom, 0 or double-click for the follow view."
        aria-describedby={descId}
        onKeyDown={onKey}
      />
      <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
        <g data-radius="" visibility="hidden" stroke="var(--gap-target)" strokeWidth="2">
          <line/><circle r="3" fill="var(--gap-target)"/>
          <text textAnchor="middle" stroke="var(--background)" strokeWidth="4" paintOrder="stroke" fill="var(--gap-target)" fontSize="14">r = 10 m</text>
        </g>
        <line ref={beliefLine} stroke="var(--gap-believed)" strokeWidth={1} style={{ visibility: "hidden" }} />
        {/* Labels on solid plates, like the scale and credit plates (no stroke halo). */}
        <rect ref={beliefPlate} fill="var(--background)" rx={2} style={{ visibility: "hidden" }} />
        <text ref={beliefText} className="text-sm" fill="var(--gap-believed)" style={{ visibility: "hidden" }}>
          autopilot’s belief
        </text>
        <rect ref={targetPlate} fill="var(--background)" rx={2} style={{ visibility: "hidden" }} />
        <text ref={targetText} className="text-sm" fill="var(--gap-target)" style={{ visibility: "hidden" }}>
          Target
        </text>
      </svg>

      <div className="pointer-events-none absolute top-2 left-2 flex max-w-[calc(100%-7rem)] flex-wrap items-center gap-2 rounded-md border border-border/80 bg-background/85 px-2.5 py-1 text-xs backdrop-blur-xs">
        <span className="inline-flex items-center gap-1.5 text-foreground">
          <span className="size-2 rounded-full bg-foreground" />
          Actual flight
        </span>
        <span className="inline-flex items-center gap-1.5 text-gap-believed">
          <span className="size-2 rounded-full bg-gap-believed" />
          Autopilot estimate
        </span>
      </div>

      <div hidden ref={reached} className="pointer-events-none absolute bottom-10 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-background/95 px-4 py-2 text-base font-semibold text-gap-target">Target reached</div>
      {/* One "View" disclosure in the top right corner holds the camera and ground choices, so the
          resting scene shows the flight, not a row of controls. The open panel stays in the corner,
          clear of the UAV, which the camera keeps near the centre. */}
      <ViewOptions
        view={view}
        onView={choose}
        layer={terrain ? layer : null}
        onLayer={setLayer}
        compact={compact}
      />

      {/* Scale note bottom left (on phones too, so the top keeps only the controls), credits bottom
          right; on a narrow frame the credits drop to their own line. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-x-2">
        <p className="m-0 max-w-[34ch] bg-background px-2 py-1 text-sm leading-snug text-muted-foreground">
          {scaleNote}
          {keyText ? <span className="block">{keyText}</span> : null}
        </p>
        {attribution && (
          <p className="m-0 ml-auto bg-background px-2 py-1 text-right text-xs leading-snug text-muted-foreground">
            {attribution.map((a, i) => (
              <span className="inline-block whitespace-nowrap" key={a}>
                {i > 0 ? " · " : ""}
                {/* The map cell's credit (same link) is the keyboard route while the map is mounted. */}
                <Credit text={a} osm={osmText} focusable={creditFocusable} />
              </span>
            ))}
          </p>
        )}
      </div>

      {!engine && (
        <div className="absolute inset-0 flex items-center justify-center">
          <p className="text-sm text-muted-foreground" role="status">
            Loading the 3-D view…
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * Camera and ground choices behind one "View" button (a disclosure, not a menu: the buttons inside
 * keep their pressed states). Escape or a click outside closes it and returns focus to the button.
 */
function ViewOptions({
  view,
  onView,
  layer,
  onLayer,
  compact,
}: {
  view: View;
  onView: (v: View) => void;
  /** Current ground layer, or null where there is no terrain to switch. */
  layer: Layer | null;
  onLayer: (l: Layer) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const button = SEG_BTN.replace("min-h-[42px]", "min-h-11");
  const segBtn = compact ? button.replace("px-3", "px-2") : button;
  const row = "flex items-center justify-between gap-3";
  return (
    <div
      ref={box}
      className="absolute top-2 right-2 flex flex-col items-end gap-1"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
          btn.current?.focus();
        }
      }}
    >
      <button
        ref={btn}
        type="button"
        className={BTN}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
      >
        View
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className={"transition-transform duration-(--motion-base) ease-(--motion-ease) motion-reduce:transition-none " + (open ? "rotate-180" : "")}>
          <path d="M1.5 3.5 5 7l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
      <div
        id={panelId}
        hidden={!open}
        className="border-control-border bg-background flex flex-col gap-2 border p-2"
      >
        <div className={row}>
          <span className={SEG_LABEL} aria-hidden="true">
            Camera
          </span>
          <div role="group" aria-label="Camera" className={SEG_GROUP}>
            {VIEWS.map((v) => (
              <button key={v.id} type="button" className={segBtn} aria-pressed={view === v.id} onClick={() => onView(v.id)}>
                {v.label}
              </button>
            ))}
          </div>
        </div>
        {layer && (
          <div className={row}>
            <span className={SEG_LABEL} aria-hidden="true">
              Ground
            </span>
            <div role="group" aria-label="Ground layer" className={SEG_GROUP}>
              {LAYERS.map((l) => (
                <button key={l.id} type="button" className={segBtn} aria-pressed={layer === l.id} onClick={() => onLayer(l.id)}>
                  {l.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
