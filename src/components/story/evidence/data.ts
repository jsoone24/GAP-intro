// Preliminary-study data for the 02 Evidence figures and the clock-to-data time maps.
// series.json: Figures 3 and 4 recomputed from the paper subset (means and population std over 50
// simulated hovers per sensor, PX4 v1.15.4 + jMAVSim). Printed numbers come from table1.paper.
import pre from "../../../../public/data/corpus/preliminary-gyro-vs-accel.json";

import series from "./series.json";
export const FIG3 = series.fig3;
export const FIG4 = series.fig4;
export const P = pre.table1.paper;

export const GYRO_BIAS = 0.06; // rad/s, x axis
export const ACCEL_BIAS = 0.6; // m/s^2, y axis

/** Every hypothesis panel plays on one clock of this length (s). */
export const CLOCK_S = 8;

/** V1: data time -1..9 s with a slower onset. */
export const V1_T0 = -1;
export const V1_T1 = 9;
// Hold the cursor and the airframe together at each annotation. Seeking to
// an event lands at the beginning of its hold.
const onset = [[0,-1],[1,0],[1.5,0],[2,.02],[2.5,.02],[3,.04],[3.5,.04],[4.5,.10],[CLOCK_S,9]];
function interpolateOnset(value:number, column:0|1) {
  const out = 1-column;
  if(value<=onset[0][column])return onset[0][out];
  for(let i=1;i<onset.length;i++){
    const a=onset[i-1], b=onset[i];
    if(value===b[column])return b[out];
    if(value<b[column])return a[out]+(b[out]-a[out])*(value-a[column])/(b[column]-a[column]);
  }
  return onset[onset.length-1][out];
}
export const v1Time = (c:number) => interpolateOnset(c,0);
export const v1Clock = (t:number) => interpolateOnset(t,1);

/** The paper's Fig. 3 snapshot times and printed roll (deg): the V1 step stops. */
export const SNAPS = [
  { t: 0, roll: -0.1 },
  { t: 1, roll: -3.3 },
  { t: 3, roll: -0.5 },
  { t: 5, roll: -9.7 },
  { t: 7, roll: -29.6 },
  { t: 9, roll: -38.0 },
];

/** Fig. 4 data end (the last sample is averaged over fewer flights). */
export const T4_MAX = 89;

/**
 * V2 / V3: hold at 0 for 0.5 s, then the first 3 s in real time (both detection delays and the
 * accelerometer's peak fall there), then the rest of the 89 s at about 19x.
 */
export const REAL_END = 3;
export function v23Time(c: number): number {
  if (c <= 0.5) return 0;
  if (c <= 0.5 + REAL_END) return c - 0.5;
  return REAL_END + ((c - 0.5 - REAL_END) / (CLOCK_S - 0.5 - REAL_END)) * (T4_MAX - REAL_END);
}
