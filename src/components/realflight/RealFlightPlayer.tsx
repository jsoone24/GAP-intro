// The flight clock spans the whole log window, including gaps in phone footage.
// Video, map, chart and readouts use seconds from the first recorded bias.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SharedClock } from "../../lib/flight/clock";
import { flightDataUrl, loadEpisode, type Episode } from "../../lib/flight/episode";
import { SEG_BTN, SEG_LABEL } from "../../lib/gap/ui";
import Scrubber from "../story/Scrubber";
import SeriesPanel from "./SeriesPanel";
import TrackPanel from "./TrackPanel";
import type { TrialInfo } from "./types";
import { panelWindow } from "./window";

// Video-space contours, generated from each released clip. Missing frames stay unmarked.
function AirframeOutline({ trial, posterTime, started, media }: { trial:number; posterTime:number; started:React.RefObject<boolean>; media:React.RefObject<HTMLVideoElement|null> }) {
  const outline = useRef<SVGPathElement>(null);
  useEffect(()=>{
    const el=outline.current;
    const video=media.current;
    if(!el || !video) return;
    const controller=new AbortController();
    const tag=el.parentElement?.querySelector("g");
    let frames:string[]=[];
    let time=posterTime;
    const draw=(t:number)=>{
      time=started.current ? t : posterTime;
      const path=frames[Math.min(frames.length-1,Math.max(0,Math.round(time*30)))] || "";
      el.setAttribute("d",path);
      if(tag) {
        const [x,y]=path.slice(1).split(" ")[0].split(",").map(Number);
        if (path) tag.removeAttribute("visibility");
        else tag.setAttribute("visibility","hidden");
        if(path)tag.setAttribute("transform","translate("+x+" "+y+")");
      }
    };
    fetch(flightDataUrl(`outlines/outline-${trial}.json`),{signal:controller.signal})
      .then(res=>res.ok?res.json():[]).then(data=>{frames=data;draw(time)}).catch(()=>draw(time));
    let token=0;
    const paint=()=>draw(video.currentTime);
    const tick:VideoFrameRequestCallback=(_,meta)=>{
      if(controller.signal.aborted)return;
      draw(meta.mediaTime);
      token=video.requestVideoFrameCallback(tick);
    };
    if(video.requestVideoFrameCallback) token=video.requestVideoFrameCallback(tick);
    else video.addEventListener("timeupdate",paint);
    video.addEventListener("seeked",paint);
    video.addEventListener("pause",paint);
    return ()=>{
      controller.abort();
      if(token) video.cancelVideoFrameCallback(token);
      video.removeEventListener("timeupdate",paint);
      video.removeEventListener("seeked",paint);
      video.removeEventListener("pause",paint);
    };
  },[trial,posterTime,started,media]);
  return <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" viewBox={"0 0 720 900"} preserveAspectRatio="xMidYMid slice">
    <path ref={outline} fill="none" stroke="#ffaf59" strokeWidth={trial===3?1.3:1.6} strokeLinejoin="round" vectorEffect="non-scaling-stroke" style={{filter:"drop-shadow(0 0 1px #151515)"}} />
    {trial===3 && <g visibility="hidden">
      <path d="M-12 -8L-52 -48H-104" stroke="#ffaf59" strokeWidth="3" fill="none"/>
      <rect x="-111" y="-85" width="76" height="36" rx="6" fill="#172031" opacity=".92"/>
      <text x="-73" y="-58" textAnchor="middle" fill="white" fontSize="26" fontWeight="600">UAV</text>
    </g>}
  </svg>;
}

interface Props {
  trials: TrialInfo[];
  /** Trial shown first. */
  initial?: number;
}

/** SEG_BTN without its minimum width and side padding: a cell of the seven-column trial picker. */
const TRIAL_BTN = SEG_BTN.replace("min-w-11 ", "min-w-0 ").replace(" px-3 ", " px-0 ");
const f1 = (v: number) => v.toFixed(1);
/** Header row of the track and series panels: one padding (8px 12px) and type, so the two share a
 *  height (one grid row from 64rem) and their plots start on one line. */
const PANEL_HEAD = "m-0 min-w-0 px-3 py-2 text-xs leading-4 text-muted-foreground";

function compass(x: number, y: number): string {
  const a = ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
  return ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"][Math.round(a / 45) % 8];
}

export default function RealFlightPlayer({ trials, initial = 1 }: Props) {
  const [showEstimate, setShowEstimate] = useState(false);
  const [trialNo, setTrialNo] = useState(initial);
  const [phoneView,setPhoneView] = useState("Video");
  const trialData = trials.find((t) => t.trial === trialNo) ?? trials[0];
  // A clip that cannot be loaded (offline, blocked media): the trial falls back to its log on the
  // clock alone.
  const [videoFailed, setVideoFailed] = useState(false);
  const trial = useMemo(
    () => (videoFailed && trialData.clip ? { ...trialData, clip: null } : trialData),
    [trialData, videoFailed],
  );
  const clip = trial.clip;
  const [clock] = useState(() => new SharedClock(-3, 20, { speed: 1 }));
  const [ep, setEp] = useState<Episode | null>(null);
  const [failed, setFailed] = useState(false);
  const [started, setStarted] = useState(false);
  // Synchronous flag so that the first play or seek releases the poster.
  const startedRef = useRef(false);
  const begin = () => {
    startedRef.current = true;
    setStarted(true);
  };

  const root = useRef<HTMLElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const win = useMemo(() => panelWindow(trial, ep && ep.id === trial.episode ? ep : null), [trial, ep]);
  const epReady = ep && ep.id === trial.episode ? ep : null;

  // Load the selected trial's flight log (cached by loadEpisode).
  useEffect(() => {
    let live = true;
    setFailed(false);
    loadEpisode(trial.episode)
      .then((e) => live && setEp(e))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [trial.episode]);

  // Resting moment: the poster frame's log time (trial 3 starts mid-flight).
  const restT = clip ? Math.min(Math.max(clip.poster_t - clip.video_t0, clip.log_window[0]), clip.log_window[1]) : 0;

  // New trial or window: set the axis; before the first play or scrub, rest on the poster moment.
  useEffect(() => {
    clock.setRange(win.ta, win.tb);
    if (!startedRef.current) {
      clock.pause();
      clock.seek(restT);
    }
  }, [clock, win, restT]);

  // The clip sits far down the page: no media request, poster included, until the island is
  // mounted (client:visible). The poster is set here rather than in the server markup.
  useEffect(() => {
    const v = video.current;
    if (!v || !clip) return;
    v.poster = clip.poster;
    v.preload = "metadata";
    return () => { v.pause(); };
  }, [trialNo, clip]);

  // Every source failed (no supported or reachable file): switch to the log-only player.
  const failVideo = useCallback(() => {
    video.current?.pause();
    setVideoFailed(true);
  }, []);
  useEffect(() => {
    const v = video.current;
    if (!v || !clip) return;
    const sources = v.querySelectorAll("source");
    const last = sources[sources.length - 1];
    const fail = failVideo;
    last?.addEventListener("error", fail);
    v.addEventListener("error", fail);
    return () => {
      last?.removeEventListener("error", fail);
      v.removeEventListener("error", fail);
    };
  }, [trialNo, clip, failVideo]);

  // Run the log before/after a partial recording. During the clip let the
  // decoder play normally and correct drift after buffering or a seek.
  const offPlate = useRef<HTMLParagraphElement>(null);
  const noVideo = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const v = video.current;
    let pending = false;
    const sync = (t: number) => {
      if (!startedRef.current) return;
      const before = clip && t < clip.log_window[0];
      const after = clip && t >= clip.log_window[1];
      const reached = t >= trial.plotEntry;
      const span = clip?.offFrame;
      const plate = offPlate.current;
      if (plate) {
        const labels = [];
        if (reached) labels.push("Target reached");
        if (after) labels.push("Video ended");
        else if (span && t >= span[0] && t <= span[1]) labels.push("UAV outside camera view");
        const text = labels.join(" · ");
        if (plate.textContent !== text) plate.textContent = text;
        plate.hidden = !text;
      }
      if (noVideo.current) noVideo.current.hidden = !before;
      if (!clip || !v) return;
      if (!clock.playing || before || after) v.pause();
      if (before || after) {
        if (after && v.readyState && v.currentTime < clip.duration - 0.05) v.currentTime = clip.duration;
        return;
      }
      const desired = t + clip.video_t0;
      if (v.readyState && (!clock.playing || (!v.seeking && Math.abs(v.currentTime - desired) > 0.1))) {
        v.currentTime = desired;
      }
      if (clock.playing && v.paused && !pending) {
        pending = true;
        v.play().catch((err: DOMException) => {
          if (video.current === v && err.name !== "AbortError") failVideo();
        }).finally(() => { pending = false; });
      }
    };
    const refresh = () => sync(clock.t);
    v?.addEventListener("loadedmetadata", refresh);
    const off = clock.subscribe(sync);
    refresh();
    return () => {
      off();
      v?.removeEventListener("loadedmetadata", refresh);
      v?.pause();
    };
  }, [clip, clock, trial.plotEntry, failVideo]);

  // Pause when the figure leaves the screen.
  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) return;
      video.current?.pause();
      clock.pause();
    });
    io.observe(el);
    return () => io.disconnect();
  }, [clock]);

  useEffect(() => () => clock.pause(), [clock]);

  const toggle = () => {
    if (!startedRef.current) {
      begin();
      clock.seek(win.ta);
    }
    clock.toggle();
  };

  const onScrub = (value: number) => {
    begin();
    clock.pause();
    clock.seek(value);
  };

  const select = (n: number) => {
    if (n === trialNo) return;
    video.current?.pause();
    clock.pause();
    startedRef.current = false;
    setStarted(false);
    setVideoFailed(false);
    setTrialNo(n);
  };

  const row = trial.table6;
  const start = trial.track[0];
  const others = useMemo(() => trials.filter((t) => t.trial !== trialNo).map((t) => t.track), [trials, trialNo]);

  const seriesLabel =
    `Flight log of trial ${trial.trial} on one time axis. ` +
    `Blue and orange steps show the two bias components. Dots mark logged updates. ` +
    (showEstimate ? "Dashed lines show the EKF estimates. " : "") +
    `Distance to the target fell from ${f1(row.initDist)} m to under 10 m. The first in-target GPS fix was at ${f1(trial.plotEntry)} s.` +
    (trial.zeroAfterEntry ? " The final recorded command was zero." : "");
  const trackLabel =
    `Track of trial ${trial.trial} in metres from the target, north up: it starts ${f1(row.initDist)} m ${compass(start[0], start[1])} of the target and enters the 10 m circle. ` +
    `The red dot marks the first in-target GPS fix. The path after entry and the other trials appear in grey.`;

  const hasVideo=!!clip;

  const descId = `rf-desc-${trial.trial}`;

  const scrubMin = win.scrub[0];
  const scrubMax = win.scrub[1];
  const cues = [
    { t: 0, label: "Attack start" },
    { t: trial.plotEntry, label: "Target reached", strong: true },
  ];

  return (
    <figure ref={root} className="gap-wide gap-stage not-prose mt-4 mb-0" aria-label="Real flights: video beside the flight log">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-border pb-3">
        <div className="flex w-full min-w-0 items-center gap-x-3 sm:w-auto">
          <span className={SEG_LABEL+" max-sm:sr-only"} id="rf-trial-label">
            Trial
          </span>
          <div className="grid min-w-0 flex-1 grid-cols-7 border border-control-border sm:w-[19.25rem] sm:flex-none" role="group" aria-labelledby="rf-trial-label">
            {trials.map((t) => (
              <button
                key={t.trial}
                type="button"
                className={TRIAL_BTN}
                aria-pressed={t.trial === trialNo}
                aria-label={`Trial ${t.trial}${t.trial===3 ? ", original camera" : ""}`}
                onClick={() => select(t.trial)}
              >
                {t.trial}

              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs" aria-live="polite">
          <span className="gap-pill">{row.airframe}</span>
          <span className="gap-pill">Start {f1(row.initDist)}&nbsp;m</span>
          <span className="gap-pill text-gap-target font-semibold">Target reached {f1(trial.plotEntry)}&nbsp;s</span>
          <span className="gap-pill">Path {f1(row.pathLen)}&nbsp;m</span>
          <span className="gap-pill">Wind {f1(row.wind[0])}–{f1(row.wind[1])}&nbsp;m/s</span>
        </div>
      </div>

      <div className="flex border border-b-0 border-gap-rule sm:hidden" role="group" aria-label="Flight view">
        {["Video","Track","Signals"].filter(name=>name!=="Video"||hasVideo).map(name=>
          <button type="button" key={name} className="min-h-11 flex-1 text-base aria-pressed:bg-muted aria-pressed:font-semibold aria-pressed:shadow-[inset_0_-2px_var(--foreground)]"
            aria-pressed={name===(!hasVideo&&phoneView==="Video"?"Track":phoneView)} onClick={()=>setPhoneView(name)}>{name}</button>)}
      </div>
      {/* From 64rem three rows: the track and series panels share a header row (one height, padding
          8px 12px), so both plots start on one line; the video spans the header and plot rows; the
          transport is the last row. */}
      <div
        className={
          "rf-views grid gap-px border border-gap-rule bg-gap-rule lg:grid-rows-[auto_minmax(0,1fr)_auto] " +
          (hasVideo
            ? "grid-cols-1 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:grid-cols-[16rem_minmax(0,1fr)] lg:grid-cols-[22rem_minmax(0,1fr)_minmax(0,1.45fr)]"
            : "grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]")
        }
      >
        {clip && (
          <div data-front={phoneView==="Video"} key={trialNo} className="relative aspect-[4/5] min-w-0 overflow-hidden bg-muted max-sm:max-h-[70vh] lg:row-span-2">
            <video
              ref={video}
              className="absolute inset-0 block h-full w-full object-cover"
              muted
              playsInline
              preload="none"
              width={clip.w}
              height={clip.h}
              aria-label={`Trial ${trial.trial}, phone video of the flight`}
              aria-describedby={descId}
              disablePictureInPicture
            >
              {clip.sources.map((src) => (
                <source key={src.type} src={src.src} type={src.type} />
              ))}
            </video>
            <AirframeOutline started={startedRef} media={video} trial={trialNo} posterTime={clip.poster_t}/>
            <p
              ref={noVideo} hidden className="absolute inset-0 m-0 content-center bg-muted text-center text-sm"
            >
              Video starts at {clip.log_window[0].toFixed(1)} s
            </p>
            <p
              ref={offPlate}
              hidden
              aria-hidden="true"
              className="pointer-events-none absolute top-2 left-2 m-0 bg-background/85 px-1.5 py-0.5 text-xs text-foreground"
            />
            <p id={descId} className="sr-only">
              {trial.describe}
            </p>
          </div>
        )}

        {/* Phone panels share one grid cell above a single transport. */}
        {/* Without a video, an empty strut under the track panel holds the header and plot rows at the
            video's height (22rem x 5/4), so switching to the log-only trial moves nothing below (a
            subgrid's own height does not size the rows). */}
        {!hasVideo && <div aria-hidden="true" className="hidden lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:block lg:h-[27.5rem]" />}
        <div data-front={phoneView==="Track"||(!hasVideo&&phoneView==="Video")} className={"flex min-h-0 min-w-0 flex-col bg-background lg:row-span-2 lg:grid lg:grid-rows-subgrid" + (hasVideo ? " max-sm:order-2" : " lg:col-start-1 lg:row-start-1")}>
          {/* The header is its own size container (a container on the panel would stop the subgrid). */}
          <div className={PANEL_HEAD + " @container"} aria-hidden="true">
            <p className="m-0">
              <span className="text-xs text-foreground">Track</span>
              {" · raw GPS"}
            </p>
            <p className="m-0 inline-flex items-center gap-1.5">
              <svg width="16" height="10" className="shrink-0">
                <path d="M0 5H16" stroke="var(--muted-foreground)" strokeOpacity={0.6} />
              </svg>
              Other trials
            </p>
          </div>
          <div className={"relative min-h-0 flex-1 " + (hasVideo ? "max-sm:aspect-square max-sm:flex-none" : "h-[17rem] flex-none lg:h-auto")}>
            {!clip && <p ref={offPlate} hidden className="absolute top-2 left-2 z-10 m-0 bg-background/95 px-2 py-1 text-base font-semibold text-gap-target" />}
            <TrackPanel ep={epReady} clock={clock} win={win} started={started} others={others} label={trackLabel} />
          </div>
        </div>

        <div data-front={phoneView==="Signals"} className={"col-span-full flex h-[24rem] min-w-0 flex-col bg-background lg:col-span-1 lg:row-span-2 lg:grid lg:h-auto lg:grid-rows-subgrid" + (hasVideo ? " max-sm:order-2" : " lg:col-start-2 lg:row-start-1")}>
          <p className={PANEL_HEAD + " flex flex-wrap content-start items-center gap-x-4 gap-y-1"} aria-hidden="true">
            <span className="text-foreground">Injected bias (rad/s)</span>
            {["x","y"].map((axis,i) => (
              <span key={axis} className="inline-flex items-center gap-1 text-foreground">
                <svg width="20" height="12" style={{color: i ? "var(--trace-y)" : "var(--trace-x)"}}>
                  <path d="M0 9H9V3H20" fill="none" stroke="currentColor" strokeWidth="2" />
                  <circle cx="9" cy="3" r="2.5" fill="currentColor" />
                </svg>
                <span>b<sub>{axis}</sub></span>
              </span>
            ))}
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={showEstimate} onChange={event=>setShowEstimate(event.target.checked)} />
              EKF estimates (dashed)
            </label>
          </p>
          <div className="relative min-h-0 flex-1 px-1 pb-1 lg:min-h-[17rem]">
            <SeriesPanel showEstimate={showEstimate} ep={epReady} clock={clock} win={win} started={started} label={seriesLabel} failed={failed} />
            {failed && (
              <p role="alert" className="absolute inset-0 m-0 flex items-center justify-center bg-background p-4 text-sm text-foreground">
                The flight log could not be loaded.
              </p>
            )}
          </div>
        </div>

        <Scrubber
          framed
          stackOnMobile
          className={"col-span-full bg-background border-t-0!" + (hasVideo ? " max-sm:order-1" : "")}
          clock={clock}
          what={`trial ${trial.trial}`}
          label={`Time since attack start, trial ${trial.trial}`}
          min={scrubMin}
          max={scrubMax}
          ticks={cues}
          onToggle={toggle}
          onSeek={onScrub}
          onDragStart={() => clock.pause()}
        />
      </div>
    </figure>
  );
}
