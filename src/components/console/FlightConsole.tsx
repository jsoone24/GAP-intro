import { presentation } from "./scene/presentation";
// The flight console ("Two logged attacks"): one logged episode replayed on ONE SharedClock that
// drives every child. Owns episode loading, the Deploy / Training mode, the selected tab and the layout.
//
// Reading order (one grid, named areas), the same on every width:
//   1 title row      episode choice, platform, replay time
//   2 flight         the 3-D view; from 64rem the flight track (map) and the current readouts beside it
//   3 transport      Play / Restart, scrubber, speed
//   4 tabs + panel   Attack loop (default), Gyro bias, Attitude, Key events; Track (the map) below 64rem
// Below 64rem the readouts sit under the transport and the map moves into the Track tab, so the phone
// shows one scene, one bar and one panel. Camera and ground choices live in the 3-D view's "View"
// disclosure. Cells are separated by 1 px hairlines (--gap-rule). Every row has a fixed or
// content-fixed height, so nothing moves when the data arrives or when a tab changes.
//
// Motion: playback starts once when the reader has scrolled to the console (the 3-D view half in
// view after a first scroll, or nearly all in view), unless the reader prefers reduced motion; then it rests on a frame that already shows
// the outcome (target entry, or the end of a failed run). Playback pauses while the console is off
// screen and, if the reader has not taken over, resumes when it comes back.
//
// Keys: Space plays or pauses anywhere in the console except on buttons and the episode menu (the
// scrubber handles it itself). Elsewhere outside native controls and the 3-D view or events list,
// arrow keys step one policy decision and Home / End jump to the start / end.
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { SharedClock, prefersReducedMotion } from "../../lib/flight/clock";
import {
  loadEpisode,
  reachTime,
  timeRange,
  type Episode,
  type FlightIndexEntry,
} from "../../lib/flight/episode";
import { loadGeo, type Geo } from "../../lib/flight/geo";
import { ConsolePanel, ConsoleTabBar, useTabIds, type TabId } from "./ConsoleTabs";
import FlightSummary from "./FlightSummary";
import MapView from "./MapView";
import { EventHistory } from "./TelemetryStrip";
import Scene3D from "./Scene3D";
import Transport, { EpisodePicker } from "./Transport";
import CellBoundary from "./parts/CellBoundary";
import {
  fallbackLabel,
  leadInTime,
  platformLine,
  REPLAY_LEAD,
  shortLabel,
  stepDecision,
  trainedHere,
} from "./parts/info";
import { sec } from "../../lib/gap/format";
import { markStarted, togglePlay } from "./parts/playback";
import { CAPTION } from "../../lib/gap/ui";
import type { EpisodeChoice, Mode } from "./types";
// Build-time copy of the episode list (about 10 KB): labels and terrain names without a fetch.
import { episodes as INDEX_JSON } from "../../../public/data/flight/index.json";

const INDEX = INDEX_JSON as unknown as FlightIndexEntry[];

interface Props {
  /** File ids under public/data/flight/, first one shown first. */
  episodes: string[];
  initialMode?: Mode;
  /** Initial playback speed (the reader can change it). */
  speed?: number;
  /** Figure caption (what the flights are and where they come from), aligned with the console's left edge. */
  caption?: string;
  /** Second caption paragraph: the full assumed-delivery sentence (SPEC hard rule). */
  note?: string;
  /** Start playing on its own once in view (default). When false it rests on the outcome frame. */
  autoplay?: boolean;
}

function restTime(ep: Episode, reduced: boolean): number {
  const [, t1] = timeRange(ep);
  if (reduced) return reachTime(ep) ?? t1;
  return leadInTime(ep);
}

/**
 * Height of the desktop flight row (3-D | track over readouts): the viewport less 25.5rem, so the
 * title row, the scene and the transport (Play) are on screen together with room above; the tabs
 * and the panel (about 21rem more) follow below the fold on a 900 px tall window.
 */
const TOP = "clamp(26rem, calc(100svh - 26rem), 31rem)";

const GRID =
  "grid grid-cols-[minmax(0,1fr)] gap-px border-b border-gap-rule bg-gap-rule outline-none " +
  "[grid-template-areas:'head'_'scene'_'trans'_'sum'_'tabs'_'panel'] " +
  // The panel row takes its height from the panel cell (see panelSize).
  "grid-rows-[auto_auto_auto_minmax(7rem,max-content)_2.75rem_auto] sm:grid-rows-[3.75rem_auto_auto_minmax(5.75rem,max-content)_2.75rem_auto] " +
  "lg:grid-cols-[minmax(0,1.9fr)_minmax(24rem,1fr)] " +
  "lg:grid-rows-[3.75rem_calc(var(--console-top)_-_8.5rem_-_1px)_8.5rem_auto_2.75rem_auto] " +
  "lg:[grid-template-areas:'head_head'_'scene_map'_'scene_sum'_'trans_trans'_'tabs_tabs'_'panel_panel']";

const CELL = "relative min-h-0 min-w-0 overflow-hidden bg-background";

// Both data tabs share a height on desktop. Phones stack the loop and need space for the chart key.
function panelSize(tab: TabId, compact: boolean): string {
  if (tab === "loop" && compact) return " min-h-[21rem]";
  if (tab === "track") return " h-[21rem]";
  if (tab === "bias") return " h-[29rem] sm:h-[25rem] lg:h-[21rem]";
  return " h-[25rem] lg:h-[21rem]";
}

/** Title-row platform text: "Simulation · PX4 + jMAVSim"; other platforms as the RQ3 tiles name them. */
function headPlatform(ep: Episode): string {
  if (ep.platform === "px4-jmavsim") return "Simulation · PX4 + jMAVSim";
  const s = platformLine(ep);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Replay time for the title row: "t = 16.0 s", before the attack "t = −2.0 s". */
function clockText(t: number): string {
  return `t = ${sec(t)}`;
}

export default function FlightConsole({
  episodes,
  initialMode = "deploy",
  speed = 2,
  caption,
  note,
  autoplay = true,
}: Props) {
  const [clock] = useState(() => new SharedClock(-10, 60, { speed }));
  const [current, setCurrent] = useState(episodes[0]);
  const [mode, setMode] = useState<Mode>(initialMode);
  const [tab, setTab] = useState<TabId>("loop");
  const tabIds = useTabIds();
  const [ep, setEp] = useState<Episode | null>(null);
  const [failed, setFailed] = useState(false);
  const index = INDEX;
  /**
   * From 64rem: the map has its own cell beside the 3-D view; below, it is the Track tab. Starts
   * true (server HTML); the DOM order of the cells is the same either way.
   */
  const [wide, setWide] = useState(true);
  const [geo, setGeo] = useState<Geo | null>(null);
  const [compact, setCompact] = useState(false);
  const root = useRef<HTMLElement>(null);
  const sceneCell = useRef<HTMLDivElement>(null);
  const tRef = useRef<HTMLSpanElement>(null);
  const autoplayed = useRef(false);
  /** The autoplay may resume after an off-screen pause (the reader has not taken over). */
  const resumable = useRef(false);

  // Current episode -> clock range and resting frame.
  useEffect(() => {
    let live = true;
    const resume = clock.playing;
    clock.pause();
    setFailed(false);
    loadEpisode(current)
      .then((e) => {
        if (!live) return;
        const [t0, t1] = timeRange(e);
        clock.setRange(t0, t1);
        clock.seek(restTime(e, !autoplay || prefersReducedMotion()));
        setEp(e);
        presentation?.onClock(clock);
        if (resume) clock.play();
      })
      .catch(() => {
        if (!live) return;
        setFailed(true);
        setEp(null);
      });
    return () => {
      live = false;
    };
  }, [clock, current, autoplay]);

  // Terrain for simulated Zurich episodes; real flights get no basemap.
  const entry = index.find((e) => e.id === current);
  const geoName = entry?.geo ?? null;
  useEffect(() => {
    if (!geoName) {
      setGeo(null);
      return;
    }
    let live = true;
    loadGeo(geoName)
      .then((g) => live && setGeo(g))
      .catch(() => live && setGeo(null));
    return () => {
      live = false;
    };
  }, [geoName]);

  // Compact children below 48rem; the two-column layout from 64rem.
  useEffect(() => {
    const mq = matchMedia("(max-width: 47.99rem)");
    const lg = matchMedia("(min-width: 64rem)");
    const on = () => {
      setCompact(mq.matches);
      setWide(lg.matches);
    };
    on();
    mq.addEventListener("change", on);
    lg.addEventListener("change", on);
    return () => {
      mq.removeEventListener("change", on);
      lg.removeEventListener("change", on);
    };
  }, []);

  // Autoplay once the reader has scrolled to the console: the 3-D view at least half in view (or
  // half the viewport filled) after the reader has scrolled the page at least once, or nearly all in
  // view. So it neither plays unseen before the reader reaches it, nor waits for
  // the whole scene once the reader is looking at it. Not under reduced motion. Off screen it
  // pauses; if that pause interrupted the autoplay and the reader has not taken over since (pause,
  // restart, scrubbing, another episode), it resumes the next time the view comes back, so the
  // console never rests frozen mid-run.
  useEffect(() => {
    const fig = root.current;
    const scene = sceneCell.current;
    if (!fig || !scene || !ep) return;
    let ours = false; // a pause made here, not by the reader
    let offPaused = false;
    let scrolled = scrollY > 0;
    const enough = (ratio: number, visH: number, vh: number, onScreen: boolean) => {
      if (!onScreen) return false;
      if (ratio >= 0.9 || visH >= 0.7 * vh) return true;
      return scrolled && (ratio >= 0.5 || visH >= 0.5 * vh);
    };
    const go = () => {
      if (!autoplayed.current) {
        autoplayed.current = true;
        resumable.current = autoplay && !prefersReducedMotion();
        if (autoplay) {
          clock.autoplay();
          if (clock.playing) markStarted(clock);
        }
      } else if (offPaused && resumable.current && !clock.playing) {
        offPaused = false;
        clock.play();
      }
    };
    const start = new IntersectionObserver(
      ([e]) => {
        const vh = e.rootBounds?.height ?? innerHeight;
        if (enough(e.intersectionRatio, e.intersectionRect.height, vh, e.isIntersecting)) go();
      },
      { threshold: [0.25, 0.5, 0.6, 0.7, 0.8, 0.9, 1] },
    );
    // The first scroll of the page: re-check, since the observer fires only on threshold crossings.
    const onScroll = () => {
      if (scrolled) return;
      scrolled = true;
      removeEventListener("scroll", onScroll);
      const r = scene.getBoundingClientRect();
      const visH = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
      if (!autoplayed.current && enough(r.height ? visH / r.height : 0, visH, innerHeight, visH > 0)) go();
    };
    addEventListener("scroll", onScroll, { passive: true });
    const stop = new IntersectionObserver(([e]) => {
      if (e.isIntersecting || !clock.playing) return;
      ours = true;
      clock.pause();
      ours = false;
      offPaused = true;
    });
    // Any pause the reader causes (button, scrubber, keys, the end of the run) ends the autoplay.
    const unState = clock.subscribeState(() => {
      if (!clock.playing && !ours) resumable.current = false;
    });
    start.observe(scene);
    stop.observe(fig);
    return () => {
      start.disconnect();
      stop.disconnect();
      removeEventListener("scroll", onScroll);
      unState();
    };
  }, [clock, ep, autoplay]);

  useEffect(() => () => clock.pause(), [clock]);

  // Live time readout in the title row (a ref, so the console does not re-render per frame).
  useEffect(() => {
    // Until an episode loads, keep the placeholder ("t = 0.0 s"): the clock's -10 s start would widen the row.
    if (!ep) return;
    let last = "";
    const paint = (t: number) => {
      const s = clockText(t);
      if (s !== last && tRef.current) {
        last = s;
        tRef.current.textContent = s;
      }
    };
    paint(clock.t);
    return clock.subscribe(paint);
  }, [clock, ep]);

  const choices: EpisodeChoice[] = useMemo(
    () =>
      episodes.map((id, i) => {
        const e = index.find((x) => x.id === id);
        // An id missing from the list: the loaded episode names itself, the others are numbered.
        const label = e ? shortLabel(e, `Episode ${i + 1}`) : ep?.id === id ? fallbackLabel(ep) : `Episode ${i + 1}`;
        return { id, label, outcome: e?.outcome, selected: id === current };
      }),
    [episodes, index, ep, current],
  );

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!ep || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    // Native controls (buttons, the scrubber, the episode menu) keep all their keys. Other focusable
    // children (the 3-D view, the events list) keep theirs too, except Space, which plays or pauses
    // instead of scrolling the page.
    const target = e.target as HTMLElement;
    const native = target.closest(
      "button, a, select, input, textarea, [contenteditable]",
    );
    if (native && native !== e.currentTarget) return;
    const focusable = target.closest("[tabindex]");
    const inner = !!focusable && focusable !== e.currentTarget;
    const [t0, t1] = timeRange(ep);
    let next: number | null = null;
    if (e.key === " " || e.key === "Spacebar") {
      e.preventDefault();
      togglePlay(clock, ep);
      return;
    }
    if (inner) return;
    if (e.key === "ArrowRight") next = stepDecision(ep, clock.t, 1);
    else if (e.key === "ArrowLeft") next = stepDecision(ep, clock.t, -1);
    else if (e.key === "Home") next = t0;
    else if (e.key === "End") next = t1;
    if (next === null) return;
    e.preventDefault();
    clock.pause();
    clock.seek(Math.min(t1, Math.max(t0, next)));
  };

  const status = failed
    ? "The flight log could not be loaded."
    : "Loading flight data…";
  const noJs = "The replay needs JavaScript; the caption below summarizes the flights.";
  // The training view exists only where training ran (PX4 + jMAVSim).
  const trainable = trainedHere(ep ?? current);
  const shownMode: Mode = trainable ? mode : "deploy";
  const child = ep ? { ep, clock, mode: shownMode, geo, compact } : null;
  const key = ep?.id ?? "none";
  const many = choices.length > 1;
  // Track (the map tab) exists only below 64rem; wider, the map has its own cell.
  const shownTab: TabId = tab === "track" && wide ? "loop" : tab;

  const head = (
    <div
      key="head"
      className={
        "bg-background flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-3 py-2 text-sm leading-5 [grid-area:head] sm:flex-nowrap"
      }
    >
      {many ? (
        <EpisodePicker episodes={choices} onEpisode={setCurrent} label={false} />
      ) : (
        <p className="text-foreground m-0 font-medium">{REPLAY_LEAD}</p>
      )}
      {/* Phones: the platform takes a second line under the choice and the time. */}
      <p className="text-muted-foreground order-last m-0 min-w-0 basis-full sm:order-none sm:flex-1 sm:basis-auto sm:truncate">
        {ep ? headPlatform(ep) : "\u00a0"}
      </p>
      {!failed && (
        // Hidden until the episode has loaded: the clock's placeholder time belongs to no episode.
        <p
          className="text-foreground m-0 tabular-nums"
          style={ep ? undefined : { visibility: "hidden" }}
          aria-label="Replay time since the attack started"
        >
          {/* Placeholder reads as a loaded time ("t = 0.0 s") so the phone header keeps one row before the episode arrives. */}
          <span ref={tRef}>{clockText(ep ? clock.t : 0)}</span>
        </p>
      )}
    </div>
  );
  const scene = (
    <div
      key="scene"
      ref={sceneCell}
      // Below 64rem the cell never gets taller than the viewport (a phone held sideways), so the
      // whole scene fits on screen.
      className={CELL + " aspect-[3/2] max-sm:aspect-[4/3] max-[23rem]:aspect-square max-h-[calc(100svh-6rem)] w-full [grid-area:scene] sm:aspect-[16/9] lg:aspect-auto lg:max-h-none"}
    >
      {child ? (
        <CellBoundary name="3-D view" resetKey={key}>
          <Scene3D {...child} creditFocusable={!wide} />
        </CellBoundary>
      ) : (
        <Status text={status} noJs={failed ? undefined : noJs} />
      )}
    </div>
  );
  const map = (
    <div key="map" className={CELL + " hidden [grid-area:map] lg:block"}>
      {child && wide && (
        <CellBoundary name="map" resetKey={key}>
          <MapView {...child} />
        </CellBoundary>
      )}
    </div>
  );
  const sum = (
    <div key="sum" className={CELL + " [grid-area:sum]"}>
      <FlightSummary ep={ep} clock={clock} compact={compact} />
    </div>
  );
  const trans = (
    <div key="trans" className="bg-background relative min-w-0 [grid-area:trans]">
      <Transport
        ep={ep}
        epId={current}
        failed={failed}
        clock={clock}
        mode={shownMode}
        compact={compact}
        onMode={setMode}
        episodes={choices}
        onEpisode={setCurrent}
        showMode={false}
        showEpisodes={false}
      />
    </div>
  );
  const tabs = (
    <div key="tabs" className="bg-background min-w-0 [grid-area:tabs]">
      <ConsoleTabBar tab={shownTab} onTab={setTab} wide={wide} ids={tabIds} />
    </div>
  );
  const panel = (
    <div key="panel" className={CELL + " [grid-area:panel]" + panelSize(shownTab, compact)}>
      <ConsolePanel
        tab={shownTab}
        onTab={setTab}
        wide={wide}
        child={child}
        trainable={trainable}
        onMode={setMode}
        resetKey={key}
        ids={tabIds}
      />
    </div>
  );

  return (
    <figure
      ref={root}
      className={presentation ? "gap-console not-prose" : "gap-wide gap-stage not-prose my-10 [--background:var(--card)]"}
      aria-label="Flight console: replay of a logged attack"
      aria-busy={!ep && !failed}
    >
      <div
        className={presentation ? GRID + " border-t" : GRID}
        style={{ "--console-top": TOP } as CSSProperties}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        {[head, scene, map, sum, trans, tabs, panel]}
      </div>
      {ep && shownTab === "loop" && <EventHistory key={current} ep={ep} clock={clock} />}
      {(caption || note) && (
        // On the frame's outer edge, at the caption measure.
        <figcaption className={CAPTION}>
          {caption && <p className="m-0">{caption}</p>}
          {note && <p className="m-0 mt-1">{note}</p>}
        </figcaption>
      )}
    </figure>
  );
}

function Status({ text, noJs }: { text: string; noJs?: string }) {
  // Without JavaScript the loading line would never resolve: a <noscript> line replaces it.
  return (
    <div className="flex h-full w-full items-center justify-center p-6">
      <p className="gap-console-status text-muted-foreground text-sm" role="status">
        {text}
      </p>
      {noJs && (
        <noscript>
          <style>{".gap-console-status{display:none}"}</style>
          <p className="text-muted-foreground text-sm">{noJs}</p>
        </noscript>
      )}
    </div>
  );
}
