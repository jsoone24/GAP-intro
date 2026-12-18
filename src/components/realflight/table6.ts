// RQ6, the seven tethered real flights. Paper Table 6 (camera-ready §7.6), typed here because the
// wind and gust ranges are in no data file. RealFlights.astro checks start distance, time and path
// length against public/data/corpus/rq6-real-flights.json and the time against index.json entry_t,
// and fails the build if they disagree.

export interface Table6Row {
  trial: number;
  airframe: "X500" | "S500";
  /** Initial distance to the target, m. */
  initDist: number;
  /** Time to target, s (paper Table 6). */
  time: number;
  /** Trajectory length, m. */
  pathLen: number;
  /** Average wind, m/s, low and high. */
  wind: [number, number];
  /** Gusts, m/s, low and high. */
  gusts: [number, number];
}

export const TABLE6: Table6Row[] = [
  { trial: 1, airframe: "X500", initDist: 51.4, time: 16.0, pathLen: 49.9, wind: [1.7, 2.1], gusts: [2.8, 3.1] },
  { trial: 2, airframe: "S500", initDist: 50.5, time: 12.0, pathLen: 48.3, wind: [1.9, 2.8], gusts: [2.8, 3.2] },
  { trial: 3, airframe: "S500", initDist: 50.4, time: 8.0, pathLen: 46.0, wind: [3.4, 3.9], gusts: [4.5, 6.4] },
  { trial: 4, airframe: "S500", initDist: 53.3, time: 15.0, pathLen: 54.7, wind: [3.4, 4.4], gusts: [4.7, 7.9] },
  { trial: 5, airframe: "S500", initDist: 51.3, time: 9.0, pathLen: 46.2, wind: [3.4, 4.4], gusts: [4.7, 7.9] },
  { trial: 6, airframe: "S500", initDist: 54.1, time: 22.0, pathLen: 76.5, wind: [3.4, 4.4], gusts: [4.7, 7.9] },
  { trial: 7, airframe: "S500", initDist: 52.3, time: 13.9, pathLen: 53.6, wind: [3.4, 4.4], gusts: [4.7, 7.9] },
];

/** Paper means (§7.6 text): 13.7 s to the target, 53.6 m path. */
export const TABLE6_MEAN = { time: 13.7, pathLen: 53.6 };

/** Flight-log episode id of each trial (public/data/flight/<id>.json). */
export const EPISODE_ID: Record<number, string> = {
  1: "real-x500-trial-001",
  2: "real-s500-trial-002",
  3: "real-s500-trial-003",
  4: "real-s500-trial-004",
  5: "real-s500-trial-005",
  6: "real-s500-trial-006",
  7: "real-s500-trial-007",
};

/**
 * What each clip shows, for the video's text alternative, and one plain note where the footage
 * misses part of the flight. Times are "after the attack starts" (log time). `align`: how closely
 * the clip is aligned with its log, s (0.1 unless one fit only). `offFrame`: log-time span where the
 * UAV is out of the picture, shown as a plate on the video.
 */
export const CLIP_TEXT: Record<
  number,
  { describe: string; note?: string; align?: number; offFrame?: [number, number] }
> = {
  1: {
    describe:
      "Phone video from the ground, no sound. The tethered X500 hovers above trees, then drifts across the sky as the policy steers it. From about 6.5 to 8.5 s after the attack starts the UAV leaves the frame and the camera swings; it is back in view, a small dot against the clouds, for the approach to the target.",
    note: "The camera loses the UAV from 6.5 to 8.5 s.",
    offFrame: [6.6, 8.6],
  },
  2: {
    describe:
      "Phone video from the ground, no sound. The tethered S500 is first seen through bare branches, then against a grey sky, tilting and moving across it with the tether trailing, until it enters the target region.",
  },
  3: {
    describe:
      "Phone video from the ground, no sound. The camera follows the S500 in front of trees. Timing is approximate.",
  },
  4: {
    describe:
      "Phone video from the ground, no sound. The tethered S500 hovers against a pale sky above bare trees, then tilts and moves across the sky until it enters the target region.",
  },
  5: {
    describe:
      "Phone video from the ground, no sound. The tethered S500 hovers against a pale sky above bare trees, then tilts hard and moves across the sky until it enters the target region.",
  },
  6: {
    describe:
      "Phone video from the ground, no sound. The tethered S500 hovers against a blue sky, then flies away from the camera on the longest of the seven paths, small above the treeline, until it enters the target region.",
    note: "From about 11 s the UAV is a small dot above the treeline as it flies away from the camera.",
  },
  7: {
    describe:
      "Phone video from the ground, no sound. The tethered S500 hovers high above the treeline against a blue sky, then moves toward the camera, which tilts up to follow it. The UAV leaves the frame before target entry.",
    offFrame: [12.2, 17.1],
    align: 0.2,
  },
};
