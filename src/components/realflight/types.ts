// Props the RQ6 player gets from RealFlights.astro (built at page-build time from the paper's
// Table 6, index.json and the clip sync files).
import type { Table6Row } from "./table6";

export interface ClipInfo {
  /** Base-path-prefixed URLs. */
  mp4: string;
  webm: string;
  /** The two encodings, smaller file first (the browser takes the first it can play). */
  sources: { src: string; type: string }[];
  poster: string;
  w: number;
  h: number;
  duration: number;
  /** Clip time of the attack start: log_t = video_t - video_t0. */
  video_t0: number;
  /** Clip time of the poster frame; the figure rests on this moment. */
  poster_t: number;
  /** Log-time range the clip covers, s. */
  log_window: [number, number];
  /** Sync residual, s. */
  residual_s: number | null;
  /** How closely video and log are aligned, s (for the caption). */
  align: number;
  /** Log-time span where the UAV is out of the picture (a plate on the video), or null. */
  offFrame: [number, number] | null;
}

export interface TrialInfo {
  trial: number;
  episode: string;
  table6: Table6Row;
  /** index.json entry_t: the Table 6 time to print. */
  entryT: number;
  /** First in-target fix relative to the first bias message (Figure 8). */
  plotEntry: number;
  clip: ClipInfo | null;
  /** Background track, attack start to target entry, [x east, y north] m, about 5 Hz. */
  track: [number, number][];
  /** The log ends with zero-bias commands after entry (the attacker stopped); built from the flight file. */
  zeroAfterEntry: boolean;
  /** Text alternative for the clip and an optional visible note. */
  describe: string;
  note?: string;
}
