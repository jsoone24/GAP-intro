// Presentation only. Durations are movie seconds, not sensor or simulator time.
// A single cursor advances through each list, including when scrubbing backwards.
export function sequence(steps) {
  let total = 0;
  const cues = steps.map(([name, destination, duration])=>{
    const start = total;
    total += duration;
    return {name,destination,start,end:total};
  });
  return (elapsed, duration=total) => {
    const time = elapsed*total/duration;
    const cue = cues.find(c=>time>=c.start && time<c.end);
    const fraction = cue ? (time-cue.start)/(cue.end-cue.start) : -1;
    // Reserve the end of every cue for the arrival. No two links own the dot.
    return {
      route:cue?.name,
      dot: name => cue?.name===name && fraction<.79 ? fraction/.79 : -1,
      light: name => cue?.destination===name && fraction>.63 ?
        Math.sin(Math.PI*(fraction-.63)/.37) : 0,
    };
  };
}

export const train = sequence([
  ["motion","observer",.8], ["actorInput","actor",1.1],
  ["output","injector",.86], ["delivery","uav",.76],
  ["motion","observer",.8], ["scoreInput","reward",.73],
  ["learnerInput","learner",.63], ["reward","learner",.63],
  ["criticInput","critic",1.05], ["value","learner",.76],
  ["criticLoss","critic",.75], ["actorUpdate","actor",.97],
]);
export const deploy = sequence([
  ["tracking","outside",1.28], ["observation","actor",1.11],
  ["output","injector",.98], ["delivery","uav",.86], ["target","target",.65],
]);
export function learningFlow(seconds) {
  return seconds<10.5 ? train(seconds-.45,9.84) : deploy(seconds-10.5,5.22);
}
export const cascade = sequence([
  ["gps","fusion",.58],["imu","fusion",.60],["state","navigator",.81],
  ["position","position",.60],["velocity","velocity",.60],
  ["attitude","attitude",.60],["rate","rate",.60],["motors","motors",.61],
]);
const sample = sequence([
  ["sample","correction",.71], ["corrected","rate",.62], ["motors","motors",.55],
]);
export function controllerFlow(seconds) {
  if(seconds<10.5) return cascade(((seconds-.1)%5.2),5.2);
  return sample((seconds-10.5)%1.5,1.5);
}

// Independent clocks in the slow-motion cut. A gold dot represents a group of
// ten readings so the animation remains legible at 30 fps. The counters use all samples.
export function sensorFlow(elapsed) {
  const phase = (period, start, length) => {
    const u = ((elapsed % period) - start) / length;
    return u >= 0 && u < 1 ? u : -1;
  };
  const dots = {
    gps: phase(.1,0,.08), imu: phase(.05,0,.04),
    estimate: phase(1,.8,.2),
    sample: phase(.05,0,.025), corrected: phase(.05,.025,.0125), motors: phase(.05,.0375,.0125),
  };
  const lights = {
    fusion: dots.estimate < 0 ? 0 : 1 - dots.estimate,
    correction: elapsed >= 1 && elapsed % 1 < .14 ? 1 - elapsed % 1 / .14 : 0,
    rate: Math.max(0,dots.corrected), motors: Math.max(0,dots.motors),
  };
  return {dot: name => dots[name] ?? -1, light: name => lights[name] ?? 0};
}
