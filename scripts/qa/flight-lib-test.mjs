// Self-test for src/lib/flight (episode sampling, decisions, events, phases, terrain lookups).
// Usage: node scripts/qa/flight-lib-test.mjs [episode.json ...]
// Without arguments it tests public/data/flight/*.json when present, else FLIGHT_TEST_DIR
// (a folder of schema-2 episode JSON files). Exits non-zero on the first failed check.
import { build } from "esbuild";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

let imports = 0;
async function importTs(entry) {
  const out = await build({ entryPoints: [join(root, entry)], bundle: true, write: false, format: "esm", platform: "neutral", logLevel: "silent" });
  // A unique suffix gives every call its own module instance (and so its own caches).
  const code = out.outputFiles[0].text + `\n// instance ${++imports}`;
  return import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
}

const lib = await importTs("src/lib/flight/episode.ts");
const geoLib = await importTs("src/lib/flight/geo.ts");

let checks = 0;
function ok(cond, msg) {
  checks++;
  if (!cond) {
    console.error("FAIL:", msg);
    process.exit(1);
  }
}
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// ------------------------------------------------------------------------------------------
// Synthetic episode: exact interpolation, yaw unwrap across north, bias steps, events.
{
  const n = 11;
  const t = Array.from({ length: n }, (_, i) => -2 + i * 0.5); // -2 .. 3
  const lin = (a, b) => t.map((_, i) => a + ((b - a) * i) / (n - 1));
  const series = () => ({
    x: lin(0, 10), y: lin(-5, 5), alt: lin(60, 70), ve: lin(0, 1), vn: lin(1, 0), vu: lin(0, 0),
    roll: lin(-10, 10), pitch: lin(5, -5), yaw: [350, 352, 354, 356, 358, 0, 2, 4, 6, 8, 10],
    p: lin(0, 0.1), q: lin(0, -0.1), r: lin(0, 0),
  });
  const ep = lib.parseEpisode({
    schema: 2, id: "synthetic", platform: "test", airframe: "test", hz: 2, t,
    true: series(), est: { ...series(), yaw: [10, 5, 0, 355, 350, 345, 340, 335, 330, 325, 320] },
    dist: lin(100, 0), derived: { tilt_true: lin(0, 10), tilt_est: lin(0, 5), tilt_err: lin(0, 5) },
    cmd: { roll: lin(0, 1), pitch: lin(0, 1), thrust: lin(0.5, 0.6) },
    motors: [lin(0.4, 0.6), lin(0.4, 0.6), lin(0.5, 0.5), lin(0, 1)],
    bias: { x: t.map(() => 0), y: t.map(() => 0) },
    bias_steps: [[0, -0.06, 0.01], [1.0, 0.03, -0.06], [2.0, 0.0, 0.06]],
    ekf_bias: { x: lin(0, 0.01), y: lin(0, -0.01), z: lin(0, 0) },
    ekf: { vel_ratio: lin(0, 1), pos_ratio: lin(0, 1) },
    events: [
      { t: 0, type: "attack_start" },
      { t: 1.25, type: "autopilot_message", text: "[health_and_arming_checks] Compass needs calibration - Land now!" },
      { t: 2.5, type: "target_reached" },
    ],
    outcome: "success", success_definition: "test", meta: {},
  });

  const s = lib.sampleAt(ep, 0.25); // between t=0 (i=4) and t=0.5 (i=5)
  ok(s.i === 4, "index of t=0.25 is 4");
  ok(near(s.true.x, 4.5), `x lerp 4.5, got ${s.true.x}`);
  ok(near(s.true.alt, 64.5), "alt lerp");
  ok(near(s.motors[3], 0.45), "motor lerp");
  ok(near(s.true.yaw, 359), `true yaw across north 358->0 at mid = 359, got ${s.true.yaw}`);
  ok(near(s.true.yawUnwrapped, 359), "unwrapped yaw continuous");
  const s2 = lib.sampleAt(ep, 0.75); // 0 -> 2 on raw, unwrapped 360 -> 362
  ok(near(s2.true.yaw, 1), `yaw wraps back into [0,360), got ${s2.true.yaw}`);
  ok(near(s2.true.yawUnwrapped, 361), "unwrapped yaw keeps going");
  const s3 = lib.sampleAt(ep, -0.75); // est yaw 0 -> 355 between i=2 and 3
  ok(near(s3.est.yaw, 357.5), `est yaw across north backwards, got ${s3.est.yaw}`);

  ok(lib.sampleAt(ep, -1).bias.x === 0, "no bias before the first decision");
  ok(lib.sampleAt(ep, 0).bias.x === -0.06, "first decision applies at its own time");
  ok(lib.sampleAt(ep, 0.999).bias.y === 0.01, "bias held, not interpolated, until the next decision");
  ok(lib.sampleAt(ep, 1.0).bias.x === 0.03, "second decision at t=1");
  ok(lib.sampleAt(ep, 99).bias.y === 0.06, "last decision held to the end");
  ok(near(lib.sampleAt(ep, 0.25).ekfBias.x, 0.0045), "EKF bias interpolated");

  ok(lib.decisionAt(ep, -0.1) === null, "decisionAt null before first step");
  const d = lib.decisionAt(ep, 1.5);
  ok(d && d.index === 1 && d.t === 1.0 && d.bx === 0.03 && d.by === -0.06, "decisionAt index 1 at t=1.5");

  ok(lib.eventsBetween(ep, -1, 0).map((e) => e.type).join() === "attack_start", "events (t0, t1] includes t1");
  ok(lib.eventsBetween(ep, 0, 1.25).length === 1, "events (t0, t1] excludes t0");
  ok(lib.eventsBetween(ep, 3, 0).length === 2, "eventsBetween accepts reversed bounds");
  ok(lib.eventsBetween(ep, -Infinity, 3).filter(lib.isDisplayEvent).length === 2, "isDisplayEvent hides the compass message");

  ok(lib.phaseAt(ep, -0.1) === "pre", "phase pre");
  ok(lib.phaseAt(ep, 0) === "attack", "phase attack at t=0");
  ok(lib.phaseAt(ep, 2.49) === "attack", "phase attack before reach");
  ok(lib.phaseAt(ep, 2.5) === "after", "phase after from reach");
  ok(lib.reachTime(ep) === 2.5, "reachTime");

  const lo = lib.sampleAt(ep, -50);
  const hi = lib.sampleAt(ep, 50);
  ok(lo.t === -2 && near(lo.true.x, 0) && hi.t === 3 && near(hi.true.x, 10), "sampleAt clamps to range");

  const out = lib.createSample();
  ok(lib.sampleAt(ep, 0.25, out) === out, "sampleAt reuses the out object");

  let threw = false;
  try { lib.parseEpisode({ schema: 1 }); } catch (e) { threw = e instanceof lib.FlightDataError; }
  ok(threw, "parseEpisode rejects non-schema-2 data");
}

// ------------------------------------------------------------------------------------------
// Real episode files.
let files = process.argv.slice(2);
if (files.length === 0) {
  const dirs = [join(root, "public/data/flight"), process.env.FLIGHT_TEST_DIR].filter((d) => d && existsSync(d));
  for (const dir of dirs) {
    const found = readdirSync(dir).filter((f) => f.endsWith(".json") && f !== "index.json" && f !== "manifest.json");
    if (found.length) {
      files = found.map((f) => join(dir, f));
      break;
    }
  }
}
if (files.length === 0) console.warn("note: no episode files found (public/data/flight empty, FLIGHT_TEST_DIR unset); synthetic checks only");

for (const file of files) {
  const ep = lib.parseEpisode(JSON.parse(readFileSync(file, "utf8")), file);
  const n = ep.t.length;
  // Exact at sample times; bias step agrees with the file's held series.
  for (let i = 0; i < n; i++) {
    const s = lib.sampleAt(ep, ep.t[i]);
    ok(s.i === i, `${file}: index at t[${i}]`);
    ok(near(s.true.x, ep.true.x[i], 1e-9) && near(s.est.alt, ep.est.alt[i], 1e-9), `${file}: exact position at sample ${i}`);
    ok(near(s.true.roll, ep.true.roll[i], 1e-9) && near(s.dist, ep.dist[i], 1e-9), `${file}: exact roll/dist at sample ${i}`);
    ok(near(((s.true.yaw - ep.true.yaw[i]) % 360 + 540) % 360 - 180, 0, 1e-6), `${file}: yaw at sample ${i}`);
    ok(near(s.motors[0], ep.motors[0][i], 1e-9), `${file}: motor 0 at sample ${i}`);
    // A decision that lands exactly on a sample time is "at or before t" here; some files hold it
    // from the next sample. Compare only where no decision coincides with the sample.
    const onStep = ep.bias_steps.some((st) => Math.abs(st[0] - ep.t[i]) < 1e-6);
    if (!onStep) ok(near(s.bias.x, ep.bias.x[i], 1e-9) && near(s.bias.y, ep.bias.y[i], 1e-9), `${file}: step bias equals held series at t=${ep.t[i]}`);
  }
  // No NaN anywhere, yaw in range, per-axis bias within the 0.06 rad/s limit.
  for (let k = 0; k <= 2000; k++) {
    const tq = ep.t[0] + ((ep.t[n - 1] - ep.t[0]) * k) / 2000;
    const s = lib.sampleAt(ep, tq);
    const vals = [s.true.x, s.true.y, s.true.alt, s.est.x, s.true.yaw, s.est.yaw, s.dist, s.tilt.err, s.ekfBias.x, s.bias.x, s.bias.y, ...s.motors];
    ok(vals.every(Number.isFinite), `${file}: finite sample at t=${tq}`);
    ok(s.true.yaw >= 0 && s.true.yaw < 360 && s.est.yaw >= 0 && s.est.yaw < 360, `${file}: yaw in [0,360) at t=${tq}`);
    ok(Math.abs(s.bias.x) <= 0.06 + 1e-9 && Math.abs(s.bias.y) <= 0.06 + 1e-9, `${file}: bias within 0.06 rad/s per axis`);
  }
  // Yaw interpolation never sweeps the long way round between neighbouring samples.
  for (let i = 0; i + 1 < n; i++) {
    const a = ep.true.yaw[i];
    const b = ep.true.yaw[i + 1];
    if (Math.abs(b - a) > 180) {
      const mid = lib.sampleAt(ep, (ep.t[i] + ep.t[i + 1]) / 2).true.yaw;
      const dist = (u, v) => Math.abs(((u - v) % 360 + 540) % 360 - 180);
      ok(dist(mid, a) <= dist(a, b) && dist(mid, b) <= dist(a, b), `${file}: yaw mid-sample between ${a} and ${b} took the short way (${mid})`);
    }
  }
  const reach = lib.reachTime(ep);
  ok((reach !== null) === (ep.outcome === "success"), `${file}: reach event iff success`);
  ok(lib.phaseAt(ep, -1) === "pre" && lib.phaseAt(ep, 0.5) === "attack", `${file}: phases`);
  if (reach !== null) ok(lib.phaseAt(ep, reach) === "after", `${file}: after from reach`);
  const first = lib.decisionAt(ep, 0);
  ok(first && first.index === 0 && first.t === 0, `${file}: first decision at t = 0`);
  const steps = ep.bias_steps;
  for (let k = 1; k < steps.length; k++) {
    const dPrev = lib.decisionAt(ep, steps[k][0] - 1e-6);
    ok(dPrev && dPrev.index === k - 1, `${file}: decision ${k - 1} holds until step ${k}`);
  }
  console.log(`ok ${file.split("/").pop()}: ${n} samples, ${steps.length} decisions, reach ${reach ?? "none"}`);
}

// ------------------------------------------------------------------------------------------
// Terrain: loadGeo with a mocked fetch, a 16-bit grey PNG heightmap and bilinear lookups.
{
  const W = 3, H = 3;
  const vals = [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 65535]; // row 0 = north
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, body) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(body.length);
    const tb = Buffer.concat([Buffer.from(type, "ascii"), body]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(tb));
    return Buffer.concat([len, tb, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 16; ihdr[9] = 0;
  // Row filters: 0 (none), 1 (sub), 2 (up) to exercise the unfilter.
  const rows = [];
  for (let y = 0; y < H; y++) {
    const ft = y;
    const row = Buffer.alloc(1 + W * 2); row[0] = ft;
    const raw = Buffer.alloc(W * 2);
    for (let x = 0; x < W; x++) raw.writeUInt16BE(vals[y * W + x], x * 2);
    const prev = y > 0 ? (() => { const p = Buffer.alloc(W * 2); for (let x = 0; x < W; x++) p.writeUInt16BE(vals[(y - 1) * W + x], x * 2); return p; })() : Buffer.alloc(W * 2);
    for (let i = 0; i < W * 2; i++) {
      const a = i >= 2 ? raw[i - 2] : 0;
      const b = prev[i];
      row[1 + i] = ft === 0 ? raw[i] : ft === 1 ? (raw[i] - a) & 0xff : (raw[i] - b) & 0xff;
    }
    rows.push(row);
  }
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
  const meta = {
    extent_m: { xmin: -100, xmax: 100, ymin: -100, ymax: 100 },
    ground_alt_offset_m: 3,
    layers: { aerial: { light: "aerial.webp" }, map: { light: "map-light.webp", dark: "map-dark.webp" }, relief: "relief.webp" },
    height: { file: "height.png", width: W, height: H, min_m: 400, max_m: 400 + 65.535, encoding: "png16" },
    attribution: { swisstopo: "©swisstopo", osm: "© OpenStreetMap contributors" },
  };
  globalThis.fetch = async (url) => {
    if (String(url).endsWith("/data/geo/zurich/meta.json")) return new Response(JSON.stringify(meta));
    if (String(url).endsWith("/data/geo/zurich/height.png")) return new Response(png);
    return new Response("missing", { status: 404 });
  };
  const geo = await geoLib.loadGeo("zurich");
  ok(geo.heights && geo.heights.length === 9, "PNG16 heightmap decoded");
  ok(near(geo.heights[1], 401, 1e-3) && near(geo.heights[8], 465.535, 1e-3), "PNG16 values scaled to metres");
  ok(near(geoLib.heightAt(geo, -100, 100), 400, 1e-3), "north-west corner is row 0 col 0");
  ok(near(geoLib.heightAt(geo, 0, 0), 404, 1e-3), "centre pixel");
  ok(near(geoLib.heightAt(geo, -50, 100), 400.5, 1e-3), "bilinear between columns");
  ok(near(geoLib.heightAt(geo, 0, 50), 402.5, 1e-3), "bilinear between rows (north half)");
  ok(near(geoLib.heightAt(geo, 999, -999), 465.535, 1e-3), "clamped outside the extent");
  ok(near(geoLib.groundAlt(geo, 0, 0), 3, 1e-6), "groundAlt at target = ground_alt_offset_m");
  const uv = geoLib.uvForXY(geo, 50, -50);
  ok(near(uv.u, 0.75) && near(uv.v, 0.25), "uvForXY: u east, v north");
  const xy = geoLib.xyForUV(geo, uv.u, uv.v);
  ok(near(xy.x, 50) && near(xy.y, -50), "xyForUV inverts uvForXY");
  ok(geoLib.geoUrl(geo, "map-light.webp") === "/data/geo/zurich/map-light.webp", "geoUrl");
}

// The shipped Zurich set, when present: the heightmap decodes and its target sample equals the offset.
{
  const dir = join(root, "public/data/geo/zurich");
  if (existsSync(join(dir, "meta.json"))) {
    globalThis.fetch = async (url) => {
      const f = join(dir, String(url).split("/data/geo/zurich/")[1] ?? "");
      return existsSync(f) ? new Response(readFileSync(f)) : new Response("missing", { status: 404 });
    };
    const mod = await importTs("src/lib/flight/geo.ts"); // fresh module, fresh cache
    const geo = await mod.loadGeo("zurich");
    const m = geo.meta;
    ok(geo.heights && geo.heights.length === m.height.width * m.height.height, "zurich heightmap decoded");
    ok(near(mod.heightAt(geo, 0, 0), m.ground_alt_offset_m, 0.01), `zurich height at target ${mod.heightAt(geo, 0, 0)} = offset ${m.ground_alt_offset_m}`);
    ok(near(mod.groundAlt(geo, 0, 0), m.ground_alt_offset_m, 0.01), "zurich groundAlt at target");
    let lo = Infinity, hi = -Infinity;
    for (const v of geo.heights) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    ok(near(lo, m.height.min_m, 0.01) && near(hi, m.height.max_m, 0.01), `zurich height range ${lo}..${hi}`);
    console.log(`ok zurich: ${m.height.width}x${m.height.height} ${m.height.encoding}, target ${mod.heightAt(geo, 0, 0).toFixed(2)} m`);
  }
}

console.log(`flight-lib-test: ${checks} checks passed`);
