import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { cues, timing, pos, fromPos, resultsAt } from "./shots.js";

test("movie clock can seek across every chapter and caption", () => {
  for (const [i, [scene, seconds]] of timing.entries()) {
    if (i) {
      assert.ok(scene > timing[i - 1][0]);
      assert.ok(seconds > timing[i - 1][1]);
    }
    assert.equal(pos(scene), seconds);
  }
  assert.equal(cues.find(([start]) => start === 24.15)?.[1], "It reaches the target. How?");
  for (const [i, [start, text]] of cues.entries()) {
    if (start === 5) assert.equal(text, "");
    else assert.ok(text.trim());
    if (i) assert.ok(start > cues[i - 1][0]);
    assert.ok(start < timing.at(-1)[1]);
    assert.ok(Math.abs(pos(fromPos(start)) - start) < 1e-6);
  }
});

test("the player has all source assets and the correct scrubber duration", async () => {
  const dir = new URL("../../public/explainer-cut/", import.meta.url);
  const html = await readFile(new URL("player.html", dir), "utf8");
  assert.equal(
    Number(html.match(/id="bar"[^>]*max="([\d.]+)"/)?.[1]),
    timing.at(-1)[1],
  );
  for (const file of [
    "studio.glb",
    "keys.json",
    "track.json",
    "oneshot.json",
    "movie.css",
    "film.css",
    "../data/flight/px4-jmavsim-jmavsim-b270-0994.json",
  ]) {
    await access(new URL(file, dir));
  }
});

import { controllerFlow, learningFlow, sensorFlow } from "./flow.mjs";

function routesDuring(sample,duration) {
  const names=[];
  let previous;
  for(let i=0;i<duration*120;i++){
    const flow=sample(i/120);
    if(flow.route && flow.route!==previous)names.push(flow.route);
    previous=flow.route;
    if(flow.route) {
      const u=flow.dot(flow.route);
      assert.ok(u===-1 || (u>=0 && u<=1));
    }
  }
  return names;
}

test("GAP finishes Motion before State and separates the train and deploy passes",()=>{
  const order=["motion","actorInput","output","delivery","motion","scoreInput","learnerInput","reward","criticInput","value","criticLoss","actorUpdate",
    "tracking","observation","output","delivery","target"];
  assert.deepEqual(routesDuring(learningFlow,16),order);
  for(let i=16*120;i>=0;i--){
    const f=learningFlow(i/120);
    const live=Array.from(new Set(order)).filter(name=>f.dot(name)>=0);
    assert.ok(live.length<=1);
  }
});
test("controller setpoints propagate down the cascade and the motor cue is last",()=>{
  const cascade=["gps","imu","state","position","velocity","attitude","rate","motors"];
  const correction=["sample","corrected","motors"];
  assert.deepEqual(routesDuring(controllerFlow,10.5),cascade.concat(cascade));
  assert.deepEqual(routesDuring(s=>controllerFlow(10.5+s),7.5),Array(5).fill(correction).flat());
});


test("fast control continues between independent EKF publications",()=>{
  for (const [route, expected] of [["sample",20],["corrected",20],["motors",20],["gps",10],["estimate",1]]) {
    let count=0, moving=false;
    for (let i=0;i<1000;i++) {
      const visible=sensorFlow(i/1000).dot(route)>=0;
      if (visible && !moving) count++;
      moving=visible;
    }
    assert.equal(count,expected,route);
  }
  assert.equal(sensorFlow(.75).dot("estimate"),-1);
  assert.ok(sensorFlow(1).light("correction")>0);
});

test("portrait diagrams render through every cut and after backward seeks", async () => {
  const { build } = await import("esbuild");
  const { runInNewContext } = await import("node:vm");
  const modules = await build({
    stdin: {
      contents: 'export {portraitFrame,phoneCaption} from "./portrait"; export {survey,replayCount} from "./study";',
      resolveDir: new URL(".",import.meta.url).pathname,
    },
    bundle:true, write:false, format:"iife", globalName:"movie",
  });
  let depth=0;
  const ctx=new Proxy({
    save(){depth++}, restore(){assert.ok(depth>0);depth--},
    fillText(label){assert.doesNotMatch(label,/NaN|undefined/)},
  },{get:(target,key)=>target[key]??(()=>{})});
  const canvas={clientWidth:286,getContext:()=>ctx,getAttribute:()=>"",setAttribute(){}};
  const sandbox={
    document:{querySelector:()=>canvas,documentElement:{dataset:{theme:"light"}}},
    devicePixelRatio:2,Path2D:class {},
  };
  runInNewContext(modules.outputFiles[0].text,sandbox);
  const {survey,portraitFrame,phoneCaption,replayCount}=sandbox.movie;
  assert.equal(replayCount(fromPos(resultsAt - 1)), "1,045 / 1,200");
  assert.ok(timing.at(-1)[1] - resultsAt >= 7);
  assert.match(phoneCaption([fromPos(resultsAt), ""]), /85\.1%/);
  assert.equal(replayCount(fromPos(139.5)), "0 / 1,200");
  const read=async name=>JSON.parse(await readFile(new URL("../../public/explainer-cut/"+name+".json",import.meta.url)));
  const [track,oneshot]=await Promise.all([read("track"),read("oneshot")]);
  for(const [seconds,line] of [...cues,...cues.slice().reverse()]){
    const t=fromPos(seconds);
    const caption = phoneCaption([t, line]);
    assert.equal(caption.trim().length === 0, seconds === 5);
    if (seconds === 24.15) assert.equal(caption, "It reaches the target. How?");
    for(const phone of [true,false]){
      survey(ctx,t,phone);
      assert.equal(depth,0);
    }
    portraitFrame(t,Math.min(45.3,t+40),track,oneshot);
    assert.equal(depth,0);
  }
});


test("evaluation replay uses the separate corpus and Drift identifies the simulation", async () => {
  const read = async path => JSON.parse(await readFile(new URL(path,import.meta.url)));
  const summary = await read("./summary.json");
  const episodes = await read("../../public/data/corpus/rq1-gap.json");
  assert.deepEqual(summary.paths, episodes.xy);
  assert.deepEqual(summary.times, episodes.t_s);
  assert.deepEqual(summary.reached, episodes.t_reach_s);
  assert.equal(summary.reached.filter(t=>t!=null).length,1045);
  assert.deepEqual(summary.ends, episodes.t_end_s);
  const baselines = await read("../../public/data/corpus/rq1-baselines.json");
  assert.deepEqual(baselines.adaptive.reached.flatMap((hit, i) => hit ? [i+1] : []), [2,5,13,15,19,23]);
  assert.equal(baselines.adaptive.t_reach_s[12], 132.652);
  assert.equal(baselines.adaptive.t_end_s[2], 128.492); // Range exit before later entry.
  assert.equal(episodes.t_end_s[696], 154.836);
  assert.equal(episodes.t_reach_s[696], null);
  for (const [method, data] of Object.entries({gap: episodes, ...baselines})) {
    const hits = data.t_reach_s.filter(t=>t!=null);
    assert.equal(hits.length, {gap:1045, adaptive:6, directional:0, random:0}[method]);
    assert.equal(Math.ceil(Math.max(...(hits.length ? hits : data.t_end_s))),
      {gap:272, adaptive:180, directional:185, random:139}[method]);
    data.xy.forEach((xy,i)=>{
      const end = data.t_end_s[i];
      assert.ok(end > 0 && end <= 300);
      const times = data.t_s[i];
      assert.equal(xy.length, 2*times.length);
      assert.equal(times.at(-1), end);
      assert.ok(times.every((t,j) => j === 0 ? t >= 0 : t > times[j-1]));
      assert.equal(data.t_reach_s[i], data.reached[i] ? end : null);
      assert.equal(Math.hypot(...xy.slice(-2)) <= 10, !!data.reached[i]);
      // No earlier drawn segment may enter the disk, even between two outside fixes.
      for (let j = 2; j < xy.length - 2*data.reached[i]; j += 2) {
        const x = xy[j-2], y = xy[j-1], dx = xy[j]-x, dy = xy[j+1]-y;
        const u = Math.max(0, Math.min(1, -(x*dx + y*dy)/(dx*dx + dy*dy || 1)));
        assert.ok(Math.hypot(x + u*dx, y + u*dy) > 10, method + " track " + i);
      }
    });
  }
  const {full} = await read("../../public/explainer-cut/oneshot.json");
  const roll = full.roll_gt_deg[full.t_s.indexOf(9)];
  const drift = cues.find(([start])=>start===90)[1];
  assert.match(drift,/simulat/i);
  // The caption states a threshold crossed by 9 s, not the 50-flight mean.
  const threshold = drift.match(/past −(\d+)° within 9 seconds/);
  assert.ok(threshold);
  assert.equal(Number(threshold[1]), Math.floor(-roll));
});

test("real-flight plots use the first in-target sensor fix and cover the full replay", async () => {
  const read = async file => JSON.parse(await readFile(new URL("../../public/data/" + file, import.meta.url)));
  const entries = [15.59, 12.46, 8.34, 14.93, 9.04, 22.22, 13.99];
  for (const [i, entry] of entries.entries()) {
    const sync = await read("sync/real-trial-" + (i + 1) + ".json");
    const ep = await read("flight/" + sync.episode + ".json");
    const event = ep.events.find(e => e.type === "target_reached");
    assert.equal(event.basis, "1 Hz GPS");
    assert.equal(event.t, entry);
    assert.equal(ep.meta.entry.t, entry);
    assert.ok(ep.t[0] <= -3 && ep.t.at(-1) >= entry + 3);
    if (i !== 2) {
      assert.equal(sync.video_t0, 3);
      assert.equal(sync.cues.find(c => c.label === "target reached").log_t, entry);
      // The first source recording ends 0.123 s before the log window.
      assert.ok(sync.log_window[1] >= entry + 3 - (i === 0 ? 0.13 : 0));
    }
  }
});
