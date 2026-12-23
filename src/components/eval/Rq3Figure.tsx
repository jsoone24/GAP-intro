// RQ3 figure: the paper's Table 5 success rates (10 m cylinder) as a selectable list, and the
// selected configuration's example flight replayed inline: the relative track (100 m grid, no
// basemap) draws from the start point into the 10 m target while the bias the policy computed on
// each axis (orange steps) and the autopilot's gyro-bias estimate (teal) run on the same cursor.
// Each view has its own clock. Only the visible replay starts, once its paths are ready.
// Reduced motion shows the complete paths until the reader starts playback.
// SVG only; every number in the list is the paper's.
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { isDark, onThemeChange } from "../../lib/flight/colors";
import { loadGeoImage } from "../../lib/flight/geo";
import { flightDataUrl } from "../../lib/flight/episode";
import { NBSP, pct, rads, sec } from "../../lib/gap/format";
import { hideTip, initChartTips, showTip } from "../../lib/gap/charttip";
import { prefersReducedMotion } from "../../lib/gap/clock";
import { CAPTION } from "../../lib/gap/ui";
import { inspect, useFigureClock } from "../story/useFigureClock";
import Scrubber from "../story/Scrubber";
import { FIG_TITLE, frozenFraction } from "./fig";

export interface Rq3Flight {
  cfg: string;
  name: string;
  platform: string;
  /** The example comes from a separate run, not the Table 5 evaluation (the X500). */
  rerun: boolean;
  /** Paper Table 5, 10 m cylinder, %. */
  misses: number;
  outcomes?: string[];
  rate: number;
  n: number;
  /** Target entry, s since attack start. */
  entry: number;
  /** 1 Hz samples from attack start to entry: time, position (m, east / north of the target), EKF bias. */
  t: number[];
  x: number[];
  y: number[];
  ex: number[];
  ey: number[];
  /** Computed bias decisions up to entry: [t, b_x, b_y]. */
  bias: [number, number, number][];
}

interface Props {
  flights: Rq3Flight[];
  /** cfg id selected first. */
  initial?: string;
}

/** Replay length, s (the whole flight to entry, normalised). */
const DUR = 6.4;
const M = 250;
const BMAX = 0.075;
const LIMIT = 0.06;

const f1 = (v: number) => v.toFixed(1);
/** The track's viewBox is ±M east and ±MY north; with "slice" the drawing keeps equal aspect and the
 *  x range always fits, so a cell taller than wide (the stretched desktop row) shows more grid above
 *  and below instead of empty bands. A square cell shows exactly ±M. */
const MY = 3 * M;
const grid = [
  ...[-200, -100, 0, 100, 200].map((g) => `M${g} ${-MY}V${MY}`),
  ...[-700, -600, -500, -400, -300, -200, -100, 0, 100, 200, 300, 400, 500, 600, 700].map((g) => `M${-M} ${g}H${M}`),
].join("");

function trackPath(f: Rq3Flight, upto: number): { d: string; hx: number; hy: number } {
  let d = `M${f.x[0]} ${-f.y[0]}`;
  let hx = f.x[0];
  let hy = f.y[0];
  for (let i = 1; i < f.t.length; i++) {
    if (f.t[i] <= upto) {
      d += `L${f.x[i]} ${-f.y[i]}`;
      hx = f.x[i];
      hy = f.y[i];
      continue;
    }
    const a = (upto - f.t[i - 1]) / (f.t[i] - f.t[i - 1] || 1);
    if (a > 0) {
      hx = f.x[i - 1] + (f.x[i] - f.x[i - 1]) * a;
      hy = f.y[i - 1] + (f.y[i] - f.y[i - 1]) * a;
      d += `L${hx.toFixed(1)} ${(-hy).toFixed(1)}`;
    }
    break;
  }
  return { d, hx, hy };
}

function stepPath(f: Rq3Flight, axis: 1 | 2): string {
  let d = "";
  for (const s of f.bias) d += d ? `H${s[0]}V${-s[axis]}` : `M${s[0]} ${-s[axis]}`;
  return d + `H${f.entry}`;
}
function estPath(f: Rq3Flight, key: "ex" | "ey"): string {
  return f[key].map((v, i) => `${i ? "L" : "M"}${f.t[i]} ${-v}`).join("");
}

function AirframePaths({ cfg, scale = 1 }: { cfg: string; scale?: number }) {
  const arms: Record<string, { angles: number[]; coax?: boolean; single?: boolean }> = {
    "x500-gazebo": { angles: [45, 135, 225, 315] },
    quad: { angles: [45, 135, 225, 315] },
    hexa: { angles: [0, 60, 120, 180, 240, 300] },
    octa: { angles: [0, 45, 90, 135, 180, 225, 270, 315] },
    octaquad: { angles: [45, 135, 225, 315], coax: true },
    "dodeca-hexa": { angles: [0, 60, 120, 180, 240, 300], coax: true },
    tri: { angles: [60, 180, 300] },
    y6: { angles: [60, 180, 300], coax: true },
    coaxcopter: { angles: [], coax: true, single: true },
    singlecopter: { angles: [], single: true },
  };
  const spec = arms[cfg] ?? arms.quad;
  return (
    <g transform={scale === 1 ? undefined : `scale(${scale})`}>
      {spec.single ? (
        <>
          <circle r="7.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          {spec.coax && <circle r="4.5" fill="none" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2 1.5" />}
          <circle r="2.2" fill="currentColor" />
        </>
      ) : (
        <>
          {spec.angles.map((deg) => {
            const rad = (deg * Math.PI) / 180;
            const x = Math.sin(rad) * 7.5;
            const y = -Math.cos(rad) * 7.5;
            return (
              <g key={deg}>
                <line x1="0" y1="0" x2={x} y2={y} stroke="currentColor" strokeWidth="1.5" />
                <circle cx={x} cy={y} r="3.1" fill="none" stroke="currentColor" strokeWidth="1.2" />
                {spec.coax && <circle cx={x} cy={y} r="1.4" fill="currentColor" />}
              </g>
            );
          })}
          <circle r="2.2" fill="currentColor" />
        </>
      )}
    </g>
  );
}

function AirframeIcon({ cfg, size = 28 }: { cfg: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="-12 -12 24 24" className="shrink-0 text-foreground" aria-hidden="true">
      <AirframePaths cfg={cfg} />
    </svg>
  );
}

type Track={pos:number;hit:boolean;xy:number[][];end:number};
// An SVG image with display:none can still download on Safari. Keep URLs out
// of server markup and request only the visible map's current theme.
function FlightMap({ example = false }: { example?: boolean }) {
  const dark = useSyncExternalStore(onThemeChange, isDark, () => false);
  const image = useRef<SVGImageElement>(null);
  useEffect(() => {
    const el = image.current;
    if (!el) return;
    let live = true;
    let url: string | undefined;
    const io = new IntersectionObserver((entries) => {
      if (!entries[entries.length - 1].isIntersecting) return;
      io.disconnect();
      const file = flightDataUrl(`geo/zurich/map-${dark ? "dark" : "light"}.webp`);
      loadGeoImage(file).then((blob) => {
        if (!live) return;
        url = URL.createObjectURL(blob);
        el.setAttribute("href", url);
      }).catch(() => {}); // The grid and paths still work without the basemap.
    });
    io.observe(el.ownerSVGElement!);
    return () => {
      live = false;
      io.disconnect();
      el.removeAttribute("href");
      if (url) URL.revokeObjectURL(url);
    };
  }, [dark]);
  return <image ref={image} x="-768" y="-768" width="1536" height="1536"
    opacity={example ? (dark ? 0.48 : 0.36) : 0.38} />;
}

function FlightSet({flight}:{flight:Rq3Flight}){
  const [tracks,setTracks]=useState<Track[]>([]);
  const [failed,fail]=useState(false);
  const [pos,pick]=useState(0);
  const [kind,filter]=useState("All");
  const [fit,expand]=useState(false);
  const box=useRef<HTMLDivElement>(null);
  const lines=useRef<SVGGElement>(null);
  const frozen = useMemo(frozenFraction, []);
  const timer = useFigureClock(box, 15, {
    ready: tracks.length > 0,
    noAutoplay: frozen !== null,
    restTime: frozen !== null ? frozen * 15 : undefined,
  });
  useEffect(()=>{
    const abort=new AbortController();
    fetch(flightDataUrl(`rq3/${flight.cfg}.json`),{signal:abort.signal})
      .then(r=>{if(!r.ok)throw Error();return r.json()}).then(setTracks).catch(()=>{if(!abort.signal.aborted)fail(true)});
    return ()=>abort.abort();
  },[flight.cfg]);
  const visible=useMemo(()=>tracks.filter(t=>(!pos||t.pos===pos)&&(kind==="All"||t.hit===(kind==="Reached"))),[tracks,pos,kind]);
  const limit=fit?Math.max(290,...visible.map(t=>Math.max(...t.xy.flat().map(Math.abs))*1.08)):290;
  const end=Math.max(1,...tracks.map(t=>t.end));
  useEffect(()=>{
    const els=lines.current?.querySelectorAll("g");
    const lastCount:number[]=[];
    const draw=(s:number)=>els?.forEach((g,i)=>{
      const tr=visible[i];const sec=s*end/15;
      const n=sec>=tr.end?tr.xy.length:Math.min(tr.xy.length-1,1+Math.floor(sec*2));
      if(lastCount[i]===n) return;
      if(tr.hit)g.children[1].setAttribute("fill",n===tr.xy.length?"var(--gap-target)":"currentColor");
      lastCount[i]=n;
      const [x,y]=tr.xy[n-1];
      g.children[0].setAttribute("points",tr.xy.slice(0,n).map(p=>p[0]+","+(-p[1])).join(" "));
      g.children[1].setAttribute("cx",String(x));g.children[1].setAttribute("cy",String(-y));
    });
    draw(timer.t);return timer.subscribe(draw);
  },[timer,visible,end,limit]);
  const hits=tracks.filter(t=>t.hit).length;
  const btn="flex min-h-11 cursor-pointer items-center justify-between gap-1 border border-gap-rule px-2 text-sm aria-pressed:bg-muted aria-pressed:font-semibold aria-pressed:shadow-[inset_3px_0_var(--foreground)]";
  const scale = limit>1100?500:limit>550?200:100;
  const starts=Array.from({length:12},(_,i)=>({n:i+1,x:Math.sin((i+1)*Math.PI/6),y:-Math.cos((i+1)*Math.PI/6)}));
  const speed=Math.round(end/15);
  return <div ref={box} className="flex min-h-0 flex-1 flex-col border border-gap-rule">
    <div className="grid min-h-0 flex-1 gap-px bg-gap-rule sm:grid-cols-[minmax(0,1fr)_9.5rem]">
      <div className="flex min-w-0 items-center justify-center bg-background">
      <div className="relative aspect-square w-full max-w-[30rem] overflow-hidden">
      <svg className="absolute inset-0 h-full w-full" viewBox={[-limit,-limit,2*limit,2*limit].join(" ")} role="img" aria-label={flight.name+" · "+visible.length+" flight paths. North up."}>
        <FlightMap />
        <circle r="220" stroke="currentColor" strokeOpacity=".5" fill="none"/>
        <circle r="10" className="fill-gap-target/25 stroke-gap-target" strokeWidth="2"/>
        <g ref={lines}>{visible.map((t,i)=><g key={i} className={t.hit?"text-foreground":"text-muted-foreground"}>
          <polyline fill="none" stroke="currentColor" strokeWidth={pos?2:1.2} opacity={pos ? .95 : .48} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          <circle r={limit/(t.hit?136:86)} stroke={t.hit?"none":"currentColor"} fill={t.hit?"var(--gap-target)":"var(--background)"} strokeWidth={limit/200}/>
        </g>)}</g>
        <circle r="10" stroke="var(--background)" fill="none" strokeWidth="5" vectorEffect="non-scaling-stroke"/>
        <circle r="10" className="stroke-gap-target" fill="none" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
        {starts.map(({x,y,n})=><circle key={n} cx={220*x} cy={220*y} r={pos===n?6:4.5} className={pos&&pos!==n?"fill-muted-foreground":"fill-foreground"}/>)}
      </svg>
      {!fit && starts.map(({x,y,n})=><button type="button" key={n} aria-label={"Start "+n} aria-pressed={pos===n}
          className="group absolute flex size-11 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center"
          style={{left:(50+127*x/limit*100)+"%",top:(50+127*y/limit*100)+"%"}} onClick={()=>pick(pos===n?0:n)}>
          <span className="min-w-6 border border-control-border/60 bg-background/90 px-1 text-center text-xs leading-5 tabular-nums group-aria-pressed:bg-foreground group-aria-pressed:text-background hover:bg-muted">{n}</span>
        </button>)}
      <span className="absolute top-2 left-2 flex flex-col items-center bg-background/85 px-1.5 py-1 text-xs leading-4" aria-hidden="true">
        <svg width="10" height="12" viewBox="0 0 10 12" className="fill-foreground"><path d="M5 0 L10 12 L5 9 L0 12 Z"/></svg>N
      </span>
      <span className="pointer-events-none absolute top-[52%] left-[54%] bg-background/90 px-1 text-xs font-medium text-gap-target">target, 10&nbsp;m</span>
      {!fit && <span className="pointer-events-none absolute top-[77%] left-[77%] bg-background/85 px-1 text-xs text-muted-foreground">220&nbsp;m</span>}
      <span className="absolute bottom-1 left-1 flex items-center bg-background/90 text-xs" style={{width:(50*scale/limit)+"%"}}><span className="h-1.5 border-x border-b-2 border-foreground" style={{width:"100%"}}/><span className="absolute left-full whitespace-nowrap bg-background/90 px-1">{scale} m</span></span>
      <a className="absolute bottom-1 right-1 bg-background/90 px-1 text-xs" href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>
      {!visible.length&&<p className="absolute top-1/3 left-1/2 -translate-x-1/2 bg-background p-2 text-sm">{failed?"Could not load paths":tracks.length?"No matching flights":"Loading…"}</p>}
      </div>
      </div>
      <div className="grid grid-cols-2 gap-3 bg-background p-3 sm:flex sm:flex-col sm:overflow-y-auto">
        <div role="group" aria-label="Show paths by outcome" className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-muted-foreground">Archived flights</span>
          {["All","Reached","Missed"].map((k,i)=><button type="button" className={btn} aria-pressed={k===kind} key={k} onClick={()=>filter(k)}>
            <span>{k}</span><span className="tabular-nums">{[tracks.length,hits,tracks.length-hits][i]}</span>
          </button>)}
          <button className={btn+" mt-2 justify-center"} type="button" aria-pressed={fit} onClick={()=>expand(!fit)}>Fit paths</button>
        </div>
        <div className="flex flex-col gap-2 text-xs text-muted-foreground sm:border-t sm:border-gap-rule sm:pt-3">
          <span className="flex items-center gap-2 text-foreground"><svg width="21" height="10"><path d="M1 8C6 7 11 4 19 2" stroke="currentColor" strokeWidth="1.5" fill="none"/></svg>Reached</span>
          <span className="flex items-center gap-2"><svg width="21" height="10"><path d="M1 8C6 7 9 5 13 5" stroke="currentColor" strokeWidth="1.5" fill="none"/><circle cx="16" cy="5" r="3" fill="none" stroke="currentColor"/></svg>Missed</span>
          <span className="flex items-center gap-2"><svg width="21" height="14"><circle cx="10" cy="7" r="5" className="fill-gap-target/15 stroke-gap-target" strokeWidth="1.5"/></svg>Target</span>
          <span className="mt-3 font-medium text-foreground">{pos?"Start "+pos:"12 starts"}</span>
          <span>{pos?visible.length+" of 2 flights":"2 flights each"}</span>
          {!!pos&&<button type="button" className="cursor-pointer text-left underline" onClick={()=>pick(0)}>Show all starts</button>}
        </div>
      </div>
    </div>
    <Scrubber className="max-sm:gap-x-1.5" afterPlay={<span className="text-xs text-muted-foreground tabular-nums sm:hidden" title="Playback speed">{speed}×</span>} framed clock={timer} disabled={!tracks.length} label="Elapsed flight time" what="all flights" toData={s=>s*end/15} fromData={s=>s*15/end}>
      <span className="hidden text-xs text-muted-foreground tabular-nums sm:inline" title="Playback speed">{speed}×</span>
    </Scrubber>
  </div>;
}

export default function Rq3Figure({ flights, initial = "quad" }: Props) {
  const [single,setSingle]=useState(false);
  const [sel, setSel] = useState(flights.some((f) => f.cfg === initial) ? initial : flights[0].cfg);

  const f = flights.find((x) => x.cfg === sel) ?? flights[0];
  const uid = useId().replace(/:/g, "");

  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    initChartTips();
  }, []);
  const frozen = useMemo(frozenFraction, []);
  const example = useRef<HTMLDivElement>(null);
  const clock = useFigureClock(example, DUR, {
    noAutoplay: frozen !== null,
    restTime: frozen !== null ? frozen * DUR : undefined,
  });

  const played = useRef<SVGPathElement>(null);
  const head = useRef<SVGGElement>(null);
  const clipX = useRef<SVGRectElement>(null);
  const clipY = useRef<SVGRectElement>(null);
  const curX = useRef<SVGLineElement>(null);
  const curY = useRef<SVGLineElement>(null);

  useEffect(() => {
    const paint = (t: number) => {
      const sim = (t / DUR) * f.entry;
      const p = trackPath(f, sim);
      played.current?.setAttribute("d", p.d);
      head.current?.setAttribute("transform", `translate(${p.hx.toFixed(1)} ${(-p.hy).toFixed(1)})`);
      for (const r of [clipX.current, clipY.current]) r?.setAttribute("width", String(Math.max(0, sim)));
      for (const l of [curX.current, curY.current]) {
        l?.setAttribute("x1", sim.toFixed(2));
        l?.setAttribute("x2", sim.toFixed(2));
      }
    };
    paint(clock.t);
    return clock.subscribe(paint);
  }, [clock, f]);

  const select = (cfg: string) => {
    if (cfg === sel) return;
    setSel(cfg);
    if (single) {
      inspect(clock);
      clock.seek(prefersReducedMotion() ? DUR : 0);
      clock.autoplay();
    }
    // Keep the compact picker in view when changing airframes.
    if (!window.matchMedia("(min-width: 64rem)").matches) return;
    const el = root.current;
    if (el) {
      const b = el.getBoundingClientRect();
      if (b.top > window.innerHeight * 0.6 || b.bottom < 0)
        el.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
    }
  };

  const speed = Math.max(1, Math.round(f.entry / DUR));
  const full = trackPath(f, f.entry);
  const start = { x: f.x[0], y: -f.y[0] };
  const groups = [
    { label: "PX4 + Gazebo", items: flights.filter((x) => x.platform !== "ArduPilot") },
    { label: "ArduPilot", items: flights.filter((x) => x.platform === "ArduPilot") },
  ];
  const lo = Math.min(...flights.map((x) => x.rate));
  const hi = Math.max(...flights.map((x) => x.rate));


  const strip = (axis: "x" | "y") => {
    const clipRef = axis === "x" ? clipX : clipY;
    const curRef = axis === "x" ? curX : curY;
    const id = `rq3-clip-${uid}-${axis}`;
    const step = stepPath(f, axis === "x" ? 1 : 2);
    const est = estPath(f, axis === "x" ? "ex" : "ey");
    const inspectStrip = (event: React.PointerEvent<SVGSVGElement>) => {
      const bounds = event.currentTarget.getBoundingClientRect();
      const time = f.entry * Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
      // The computed bias is drawn as a step held until the next decision: read the last one at or
      // before the pointer (the first one before it starts).
      const decision = f.bias.reduce((held, sample) => (sample[0] <= time ? sample : held), f.bias[0]);
      const nearest = f.t.reduce((best, sample, index) =>
        Math.abs(sample - time) < Math.abs(f.t[best] - time) ? index : best, 0);
      const computed = decision[axis === "x" ? 1 : 2];
      const estimate = (axis === "x" ? f.ex : f.ey)[nearest];
      showTip(`t = ${sec(time)}\nComputed b_${axis} ${rads(computed)}\nEKF estimate ${rads(estimate)}`,
        { x: event.clientX, y: event.clientY });
    };
    return (
      <div className="grid min-h-16 grid-cols-[1.75rem_minmax(0,1fr)] items-center gap-1">
        <span className="text-sm text-foreground">
          b<sub>{axis}</sub>
        </span>
        <svg className="block h-16 w-full lg:h-full" viewBox={`0 ${-BMAX} ${f.entry} ${2 * BMAX}`} preserveAspectRatio="none" aria-hidden="true"
          onPointerMove={inspectStrip} onPointerDown={inspectStrip} onPointerLeave={hideTip} onPointerCancel={hideTip}>
          <defs>
            <clipPath id={id}>
              <rect ref={clipRef} x="0" y={-BMAX} width={f.entry} height={2 * BMAX} />
            </clipPath>
          </defs>
          <rect x="0" y={-LIMIT} width={f.entry} height={2 * LIMIT} className="fill-muted" />
          <line x1="0" x2={f.entry} y1="0" y2="0" className="stroke-gap-rule" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <g opacity="0.22">
            <path d={est} fill="none" className="stroke-gap-estimate" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
            <path d={step} fill="none" className="stroke-gap-computed" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
          </g>
          <g clipPath={`url(#${id})`}>
            <path d={est} fill="none" className="stroke-gap-estimate" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            <path d={step} fill="none" className="stroke-gap-computed" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </g>
          <line ref={curRef} x1={f.entry} x2={f.entry} y1={-BMAX} y2={BMAX} className="stroke-foreground" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
    );
  };

  const trackLabel = `Example flight on ${f.platform} ${f.name}: from the start point 220 m out, the path bends into the 10 m target, entered after ${f1(f.entry)} s. The computed bias stays within ±0.06 rad/s on both axes.`;

  return (
    <figure className="gap-wide gap-stage not-prose my-8" aria-label="RQ3 results: success by configuration and all logged flights">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <p className={FIG_TITLE + " m-0"}>
          {pct(lo)}–{pct(hi)} success without retraining
        </p>
        <div className="gap-pill shrink-0 whitespace-nowrap max-lg:hidden" aria-live="polite">
          <AirframeIcon cfg={f.cfg} size={18} />
          <span>{f.platform} {f.name} · {pct(f.rate)}</span>
        </div>
      </div>

      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:grid-rows-[38rem] lg:items-stretch">
        {/* Table 5 as a selectable list. */}
        <label className="flex min-w-0 flex-col gap-1 text-sm font-semibold lg:hidden">
          Airframe · Success rate
          <select className="min-h-11 w-full rounded-md border border-control-border bg-background px-3 text-base text-foreground"
            value={sel} onChange={event=>select(event.currentTarget.value)}>
            {groups.map(group=><optgroup key={group.label} label={group.label}>
              {group.items.map(item=><option key={item.cfg} value={item.cfg}>{item.name} · {pct(item.rate)}</option>)}
            </optgroup>)}
          </select>
        </label>
        <div className="hidden min-w-0 lg:block">
          {groups.map((g) => (
            <div key={g.label} className="mb-3 last:mb-0" role="group" aria-label={g.label}>
              <p className="m-0 mb-1 px-2 text-xs text-muted-foreground">{g.label}</p>
              <ul className="m-0 list-none border-t border-gap-rule p-0">
                {g.items.map((x) => {
                  const on = x.cfg === sel;
                  return (
                    <li key={x.cfg} className="m-0 border-b border-gap-rule p-0">
                      <button
                        type="button"
                        aria-pressed={on}
                        data-tip={`${x.platform} ${x.name}\n${pct(x.rate)} reached the target`}
                        aria-label={`${x.platform} ${x.name}: ${pct(x.rate)} success. Show logged flights.`}
                        onClick={() => select(x.cfg)}
                        className={
                          "grid min-h-11 lg:min-h-[54px] w-full cursor-pointer grid-cols-[2.1rem_6.5rem_minmax(0,1fr)_3.25rem] items-center gap-x-2.5 px-2 text-left text-sm " +
                          "relative aria-pressed:bg-muted aria-pressed:before:absolute aria-pressed:before:inset-y-0 aria-pressed:before:left-0 aria-pressed:before:w-[3px] aria-pressed:before:bg-foreground not-aria-pressed:hover:bg-muted/50 " +
                          "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-accent focus-visible:outline-solid"
                        }
                      >
                        <AirframeIcon cfg={x.cfg} size={28} />
                        <span className={on ? "font-semibold text-foreground" : "text-foreground"}>{x.name}</span>
                        <span className="relative block h-2.5" aria-hidden="true">
                          <span className="absolute inset-y-0 left-0 w-full bg-gap-rule/40" />
                          <span
                            className={
                              "absolute inset-y-0 left-0 " +
                              (on
                                ? x.cfg === "coaxcopter"
                                  ? "bg-gap-target/50"
                                  : "bg-gap-target"
                                : x.cfg === "coaxcopter"
                                  ? "bg-muted-foreground/30"
                                  : "bg-muted-foreground/60")
                            }
                            style={{ width: `${x.rate}%` }}
                          />
                        </span>
                        <span className={"text-right tabular-nums " + (on ? "font-semibold text-foreground" : "text-foreground")}>{pct(x.rate)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>

        {/* Selected flight: stretches to match the left airframe list height. */}
        <div ref={root} className="flex min-w-0 scroll-mt-6 flex-col lg:min-h-0">
          <div className="mb-3 flex flex-wrap gap-2">
            {[false,true].map(one=><button type="button" className="rounded border border-gap-rule px-3 py-2 text-base font-semibold aria-pressed:bg-foreground aria-pressed:text-background" key={String(one)} aria-pressed={one===single} onClick={()=>setSingle(one)}>{one?"Example flight":"All 24 flights"}</button>)}
          </div>
          {!single && <FlightSet key={f.cfg} flight={f}/>}
          <div ref={example} className={single?"flex flex-1 flex-col border border-gap-rule":"hidden"}>
            <div className="grid gap-px bg-gap-rule sm:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:flex-1 lg:grid-cols-2">
              <div className="relative aspect-square bg-background lg:aspect-auto">

                <svg
                  className="absolute inset-0 block h-full w-full"
                  viewBox={`${-M} ${-MY} ${2 * M} ${2 * MY}`}
                  preserveAspectRatio="xMidYMid slice"
                  role="img"
                  aria-label={trackLabel}
                >
                  {single && <FlightMap example />}
                  <path d={grid} className="stroke-gap-rule" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                  <circle r="220" fill="none" className="stroke-muted-foreground" strokeOpacity="0.6" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                  <path d={full.d} fill="none" className="stroke-foreground" strokeOpacity="0.15" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                  <path ref={played} d={full.d} fill="none" className="stroke-foreground" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                  <circle cx={start.x} cy={start.y} r="6" className="fill-foreground" />
                  {/* Target first, then airframe-specific UAV marker on top */}
                  <circle r="10" className="fill-gap-target/15 stroke-gap-target" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
                  <g ref={head} transform={`translate(${full.hx} ${-full.hy})`} className="text-foreground">
                    <circle r="14" className="fill-background/85 stroke-foreground/30" strokeWidth="1" />
                    <AirframePaths cfg={f.cfg} scale={1.15} />
                  </g>
                </svg>
                <span className="absolute left-2 top-2 bg-background/90 px-2 py-1 text-xs">Reference map · 100 m grid</span>
                <a className="absolute bottom-1 left-1 bg-background/90 px-1 text-xs" href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>
                <span className="pointer-events-none absolute right-3 bottom-3 text-xs leading-4 font-medium text-gap-target" aria-hidden="true">
                  Target
                </span>
              </div>
              <div className="grid min-w-0 grid-rows-[auto_minmax(0,1fr)_minmax(0,1fr)_auto] gap-3 bg-background p-3">
                <p className="m-0 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-hidden="true">
                  <span className="inline-flex items-center gap-1.5">
                    <svg width="18" height="10">
                      <path d="M1 8H9V2H17" fill="none" stroke="var(--gap-computed)" strokeWidth="2" />
                    </svg>
                    <span className="text-foreground">Computed bias</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <svg width="18" height="10">
                      <path d="M1 5H17" stroke="var(--gap-estimate)" strokeWidth="2" />
                    </svg>
                    <span className="text-foreground">Autopilot’s estimate</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-4 bg-muted" />
                    Limit ±0.06{NBSP}rad/s
                  </span>
                </p>
                {strip("x")}
                {strip("y")}
                <p className="m-0 pl-8 text-xs text-muted-foreground tabular-nums" aria-hidden="true">
                  0 to {f1(f.entry)}{NBSP}s, attack start to target entry
                </p>
              </div>
            </div>
            <Scrubber
              framed
              className="max-sm:gap-x-1.5" afterPlay={<span className="text-xs text-muted-foreground tabular-nums sm:hidden" title="Playback speed">{speed}×</span>}
              clock={clock}
              what="the flight replay"
              label={`Time in the ${f.name} flight, replayed at ${speed} times speed`}
              toData={(time) => time / DUR * f.entry}
              fromData={(seconds) => seconds / f.entry * DUR}
            >
              <span className="hidden text-xs text-muted-foreground tabular-nums sm:inline" title="Playback speed">
                {speed}×
              </span>
            </Scrubber>
          </div>
        </div>
      </div>

      <figcaption className={CAPTION}>
        <ul className="gap-notes">
          <li>{single?"One successful flight from this configuration.":"Select a numbered start to compare two flights. Fit paths includes long misses."}</li>
          {f.rerun && (
            <li>The original X500 flight logs are unavailable, so the paths shown here come from later tests.</li>
          )}
        </ul>
      </figcaption>
    </figure>
  );
}
