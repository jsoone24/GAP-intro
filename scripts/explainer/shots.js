// Story time and playback seconds. Chapters, captions, sampling and scrubbing use this same clock.
export const timing = [
  [-43, 0],
  [5.3, 24.15],
  [8.2, 26.0],
  [14, 28.5],
  [29, 39.0],
  [36, 49.5],
  [40, 57.0],
  [50, 75.5],
  [55, 90.0],
  [73, 104.5],
  [78, 120.5],
  [90, 139.5],
  [106, 158.0],
];
function convert(v, col) {
  for (let i = 1; i < timing.length; i++) {
    const a = timing[i - 1],
      b = timing[i];
    if (v <= b[col])
      return (
        a[1 - col] +
        ((b[1 - col] - a[1 - col]) * (v - a[col])) / (b[col] - a[col])
      );
  }
  return timing.at(-1)[1 - col];
}
export const pos = (t) => convert(t, 0),
  fromPos = (v) => convert(v, 1);
export const resultsAt = 150.5;
export const cues = [
  [0, "The drone starts 220 m from the target."],
  [5, ""], // Let the distance readout speak for itself.
  [10, "The solid drone shows the actual flight."],
  [15, "The blue outline shows the autopilot’s estimate."],
  [20, "The target has a radius of 10 m."],
  [24.15, "It reaches the target. How?"],
  [28.5, "The autopilot runs on this board."],
  [33.8, "It reads the sensors and adjusts motor thrust."],
  [39, "Several control loops keep the drone stable."],
  [44, "Each loop sets a target for the next one."],
  [49.5, "In a steady hover, the controller aims for zero roll rate."],
  [57, "The gyro sends 200 readings a second."],
  [61, "The controller adjusts thrust immediately using the latest bias estimate."],
  [65.5, "The EKF tracks motion at 100–200 Hz but publishes a bias estimate about once a second."],
  [70.5, "GPS measures velocity. It can’t tell how fast the drone rolls."],
  [75.5, "A gyro bias makes a level drone appear to roll."],
  [80.3, "The controller changes thrust to counter the apparent roll."],
  [85.3, "The reading is nearly zero. The drone is still rolling."],
  [90, "In this simulation, the drone rolls past −38° within 9 seconds."],
  [93.5, "A tilt error skews the predicted velocity. The EKF compares it with GPS."],
  [97.7, "As the EKF learns the fixed bias, the drone levels out."],
  [101, "GAP changes the bias as the drone moves."],
  [104.5, "Moving closer to the target earns a higher reward."],
  [109.8, "The critic uses the full state to predict future reward."],
  [115, "We use only the trained actor on test flights."],
  [120.5, "We trained GAP in 30 simulations running in parallel."],
  [126.8, "We started with a 20 m sphere, then switched to a 10 m cylinder."],
  [133.2, "We trained from random starting points and tested from 12 fixed positions."],
  [139.5, "Each line traces one simulated flight."],
  [144.5, "Each flight counts once, when it first enters the target."],
  [150.5, "In simulation, 85.1% of flights reached the target from 220 m away."],
];
export const shots = cues.map(([s, line]) => [fromPos(s), line]);
