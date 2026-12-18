// Motion sources for BlindSpot. The drone's roll and drift and the bias-estimate trace follow the
// paper's preliminary study (mean of 50 simulated hovers, 0.06 rad/s gyro bias on x, t = 0 at the
// bias onset): roll from Fig. 3, deviation and EKF estimate from Fig. 4. Only printed values are
// shown as text (2.464 s, -38.0 deg at 9 s); the rest only drives motion.
import { fig3_immediate_reaction as fig3, fig4, table1 } from "../../../../public/data/corpus/preliminary-gyro-vs-accel.json";

/** Mean detection delay of the gyro-bias estimate (Table 1), seconds. */
export const DETECT_S: number = table1.paper.gyro.detection_delay_s[0]; // 2.464
/** The injected bias in the study, rad/s. */
export const BIAS = 0.06;
/** Last simulated second shown (Fig. 3 prints the roll at t = 9 s). */
export const SIM_END = 9;

function interp(ts: number[], vs: number[], t: number): number {
  if (t <= ts[0]) return vs[0];
  const n = ts.length - 1;
  if (t >= ts[n]) return vs[n];
  // uniform grids: direct index
  const dt = ts[1] - ts[0];
  const i = Math.min(n - 1, Math.floor((t - ts[0]) / dt));
  const f = (t - ts[i]) / (ts[i + 1] - ts[i]);
  return vs[i] + (vs[i + 1] - vs[i]) * f;
}

/** True roll in degrees (negative = left side down) at simulated time t (s after onset). */
export function rollDeg(t: number): number {
  if (t <= 0) return 0;
  return interp(fig3.t_s, fig3.roll_groundtruth_deg.mean, t);
}

const devT = fig4.t_s;
const devV = fig4.deviation_m.gyro.mean;
/** Distance from the onset position, metres. */
export function driftM(t: number): number {
  if (t <= 0) return 0;
  return Math.max(0, interp(devT, devV, t));
}

const est = fig4.ekf_estimate.gyro_radps.mean;
const est0 = est[devT.indexOf(0)];
/** EKF gyro-bias estimate on x relative to its pre-onset value, rad/s. */
export function estimate(t: number): number {
  if (t <= 0) return 0;
  return Math.max(0, interp(devT, est, t) - est0);
}
