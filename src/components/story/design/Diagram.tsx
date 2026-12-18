// One layout of the DesignFlow diagram (wide or narrow). React renders the static structure; the
// clock paints everything that moves (opacities, the actor's slide, tokens, drones, bias bars)
// straight into the SVG through data-k attributes, so nothing re-renders per frame.
import { useEffect, useId, useMemo, useRef, type ReactNode } from "react";
import FigureIcon from "../FigureIcon";
import type { SymbolName } from "../../../lib/gap/symbols";
import type { SharedClock } from "../../../lib/gap/clock";
import {
  pathD,
  pointAt,
  type Layout,
  type Link,
  type LinkId,
  type NodeId,
  type Rect,
  type Scene,
} from "./geometry";
import {
  ATTACK_MIN,
  ATTACK_PATH,
  DEPLOY_SEQ,
  LIMIT,
  T_DEPLOY,
  T_END,
  T_TRAIN_END,
  TRAIN_MIN,
  TRAIN_EPISODES,
  TRAIN_SEQ,
  GHOST_EPISODES,
  actionIndex,
  morph,
  pathPoint,
  pathProgress,
  type DronePath,
} from "./timeline";

export type InspectKey = "observation" | "action" | "reward" | "injection";

const SUB_DY = 4;

/** Base symbol with a subscript, safe to follow with more text. */
function Sub({ base, sub }: { base: string; sub: string }) {
  return (
    <>
      <tspan>{base}</tspan>
      <tspan dy={SUB_DY} fontSize="0.72em">
        {sub}
      </tspan>
      <tspan dy={-SUB_DY}>{"​"}</tspan>
    </>
  );
}
const SigmaT = () => <Sub base="σ" sub="t" />;
const SigmaTildeT = () => <Sub base={"σ̃"} sub="t" />;
const Bias = () => (
  <>
    <tspan>(</tspan>
    <Sub base="b" sub="x" />
    <tspan>, </tspan>
    <Sub base="b" sub="y" />
    <tspan>)</tspan>
  </>
);

// Second sub-label line, for boxes whose sub-label does not fit on one line.
const NODE_SUB2: Partial<Record<Exclude<NodeId, "slot">, string>> = {
  exo: "or telemetry",
};

const NODE_TEXT: Record<Exclude<NodeId, "slot">, [ReactNode, ReactNode]> = {
  sim: ["Simulator", "PX4 + jMAVSim"],
  obs: [
    "State observer",
    <>
      <SigmaT /> · 78 values
    </>,
  ],
  rew: [
    "Reward",
    <>
      Step reward
    </>,
  ],
  lrn: ["Learner", "Updates both networks"],
  crt: [
    "Critic",
    <>
      Value from <SigmaT />
    </>,
  ],
  act: [
    "GAP actor",
    <>
      <SigmaTildeT /> · 23 values
    </>,
  ],
  inj: ["Injector", "Bias delivery"],
  uav: ["Target UAV", "PX4 or ArduPilot"],
  exo: ["Observer", "Visual tracking"],
  inj2: ["Injector", "Bias delivery"],
};

function linkLabel(l: Link): ReactNode {
  const lab = l.label;
  if (!lab) return null;
  const anchor = lab.anchor ?? "start";
  const cls = l.kind === "bias" ? "df-lab df-lab-bias" : "df-lab";
  switch (lab.text) {
    case "loss":
      return <text x={lab.x} y={lab.y} textAnchor={anchor} className="df-lab df-loss-label">Loss</text>;
    case "sigma":
    case "sigmaTilde":
    case "sigmaTilde23":
    case "rtotal":
    case "v": {
      const words = {sigma:"State",sigmaTilde:"Partial state",sigmaTilde23:"23 inputs",rtotal:"Reward",v:"Value"};
      return <text x={lab.x} y={lab.y} textAnchor={anchor} className={cls}>{words[lab.text]}</text>;
    }
    case "bias":
      return (
        <text x={lab.x} y={lab.y} textAnchor={anchor} className={cls}>
          <Bias />
        </text>
      );
    case "assumed":
      return (
        <text
          x={lab.x}
          y={lab.y}
          textAnchor={anchor}
          className="df-lab df-lab-assumed"
        >
          Assumed
        </text>
      );
    case "assumed2":
      return (
        <text
          x={lab.x}
          y={lab.y}
          textAnchor="middle"
          className="df-lab df-lab-assumed"
        >
          <tspan x={lab.x}>Bias injection</tspan>
          <tspan x={lab.x} dy={15}>
            (assumed)
          </tspan>
        </text>
      );
  }
}

const TRAIN_LINKS: LinkId[] = [
  "sim_obs",
  "obs_rew",
  "obs_lrn",
  "rew_lrn",
  "lrn_crt",
  "loss_crt",
  "loss_act",
  "crt_lrn",
  "obs_act",
  "act_inj",
  "inj_sim",
];
const ATTACK_LINKS: LinkId[] = ["uav_exo", "exo_act", "act_inj2", "inj2_uav"];

/** What each inspection point highlights. */
const HL: Record<InspectKey, { nodes: NodeId[]; links: LinkId[] }> = {
  observation: { nodes: ["obs", "exo"], links: ["obs_act", "exo_act"] },
  action: { nodes: ["act"], links: ["act_inj", "act_inj2"] },
  reward: { nodes: ["rew"], links: ["rew_lrn"] },
  injection: { nodes: ["inj","inj2"], links: ["inj_sim", "inj2_uav"] },
};

// Highlight the subject of the narration. A manual inspection overrides it until playback resumes.
const FOCUS: (typeof HL)[InspectKey][] = [
  {nodes:["obs","act"],links:["sim_obs","obs_act"]},
  {nodes:["act","inj","sim"],links:["act_inj","inj_sim"]},
  {nodes:["rew","sim","obs"],links:["sim_obs","obs_rew"]},
  {nodes:["lrn","crt"],links:["obs_lrn","rew_lrn","lrn_crt","crt_lrn"]},
  {nodes:["lrn","act","crt"],links:["loss_act","loss_crt"]},
  {nodes:["act"],links:[]},
  {nodes:["exo","act"],links:["uav_exo","exo_act"]},
  {nodes:["uav"],links:["act_inj2","inj2_uav"]},
];

const roleIcons: Record<Exclude<NodeId, "slot">,SymbolName> = {
  sim:"sim", obs:"observe", rew:"reward", lrn:"learn", crt:"critic", act:"actor",
  uav:"drone", exo:"observe", inj:"signal", inj2:"signal",
};

function Box({
  id,
  r,
  hl,
  onPick,
}: {
  id: Exclude<NodeId, "slot">;
  r: Rect;
  hl: boolean;
  onPick?: () => void;
}) {
  const [title, sub] = NODE_TEXT[id];
  const wide = r.w >= 190;
  const withIcon = wide || id !== "obs";
  const inset = wide && ["inj","inj2","lrn","exo","crt","rew"].includes(id)
    ? (r.h - (NODE_SUB2[id] ? 64 : 50)) / 2 : 0;
  return (
    <g className={onPick ? "df-pick" : undefined} onClick={onPick}>
      <rect
        x={r.x}
        y={r.y}
        width={r.w}
        height={r.h} rx={6}
        className={`df-box${hl ? " df-hl" : ""}${id === "act" ? " df-actor" : ""}`}
      />
      <g transform={"translate(0 "+inset+")"}>
      {withIcon && <FigureIcon name={roleIcons[id]} size={wide?19:16} x={r.x+(wide?11:8)} y={r.y+6} className="df-role" />}
      <text x={r.x + (wide?36:withIcon?29:12)} y={r.y + 22} className="df-t">
        {title}
      </text>
      {/* Title baseline 22 (glyph top at the 8 inset); a three-line box sets its sub-lines 14 apart
          so the block still ends 8 above the bottom edge of a 64-tall box. */}
      <text x={r.x + 12} y={r.y + (NODE_SUB2[id] ? 38 : 40)} className="df-s">
        {id==="lrn" && !wide ? "Loss and updates" : sub}
      </text>
      {NODE_SUB2[id] && (
        <text x={r.x + 12} y={r.y + 52} className="df-s">
          {NODE_SUB2[id]}
        </text>
      )}
      </g>
      {wide && id==="obs" && <>
        <path d="M322 104H492" stroke="var(--gap-rule)"/>
        <text x="322" y="127" className="df-s">21 observations</text>
        <text x="322" y="150" className="df-s">+ 2 prior outputs</text>
        <text x="322" y="172" className="df-s">+ 55 internal values</text>
      </>}
    </g>
  );
}

const tFrac = (s: Scene): [number, number] => [
  (s.target[0] - s.area.x) / s.area.w,
  (s.target[1] - s.area.y) / s.area.h,
];
const toSvg = (s: Scene, p: [number, number]): [number, number] => [
  s.area.x + p[0] * s.area.w,
  s.area.y + p[1] * s.area.h,
];

/** First path progress (0..1, of the way to the centre) at which the path comes within `rad` SVG
 *  units of the target centre; 1 if it never does. */
function edgeQ(s: Scene, p: DronePath, rad: number): number {
  const tf = tFrac(s);
  const free = { ...p, reach: 1 };
  const inside = (q: number) => {
    const [x, y] = toSvg(s, pathPoint(free, tf, q));
    return Math.hypot(x - s.target[0], y - s.target[1]) <= rad;
  };
  const n = 400;
  for (let i = 1; i <= n; i++) {
    if (!inside(i / n)) continue;
    let lo = (i - 1) / n;
    let hi = i / n;
    for (let j = 0; j < 30; j++) {
      const m = (lo + hi) / 2;
      if (inside(m)) hi = m;
      else lo = m;
    }
    return hi;
  }
  return 1;
}

/** The path, cut where it reaches `rad` from the target centre (it never goes further in). */
function capPath(s: Scene, p: DronePath, rad: number): DronePath {
  return { ...p, reach: Math.min(p.reach, edgeQ(s, p, rad)) };
}

/** Half-size of the UAV glyph, SVG units, plus a margin: a near miss stops this far outside the ring. */
const GLYPH_CLEAR = 14;

function ghostD(s: Scene, p: DronePath): string {
  const tf = tFrac(s);
  const out: string[] = [];
  for (let i = 0; i <= 24; i++) {
    const [u, v] = pathPoint(p, tf, i / 24);
    out.push(
      `${i ? "L" : "M"}${(s.area.x + u * s.area.w).toFixed(1)},${(s.area.y + v * s.area.h).toFixed(1)}`,
    );
  }
  return out.join(" ");
}

/** Top-down quad X (as in the console): thin arms, rotor discs, body, and a nose on the heading. */
function QuadGlyph() {
  const a = 5.5;
  return (
    <>
      <line x1={-a} y1={-a} x2={a} y2={a} className="df-arm" />
      <line x1={-a} y1={a} x2={a} y2={-a} className="df-arm" />
      {[
        [-a, -a],
        [a, -a],
        [-a, a],
        [a, a],
      ].map(([x, y]) => (
        <circle key={`${x},${y}`} cx={x} cy={y} r={3.9} className="df-rotor" />
      ))}
      <rect
        x={-2.2}
        y={-2.6}
        width={4.4}
        height={5.2}
        rx={1.2}
        className="df-body"
      />
      <path d="M0,-12 L2.6,-8 L-2.6,-8 Z" className="df-nose" />
    </>
  );
}

/** Short radial tick across the ring where the path enters it. */
function EntryTick({ s, path, k }: { s: Scene; path: DronePath; k: string }) {
  const [ex, ey] = toSvg(s, pathPoint(path, tFrac(s), 1));
  const [cx, cy] = s.target;
  const d = Math.hypot(ex - cx, ey - cy) || 1;
  const nx = (ex - cx) / d;
  const ny = (ey - cy) / d;
  return (
    // The fade rule sets opacity on lines, so the show/hide opacity lives on a wrapper group.
    <g data-k={`${k}-tick`} opacity={0}>
      <line
        x1={(cx + nx * (s.r - 4)).toFixed(1)}
        y1={(cy + ny * (s.r - 4)).toFixed(1)}
        x2={(cx + nx * (s.r + 4)).toFixed(1)}
        y2={(cy + ny * (s.r + 4)).toFixed(1)}
        className="df-tick"
      />
    </g>
  );
}

function SceneView({
  s,
  k,
  label,
  ghosts,
  entry,
}: {
  s: Scene;
  k: string;
  label: boolean;
  ghosts?: boolean;
  entry?: DronePath;
}) {
  return (
    <g>
      {ghosts &&
        GHOST_EPISODES.map((p, i) => (
          <path
            key={i}
            d={ghostD(s, capPath(s, p, s.r))}
            className="df-ghost"
          />
        ))}
      <circle cx={s.target[0]} cy={s.target[1]} r={s.r} className="df-target" />
      {label && (
        <text
          x={s.target[0]}
          y={s.target[1] - s.r - 6}
          textAnchor="middle"
          className="df-s df-target-lab"
        >
          target
        </text>
      )}
      <path data-k={`${k}-trail`} className="df-trail" d="" />
      {entry && <EntryTick s={s} path={entry} k={k} />}
      <g data-k={`${k}-drone`} className="df-drone" opacity={0}>
        <QuadGlyph />
      </g>
    </g>
  );
}

function Bars({ r }: { r: Rect }) {
  const x0 = r.x + 34;
  const x1 = r.x + r.w - 12;
  const zx = (x0 + x1) / 2;
  const rows: ["x" | "y", number][] = [
    ["x", r.y + 56],
    ["y", r.y + 72],
  ];
  return (
    <g>
      {rows.map(([axis, y]) => (
        <g key={axis}>
          <text x={r.x + 12} y={y + 4} className="df-s">
            <Sub base="b" sub={axis} />
          </text>
          <rect
            x={x0}
            y={y - 5}
            width={x1 - x0}
            height={10}
            className="df-track"
          />
          <rect
            data-k={`bar-${axis}`}
            x={zx}
            y={y - 4}
            width={0}
            height={8}
            className="df-bar"
          />
          <line x1={zx} x2={zx} y1={y - 7} y2={y + 7} className="df-zero" />
        </g>
      ))}
    </g>
  );
}

interface Props {
  layout: Layout;
  clock: SharedClock;
  actions: [number, number][];
  phase: number;
  inspect: InspectKey;
  onInspect: (k: InspectKey) => void;
  /** Hide tokens (during a manual Train / Deploy switch). */
  quiet: React.RefObject<boolean>;
  labelId: string;
  descId: string;
}

export default function Diagram({
  layout: L,
  clock,
  actions,
  inspect,
  phase,
  onInspect,
  quiet,
  labelId,
  descId,
}: Props) {
  const root = useRef<SVGSVGElement>(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const N = L.nodes;
  const linkBy = Object.fromEntries(L.links.map((l) => [l.id, l])) as Record<
    LinkId,
    Link
  >;
  const hl = FOCUS[phase] ?? HL[inspect];
  // Flight paths cut per layout: the attack ends exactly on the target ring (the entry moment);
  // training episodes stop short of it by the glyph's size, so no UAV is ever drawn at the target.
  const attackPath = useMemo(
    () => capPath(L.uavScene, ATTACK_PATH, L.uavScene.r),
    [L],
  );
  const trainEps = useMemo(
    () =>
      TRAIN_EPISODES.map((e) =>
        capPath(L.simScene, e, L.simScene.r + GLYPH_CLEAR),
      ),
    [L],
  );

  useEffect(() => {
    const svg = root.current;
    if (!svg) return;
    const q = <T extends Element = SVGElement>(k: string) =>
      svg.querySelector<T>(`[data-k="${k}"]`);
    const els = {
      trainOnly: q("trainOnly"),
      trainHead: q("trainHead"),
      attack: q("attack"),
      actor: q("actor"),
      note: q("note"),
      slot: q("slot"),
      barx: q("bar-x"),
      bary: q("bar-y"),
      simDrone: q("sim-drone"),
      simTrail: q("sim-trail"),
      uavDrone: q("uav-drone"),
      uavTrail: q("uav-trail"),
      uavTick: q("uav-tick"),
    };
    const tokens = new Map<LinkId, SVGCircleElement | null>();
    for (const l of L.links)
      tokens.set(l.id, q<SVGCircleElement>(`tok-${l.id}`));
    const act = N.act;
    const zx = act.x + 34 + (act.w - 46) / 2;
    const half = (act.w - 46) / 2;

    const frac = toSvg;

    const drawDrone = (
      s: Scene,
      path: DronePath,
      t: number,
      drone: Element | null,
      trail: Element | null,
    ) => {
      const tf = tFrac(s);
      const prog = pathProgress(path, t);
      const pts: string[] = [];
      const n = 24;
      for (let i = 0; i <= n; i++) {
        const [x, y] = frac(s, pathPoint(path, tf, (prog * i) / n));
        pts.push(`${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`);
      }
      const [x, y] = frac(s, pathPoint(path, tf, prog));
      // Heading: along the path (finite difference), the nose drawn toward -y.
      const a = Math.min(prog, 0.98);
      const [x0, y0] = frac(s, pathPoint(path, tf, a));
      const [x1, y1] = frac(s, pathPoint(path, tf, a + 0.02));
      const deg = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI + 90;
      drone?.setAttribute(
        "transform",
        `translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${deg.toFixed(1)})`,
      );
      trail?.setAttribute("d", pts.join(" "));
    };

    const setBar = (el: Element | null, v: number) => {
      if (!el) return;
      const w = (Math.max(-LIMIT, Math.min(LIMIT, v)) / LIMIT) * half;
      el.setAttribute("x", String(w < 0 ? zx + w : zx));
      el.setAttribute("width", String(Math.max(1, Math.abs(w))));
    };

    const paint = (t: number) => {
      const m = morph(t);
      // Inactive panel: strokes and fills fade (--df-a); text only greys to --df-dim (--df-k), so it
      // stays readable (4.5:1 or better).
      const fade = (el: Element | null, a: number, min: number) => {
        const st = (el as SVGElement | null)?.style;
        st?.setProperty("--df-a", a.toFixed(3));
        st?.setProperty(
          "--df-k",
          Math.max(0, Math.min(1, (a - min) / (1 - min))).toFixed(3),
        );
      };
      fade(els.trainOnly, m.trainOnly, TRAIN_MIN);
      fade(els.trainHead, m.trainOnly, TRAIN_MIN);
      fade(els.attack, m.attack, ATTACK_MIN);
      els.note?.setAttribute("opacity", m.note.toFixed(3));
      els.slot?.setAttribute("opacity", m.slot.toFixed(3));
      // On phones follow the actor through the two stacked environments
      // instead of pushing its caption and transport below the fold.
      if(L.name==="narrow"){
        const top = L.attack.y*m.slide-1;
        svg.setAttribute("viewBox",[-1,top,L.w+2,L.train.h+2].join(" "));
      }
      const [sx, sy] = L.actorShift;
      els.actor?.setAttribute(
        "transform",
        `translate(${(sx * m.slide).toFixed(2)},${(sy * m.slide).toFixed(2)})`,
      );

      const a = actions[Math.min(actions.length - 1, actionIndex(t))] ?? [0, 0];
      setBar(els.barx, a[0]);
      setBar(els.bary, a[1]);

      // Drones: training episodes in the simulator, the approach in the attack environment.
      const ep =
        trainEps.find((e) => t < e.t1) ?? trainEps[trainEps.length - 1];
      drawDrone(
        L.simScene,
        ep,
        Math.min(t, T_TRAIN_END),
        els.simDrone,
        els.simTrail,
      );
      drawDrone(L.uavScene, attackPath, t, els.uavDrone, els.uavTrail);
      // At the end the path stops on the ring: drop the glyph, mark the entry.
      const atEnd = t >= T_END - 1e-3;
      els.uavDrone?.setAttribute("opacity", atEnd ? "0" : "1");
      els.uavTick?.setAttribute("opacity", atEnd ? "1" : "0");
      // The training glyph leaves with the training episodes (it never rests near the target).
      els.simDrone?.setAttribute("opacity", t < T_TRAIN_END ? "1" : "0");

      // Tokens: one explanatory pass per environment, hidden during the recomposition and at the rest frame.
      for (const el of tokens.values()) el?.setAttribute("opacity", "0");
      if (quiet.current || t >= T_END - 1e-3) return;
      let seq: typeof TRAIN_SEQ | null = null;
      let u = 0;
      if (t < T_TRAIN_END) {
        seq = TRAIN_SEQ;
        u = t / T_TRAIN_END;
      } else if (t >= T_DEPLOY) {
        seq = DEPLOY_SEQ;
        u = (t - T_DEPLOY) / (T_END-T_DEPLOY);
      }
      if (!seq) return;
      for (const [id, a0, a1] of seq) {
        if (u < a0 || u >= a1) continue;
        const el = tokens.get(id);
        const link = linkBy[id];
        if (!el || !link) continue;
        const f = (u - a0) / (a1 - a0);
        const e = f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2;
        const [x, y] = pointAt(link.pts, e);
        el.setAttribute("cx", x.toFixed(1));
        el.setAttribute("cy", y.toFixed(1));
        el.setAttribute("opacity", "1");
      }
    };
    paint(clock.t);
    return clock.subscribe(paint);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clock, L, actions, attackPath, trainEps]);

  const marker = (kind: Link["kind"]) => `url(#${uid}-${kind})`;
  const renderLink = (l: Link) => (
    <g key={l.id} data-route={l.id}>
      <path
        d={pathD(l.pts)}
        className={`df-link df-${l.kind}${hl.links.includes(l.id) ? " df-hl" : ""}`}
        markerEnd={marker(l.kind)}
      />
      {linkLabel(l)}
    </g>
  );
  const token = (l: Link) => (
    <circle
      key={l.id}
      data-k={`tok-${l.id}`}
      r={5}
      cx={l.pts[0][0]}
      cy={l.pts[0][1]}
      opacity={0}
      className={`df-tok df-tok-${l.kind}`}
    />
  );
  const pick = (k: InspectKey) => () => onInspect(k);
  const isHl = (id: NodeId) => hl.nodes.includes(id);
  const wide = L.name === "wide";
  const slot = N.slot;

  return (
    <svg
      ref={root}
      viewBox={`-1 -1 ${L.w + 2} ${(wide ? L.h : L.train.h) + 2}`}
      className="df block h-auto w-full" data-stage={phase} style={wide?undefined:{overflow:"hidden"}}
      role="img"
      aria-labelledby={labelId}
      aria-describedby={descId}
    >
      <defs>
        {(["data", "loss", "bias", "assumed"] as const).map((k) => (
          <marker
            key={k}
            id={`${uid}-${k}`}
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="8"
            markerHeight="8"
            markerUnits="userSpaceOnUse"
            orient="auto-start-reverse"
          >
            <path
              d="M0,0.5 L7.5,4 L0,7.5 Z"
              className={`df-head df-head-${k}`}
            />
          </marker>
        ))}
      </defs>

      {/* Environment frames */}
      <rect
        x={L.train.x}
        y={L.train.y}
        width={L.train.w}
        height={L.train.h}
        className="df-frame" rx="10"
      />
      <text
        data-k="trainHead"
        data-fade=""
        x={L.trainHead[0]}
        y={L.trainHead[1]}
        className="df-head-t"
      >
        {wide ? "01　Training in simulation" : "01　Training"}
      </text>
      <rect
        x={L.attack.x}
        y={L.attack.y}
        width={L.attack.w}
        height={L.attack.h}
        className="df-frame" rx="10"
      />

      {!wide&&<>
        <path d="M214 21h13" className="df-link df-data"/>
        <text x={231} y={26} className="df-s">State</text>
        <path d="M280 21h13" className="df-link df-loss"/>
        <text x={297} y={26} className="df-loss-label">Loss</text>
      </>}
      {/* Training-only parts */}
      <g data-k="trainOnly" data-fade="">
        {TRAIN_LINKS.map((id) => renderLink(linkBy[id]))}
        <Box id="sim" r={N.sim} hl={isHl("sim")} />
        <SceneView s={L.simScene} k="sim" label={wide} ghosts />
        <Box id="obs" r={N.obs} hl={isHl("obs")} onPick={pick("observation")} />
        <Box id="rew" r={N.rew} hl={isHl("rew")} onPick={pick("reward")} />
        <Box id="lrn" r={N.lrn} hl={isHl("lrn")} />
        <Box id="crt" r={N.crt} hl={isHl("crt")} />
        <Box id="inj" r={N.inj} hl={isHl("inj")} onPick={pick("injection")} />
      </g>

      {/* Attack environment */}
      <g data-k="attack" data-fade="">
        <text x={L.attackHead[0]} y={L.attackHead[1]} className="df-head-t">
          02　Deployment
        </text>
        {ATTACK_LINKS.map((id) => renderLink(linkBy[id]))}
        <Box id="uav" r={N.uav} hl={isHl("uav")} />
        <SceneView s={L.uavScene} k="uav" label={wide} entry={attackPath} />
        <Box id="exo" r={N.exo} hl={isHl("exo")} onPick={pick("observation")} />
        <Box id="inj2" r={N.inj2} hl={isHl("inj2")} onPick={pick("injection")} />
        <g data-k="slot">
          <rect
            x={slot.x}
            y={slot.y}
            width={slot.w}
            height={slot.h}
            className="df-slot" rx="6"
          />
          {/* An open slot, not an empty box: says what arrives here once training ends. */}
          <text
            x={slot.x + slot.w / 2}
            y={slot.y + slot.h / 2 - 3}
            textAnchor="middle"
            className="df-s"
          >
            <tspan x={slot.x + slot.w / 2}>receives the</tspan>
            <tspan x={slot.x + slot.w / 2} dy={15}>trained actor</tspan>
          </text>
        </g>
      </g>

      {/* Clickable link areas for the inspector (pointer only; the tabs below are the keyboard path) */}
      <g aria-hidden="true">
        {(["obs_act", "exo_act"] as LinkId[]).map((id) => (
          <path
            key={id}
            d={pathD(linkBy[id].pts)}
            className="df-hit"
            onClick={pick("observation")}
          />
        ))}
        {(["act_inj", "act_inj2"] as LinkId[]).map((id) => (
          <path
            key={id}
            d={pathD(linkBy[id].pts)}
            className="df-hit"
            onClick={pick("action")}
          />
        ))}
      </g>

      {wide && <>
        <g transform="translate(896 222)">
          <text y="15" className="df-t">Network inputs</text>
          {[["Critic",78],["Actor",23]].map(([name,count],i)=>
            <g key={name} transform={"translate(0 "+(39+36*i)+")"}>
              <text className="df-s">{name}</text>
              <text className="df-t" x="198" textAnchor="end">{count}</text>
              <rect y="6" width="198" height="8" fill="var(--gap-rule)"/>
              <rect y="6" width={198*23/78} height="8" fill="var(--gap-believed)"/>
              {!i && <rect x={198*23/78} y="6" width={198*55/78} height="8" fill="var(--muted-foreground)"/>}
            </g>
          )}
        </g>
        <text x="600" y="390" textAnchor="middle" className="df-s">Observed motion</text>
      </>}
      <g data-k="note" opacity={0}>
        <rect x={N.act.x} y={N.act.y} width={N.act.w} height={N.act.h} className="df-box" rx={6}/>
        {wide && <FigureIcon name="actor" x={N.act.x+11} y={N.act.y+18} size={19}/>}
        <text x={N.act.x+(wide?36:12)} y={N.act.y+34} className="df-t">Trained actor</text>
        <text x={N.act.x+12} y={N.act.y+57} className="df-s">Same weights ↓</text>
      </g>
      {/* The actor: the same object in both environments */}
      <g data-k="actor">
        <g className="df-pick" onClick={pick("action")}>
          <Box id="act" r={N.act} hl={isHl("act")} />
          <Bars r={N.act} />
        </g>
      </g>

      {/* Tokens */}
      <g>{L.links.map(token)}</g>

    </svg>
  );
}
