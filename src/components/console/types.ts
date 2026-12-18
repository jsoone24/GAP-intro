// Prop contracts of the flight console's children (SPEC "Console composition"). Each child is the
// default export of its own file and can be replaced independently.
//
// Layout contract: FlightConsole gives Scene3D, MapView and LoopDiagram a cell with an explicit size
// (position: relative); fill it (h-full w-full) and never set your own outer height. TelemetryStrip
// and Transport span the full console width and set their own height.
//
// Painting contract: paint from clock.subscribe(fn(t)) (canvas, WebGL, SVG attributes via refs), not
// from per-frame React renders. useClockState(clock) for play/pause/speed UI; useClockTime(clock)
// only for tiny text readouts. Re-read colours with readSeriesColors() inside onThemeChange().
import type { SharedClock } from "../../lib/flight/clock";
import type { Episode } from "../../lib/flight/episode";
import type { Geo } from "../../lib/flight/geo";

export type Mode = "deploy" | "training";

export interface ConsoleChildProps {
  ep: Episode;
  clock: SharedClock;
  mode: Mode;
  /** Terrain and map layers for simulated Zurich episodes; null for real flights (no basemap). */
  geo?: Geo | null;
  /** True below 48rem: fewer labels, larger touch targets. */
  compact?: boolean;
}

export interface EpisodeChoice {
  /** File id: public/data/flight/<id>.json */
  id: string;
  /** Short label for the picker, e.g. "Reaches the target", "Near miss". */
  label: string;
  outcome?: "success" | "failure";
  selected: boolean;
}

export interface TransportProps extends Omit<ConsoleChildProps, "ep"> {
  /**
   * null until the episode has loaded: the transport renders from the start (server HTML included,
   * so the console has a tab stop before it hydrates), with its playback controls inert.
   */
  ep: Episode | null;
  /** Id of the episode shown or loading. */
  epId: string;
  /** The episode could not be loaded: playback controls stay inert. */
  failed?: boolean;
  onMode: (mode: Mode) => void;
  episodes: EpisodeChoice[];
  onEpisode: (id: string) => void;
  /** Show the Deploy / Training switch and its note in the bar (default true; FlightConsole moves them into its Attack loop panel). */
  showMode?: boolean;
  /** Show the episode picker in the bar (default true; FlightConsole moves it into its title row). */
  showEpisodes?: boolean;
  /** Show the playback-speed buttons (default true). */
  showSpeed?: boolean;
}
