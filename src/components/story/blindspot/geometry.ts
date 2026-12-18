// Geometry of the two BlindSpot drawings (SVG units). The wide drawing is shown 1:1 in a 72rem
// figure; the narrow one is a vertical recomposition for phones (not a shrunken wide drawing).

export type Pt = [number, number];
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Geo {
  key: "w" | "n";
  W: number;
  H: number;
  attacker: Rect;
  dashed: Pt[];
  dashedLabel: { x: number; y: number };
  /** "Typical rates" note, right-aligned near the Hz labels. */
  ratesNote: { x: number; y: number };
  imu: Rect;
  junction: { cx: number; cy: number; r: number };
  junctionLabel?: { x: number; y: number };
  rate: Rect;
  motors: Rect;
  gps: Rect;
  ekf: Rect;
  /** Straight fast path from the IMU to the drone panel (pulses travel it, hidden under boxes). */
  fast: Pt[];
  gpsPath: Pt[];
  branch: Pt[];
  teal: Pt[];
  tealLabel: { x: number; y: number; anchor: "start" | "end" };
  /** Divider between diagram and drone panel (wide only). */
  divider?: Pt[];
  scene: { x: number; y: number; w: number; h: number; ground: number; droneX: number; droneY: number; pxPerM: number; s: number };
  chart: { x: number; y: number; w: number; h: number; titleY: number };
}

// Spacing: a 16-unit outer inset in the wide drawing (12 in the
// narrow one); boxes in a row share one y and one h; box text sits 12 in from the box edges with the
// title baseline at y + 18 (inset 8 plus the cap height) and body lines at y + 38 + 17i.
export const WIDE: Geo = {
  key: "w",
  W: 1152,
  H: 354,
  // Both layouts place the external source above the IMU.
  attacker: { x: 16, y: -96, w: 180, h: 52 },
  dashed: [
    [101, -44],
    [101, 16],
  ],
  dashedLabel: { x: 112, y: -10 },
  // right-aligned with the Hz labels it annotates (GPS right edge - 12)
  ratesNote: { x: 184, y: 148 },
  imu: { x: 16, y: 16, w: 180, h: 72 },
  junction: { cx: 286, cy: 52, r: 13 },
  junctionLabel: { x: 266, y: 27 },
  rate: { x: 336, y: 16, w: 180, h: 72 },
  motors: { x: 566, y: 16, w: 120, h: 72 },
  gps: { x: 16, y: 158, w: 180, h: 72 },
  ekf: { x: 336, y: 158, w: 200, h: 72 },
  // ends on the scene panel's content edge (divider + 16), under the "Actual motion" label
  fast: [
    [196, 52],
    [792, 52],
  ],
  // into the EKF 20 from its top (branch) and 20 from its bottom (GPS)
  gpsPath: [
    [196, 210],
    [336, 210],
  ],
  branch: [
    [236, 52],
    [236, 178],
    [336, 178],
  ],
  teal: [
    [396, 158],
    [396, 116],
    [286, 116],
    [286, 65],
  ],
  tealLabel: { x: 406, y: 126, anchor: "start" },
  divider: [
    [776, -92],
    [776, 226],
  ],
  // scene content 792..1136 (centre 964); the drone's whole motion envelope (814..1114) is centred on it
  scene: { x: 792, y: -88, w: 344, h: 148, ground: 46, droneX: 1030, droneY: -12, pxPerM: 3.6, s: 0.86 },
  chart: { x: 836, y: 104, w: 300, h: 76, titleY: 86 },
};

export const NARROW: Geo = {
  key: "n",
  W: 358,
  H: 692,
  // right edge on the right column's left edge (x200)
  attacker: { x: 12, y: 12, w: 188, h: 52 },
  dashed: [
    [64, 64],
    [64, 108],
  ],
  dashedLabel: { x: 74, y: 92 },
  ratesNote: { x: 334, y: 98 },
  imu: { x: 12, y: 108, w: 170, h: 68 },
  junction: { cx: 97, cy: 208, r: 12 },
  rate: { x: 12, y: 264, w: 170, h: 68 },
  motors: { x: 12, y: 356, w: 170, h: 34 },
  gps: { x: 200, y: 108, w: 146, h: 68 },
  ekf: { x: 200, y: 216, w: 146, h: 68 },
  fast: [
    [97, 176],
    [97, 410],
  ],
  gpsPath: [
    [273, 176],
    [273, 216],
  ],
  branch: [
    [97, 186],
    [222, 186],
    [222, 216],
  ],
  teal: [
    [200, 256],
    [130, 256],
    [130, 208],
    [109, 208],
  ],
  // free labels end on the right inset (x346), like the chart's right-hand labels
  tealLabel: { x: 346, y: 304, anchor: "end" },
  // scene content 12..346 (centre 179); motion envelope 37..321
  scene: { x: 12, y: 410, w: 334, h: 150, ground: 554, droneX: 245, droneY: 492, pxPerM: 4, s: 0.9 },
  // plot-left x42 is the attacker title's x (one start column); the "0.06" label starts at the 12 inset
  chart: { x: 42, y: 600, w: 304, h: 60, titleY: 584 },
};

/** Fraction along the fast path (straight, two points) where a box begins and where it ends. */
export function fastSpan(g: Geo, b: Rect): [number, number] {
  const [[x0, y0], [x1, y1]] = g.fast;
  const horiz = y0 === y1;
  const len = horiz ? x1 - x0 : y1 - y0;
  const a = horiz ? b.x - x0 : b.y - y0;
  const e = horiz ? b.x + b.w - x0 : b.y + b.h - y0;
  return [a / len, e / len];
}

/** Point at fraction f (0..1) along a polyline, by length. */
export function along(pts: Pt[], f: number): Pt {
  let total = 0;
  const seg: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    seg.push(d);
    total += d;
  }
  let rem = Math.min(Math.max(f, 0), 1) * total;
  for (let i = 0; i < seg.length; i++) {
    if (rem <= seg[i] || i === seg.length - 1) {
      const k = seg[i] ? rem / seg[i] : 0;
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k];
    }
    rem -= seg[i];
  }
  return pts[pts.length - 1];
}

export const poly = (pts: Pt[]) => "M" + pts.map((p) => `${p[0]} ${p[1]}`).join("L");
