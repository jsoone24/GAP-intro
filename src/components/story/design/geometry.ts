// Both layouts keep the actor in the same column across training and deployment.
export type NodeId = "sim" | "obs" | "rew" | "lrn" | "crt" | "act" | "inj" | "uav" | "exo" | "inj2" | "slot";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** "data": solid ink; "bias": the computed bias (orange); "assumed": the assumed delivery (dashed grey). */
export type LinkKind = "data" | "loss" | "bias" | "assumed";

export type LinkId =
  | "sim_obs"
  | "obs_rew"
  | "obs_lrn"
  | "rew_lrn"
  | "lrn_crt"
  | "loss_crt"
  | "loss_act"
  | "crt_lrn"
  | "obs_act"
  | "act_inj"
  | "inj_sim"
  | "uav_exo"
  | "exo_act"
  | "act_inj2"
  | "inj2_uav";

/** A label beside a link. `lines` are drawn one under the other. */
export interface LinkLabel {
  x: number;
  y: number;
  anchor?: "start" | "middle" | "end";
  /** Label key, rendered by the diagram (symbols need tspans). */
  text: "loss" | "sigma" | "sigmaTilde" | "sigmaTilde23" | "rtotal" | "v" | "bias" | "assumed" | "assumed2";
}

export interface Link {
  id: LinkId;
  kind: LinkKind;
  pts: [number, number][];
  label?: LinkLabel;
}

export interface Scene {
  /** Area inside a UAV box where the top-down drone scene is drawn. */
  area: Rect;
  /** Target circle centre and radius. */
  target: [number, number];
  r: number;
}

export interface Layout {
  name: "wide" | "narrow";
  w: number;
  h: number;
  train: Rect;
  attack: Rect;
  /** Header baselines of the two environments. */
  trainHead: [number, number];
  attackHead: [number, number];
  nodes: Record<NodeId, Rect>;
  links: Link[];
  /** Translation that takes the training actor to the attack environment. */
  actorShift: [number, number];
  simScene: Scene;
  uavScene: Scene;
}

// Edge and centre helpers, so every link starts and ends exactly on a box edge (0 gap) and a
// link between stacked boxes runs on their shared centre x.
const L_ = (r: Rect) => r.x;
const R_ = (r: Rect) => r.x + r.w;
const T_ = (r: Rect) => r.y;
const B_ = (r: Rect) => r.y + r.h;
const CX = (r: Rect) => r.x + r.w / 2;
const CY = (r: Rect) => r.y + r.h / 2;
const shift = (r: Rect, dx: number, dy: number): Rect => ({ ...r, x: r.x + dx, y: r.y + dy });

// The two rows share the same UAV, delivery and actor columns. The training
// graph above the actor is the additional information available in simulation.
const WIDE: Layout = (() => {
  const rect = (x:number,y:number,h:number):Rect => ({x,y,w:198,h});
  const sim = rect(16,48,274);
  const obs = rect(308,48,138);
  const rew = rect(896,48,58);
  const crt = rect(896,122,80);
  const lrn = rect(602,122,80);
  const act = rect(602,234,88);
  const inj = rect(308,234,88);
  const slot = shift(act,0,190);
  const inj2 = shift(inj,0,190);
  const exo = rect(896,424,88);
  const uav = rect(16,386,126);
  const links: Link[] = [
    {id:"sim_obs",kind:"data",pts:[[214,80],[308,80]]},
    {id:"obs_rew",kind:"data",pts:[[506,77],[896,77]],label:{x:701,y:68,anchor:"middle",text:"sigma"}},
    {id:"obs_lrn",kind:"data",pts:[[506,162],[602,162]],label:{x:554,y:153,anchor:"middle",text:"sigma"}},
    {id:"rew_lrn",kind:"data",pts:[[896,96],[758,96],[758,122]],label:{x:847,y:112,anchor:"middle",text:"rtotal"}},
    // Inputs, optimization signals and the returning value have independent ports.
    {id:"lrn_crt",kind:"data",pts:[[800,137],[896,137]],label:{x:848,y:130,anchor:"middle",text:"sigma"}},
    {id:"loss_crt",kind:"loss",pts:[[800,163],[896,163]],label:{x:848,y:156,anchor:"middle",text:"loss"}},
    {id:"crt_lrn",kind:"data",pts:[[896,189],[800,189]],label:{x:848,y:207,anchor:"middle",text:"v"}},
    {id:"obs_act",kind:"data",pts:[[466,186],[466,216],[636,216],[636,234]],label:{x:598,y:210,anchor:"end",text:"sigmaTilde"}},
    {id:"loss_act",kind:"loss",pts:[[743,202],[743,234]],label:{x:753,y:223,text:"loss"}},
    {id:"act_inj",kind:"bias",pts:[[602,278],[506,278]],label:{x:554,y:268,anchor:"middle",text:"bias"}},
    {id:"inj_sim",kind:"assumed",pts:[[308,278],[214,278]],label:{x:261,y:268,anchor:"middle",text:"assumed"}},
    {id:"uav_exo",kind:"data",pts:[[214,398],[995,398],[995,424]]},
    {id:"exo_act",kind:"data",pts:[[896,468],[800,468]],label:{x:848,y:458,anchor:"middle",text:"sigmaTilde23"}},
    {id:"act_inj2",kind:"bias",pts:[[602,468],[506,468]],label:{x:554,y:458,anchor:"middle",text:"bias"}},
    {id:"inj2_uav",kind:"assumed",pts:[[308,468],[214,468]],label:{x:261,y:458,anchor:"middle",text:"assumed"}},
  ];
  return {
    name:"wide",w:1110,h:528,
    train:{x:0,y:0,w:1110,h:338},attack:{x:0,y:350,w:1110,h:178},
    trainHead:[16,29],attackHead:[16,378],
    nodes:{sim,obs,rew,lrn,crt,act,inj,uav,exo,inj2,slot},links,actorShift:[0,190],
    simScene:{area:{x:32,y:112,w:166,h:190},target:[115,160],r:13},
    uavScene:{area:{x:36,y:439,w:150,h:56},target:[166,465],r:11},
  };
})();

// Narrow: a 12-unit inset on every panel edge (content 12..348). Left column 12..156 (simulator,
// injector, actor), right column 188..340 (observer, reward, learning manager, critic; the
// observer -> learning manager bypass runs at 348). Two-line boxes are 56 tall (52 when the second
// line has no subscript), so the text block keeps at least 8 below it. The attack panel is the
// training panel moved down by `dy`, so the actor's slide is one straight translation.
const NARROW: Layout = (() => {
  const sim: Rect = { x: 12, y: 44, w: 144, h: 112 };
  const inj: Rect = { x: 12, y: 184, w: 144, h: 52 };
  const act: Rect = { x: 12, y: 264, w: 144, h: 88 };
  const obs: Rect = { x: 188, y: 44, w: 152, h: 56 };
  const rew: Rect = { x: 188, y: 124, w: 152, h: 56 };
  const lrn: Rect = { x: 188, y: 204, w: 152, h: 56 };
  const crt: Rect = { x: 188, y: 296, w: 152, h: 56 };
  // Leave a small inset below the training actor.
  const trainH = 366;
  const dy = trainH + 24;
  const uav = shift(sim, 0, dy);
  const inj2 = shift(inj, 0, dy);
  const slot = shift(act, 0, dy);
  const exo: Rect = { x: 188, y: 44 + dy, w: 152, h: 64 };
  const nodes: Record<NodeId, Rect> = { sim, obs, rew, lrn, crt, act, inj, uav, exo, inj2, slot };
  const xBy = R_(obs) + 8; // 348: bypass, on the panel's 12 inset
  // Left-column links run 48 in from the column edge (not its centre), so the one-line "Assumed
  // delivery" label beside them ends clear of the right column.
  const cxL = L_(act) + 48;
  const cxR = CX(rew);
  const links: Link[] = [
    { id: "sim_obs", kind: "data", pts: [[R_(sim), CY(obs)], [L_(obs), CY(obs)]] },
    { id: "obs_rew", kind: "data", pts: [[cxR, B_(obs)], [cxR, T_(rew)]], label: { x: cxR + 8, y: B_(obs) + 17, text: "sigma" } },
    { id: "obs_lrn", kind: "data", pts: [[R_(obs), CY(obs)], [xBy, CY(obs)], [xBy, CY(lrn)], [R_(lrn), CY(lrn)]] },
    { id: "rew_lrn", kind: "data", pts: [[cxR, B_(rew)], [cxR, T_(lrn)]], label: { x: cxR + 8, y: B_(rew) + 17, text: "rtotal" } },
    { id: "lrn_crt", kind: "data", pts: [[cxR - 24, B_(lrn)], [cxR - 24, T_(crt)]], label: { x: cxR - 32, y: B_(lrn) + 23, anchor: "end", text: "sigma" } },
    { id: "crt_lrn", kind: "data", pts: [[cxR + 24, T_(crt)], [cxR + 24, B_(lrn)]], label: { x: cxR + 32, y: B_(lrn) + 23, text: "v" } },
    { id:"obs_act",kind:"data",pts:[[188,88],[166,88],[166,284],[156,284]] },
    { id:"loss_act",kind:"loss",pts:[[188,246],[178,246],[178,332],[156,332]] },
    { id:"loss_crt",kind:"loss",pts:[[264,260],[264,296]] },
    { id: "act_inj", kind: "bias", pts: [[cxL, T_(act)], [cxL, B_(inj)]], label: { x: cxL + 8, y: B_(inj) + 19, text: "bias" } },
    { id: "inj_sim", kind: "assumed", pts: [[cxL, T_(inj)], [cxL, B_(sim)]], label: { x: cxL + 8, y: B_(sim) + 19, text: "assumed" } },
    { id: "uav_exo", kind: "data", pts: [[R_(uav), CY(exo)], [L_(exo), CY(exo)]] },
    { id: "exo_act", kind: "data", pts: [[cxR, B_(exo)], [cxR, CY(slot)], [R_(slot), CY(slot)]], label: { x: cxR + 8, y: (B_(exo) + CY(slot)) / 2 + 4, text: "sigmaTilde23" } },
    { id: "act_inj2", kind: "bias", pts: [[cxL, T_(slot)], [cxL, B_(inj2)]], label: { x: cxL + 8, y: B_(inj2) + 19, text: "bias" } },
    { id: "inj2_uav", kind: "assumed", pts: [[cxL, T_(inj2)], [cxL, B_(uav)]], label: { x: cxL + 8, y: B_(uav) + 19, text: "assumed" } },
  ];
  return {
    name: "narrow",
    w: 360,
    h: dy + B_(act) + 12,
    train: { x: 0, y: 0, w: 360, h: trainH },
    attack: { x: 0, y: dy, w: 360, h: B_(act) + 12 },
    trainHead: [12, 26],
    attackHead: [12, dy + 26],
    nodes,
    links,
    actorShift: [0, dy],
    simScene: { area: { x: 20, y: 96, w: 128, h: 54 }, target: [120, 118], r: 10 },
    uavScene: { area: { x: 20, y: 96 + dy, w: 128, h: 54 }, target: [120, 118 + dy], r: 10 },
  };
})();

export const LAYOUTS = { wide: WIDE, narrow: NARROW };

/** Polyline helpers. */
export function polyLength(pts: [number, number][]): number {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return L;
}

export function pointAt(pts: [number, number][], f: number): [number, number] {
  const total = polyLength(pts);
  let d = Math.max(0, Math.min(1, f)) * total;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const seg = Math.hypot(x1 - x0, y1 - y0);
    if (d <= seg || i === pts.length - 1) {
      const u = seg ? Math.min(1, d / seg) : 0;
      return [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u];
    }
    d -= seg;
  }
  return pts[pts.length - 1];
}

export function pathD(pts: [number, number][]): string {
  return pts.map(([x, y], i) => `${i ? "L" : "M"}${x},${y}`).join(" ");
}
