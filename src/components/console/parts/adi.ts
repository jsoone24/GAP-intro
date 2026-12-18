// Attitude indicator with two horizons: the TRUE attitude (ink line, ground half shaded) and the
// attitude the autopilot BELIEVES (--gap-believed line), over a fixed aircraft symbol. Where the two
// horizons disagree, the controller is flying on a wrong picture of its own attitude.
//
// Conventions: roll right-wing-down +, pitch nose-up +. A right roll tilts the horizon
// counter-clockwise on screen (ground rises on the right): canvas rotate(-roll). Nose up moves the
// horizon down: translate(0, +pitch * k). The roll pointers ride on the sky, so they move with it.
import type { Sample } from "../../../lib/flight/episode";
import { alpha, type Palette } from "./canvas";

const D2R = Math.PI / 180;
const ROLL_TICKS = [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60];

export function paintAdi(
  ctx: CanvasRenderingContext2D,
  size: number,
  p: Palette,
  s: Sample,
): void {
  const c = size / 2;
  const R = c - 11; // room for the roll scale outside the dial
  const k = R / 45; // px per degree of pitch: 45 deg puts the horizon on the rim

  ctx.clearRect(0, 0, size, size);

  // Fixed roll scale above the dial.
  ctx.strokeStyle = p.muted;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const a of ROLL_TICKS) {
    const ang = (a - 90) * D2R;
    const long = a % 30 === 0;
    const r0 = R + 2;
    const r1 = R + (long ? 8 : 5);
    ctx.moveTo(c + Math.cos(ang) * r0, c + Math.sin(ang) * r0);
    ctx.lineTo(c + Math.cos(ang) * r1, c + Math.sin(ang) * r1);
  }
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, R, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, size, size);

  // TRUE horizon with its ground half and a short pitch ladder.
  ctx.save();
  ctx.translate(c, c);
  ctx.rotate(-s.true.roll * D2R);
  ctx.translate(0, s.true.pitch * k);
  ctx.fillStyle = p.surface;
  ctx.fillRect(-2 * R, 0, 4 * R, 4 * R);
  ctx.strokeStyle = alpha(p.true, 0.45);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const a of [-30, -20, -10, 10, 20, 30]) {
    const y = -a * k;
    const half = a % 20 === 0 ? R * 0.28 : R * 0.16;
    ctx.moveTo(-half, y);
    ctx.lineTo(half, y);
  }
  ctx.stroke();
  ctx.strokeStyle = p.true;
  ctx.lineWidth = 1.75;
  ctx.beginPath();
  ctx.moveTo(-2 * R, 0);
  ctx.lineTo(2 * R, 0);
  ctx.stroke();
  ctx.restore();

  // BELIEVED horizon: a line with short ticks on its ground side.
  ctx.save();
  ctx.translate(c, c);
  ctx.rotate(-s.est.roll * D2R);
  ctx.translate(0, s.est.pitch * k);
  ctx.strokeStyle = p.believed;
  ctx.lineWidth = 2.25;
  ctx.beginPath();
  ctx.moveTo(-2 * R, 0);
  ctx.lineTo(2 * R, 0);
  for (const x of [-0.7, -0.4, 0.4, 0.7]) {
    ctx.moveTo(x * R, 0);
    ctx.lineTo(x * R, 6);
  }
  ctx.stroke();
  ctx.restore();

  ctx.restore(); // clip

  // Dial rim.
  ctx.beginPath();
  ctx.arc(c, c, R, 0, Math.PI * 2);
  ctx.lineWidth = 1;
  ctx.strokeStyle = p.rule;
  ctx.stroke();

  // Fixed aircraft symbol (the body).
  ctx.lineCap = "round";
  ctx.strokeStyle = p.bg;
  ctx.lineWidth = 5;
  wings(ctx, c, R);
  ctx.strokeStyle = p.fg;
  ctx.lineWidth = 2.5;
  wings(ctx, c, R);
  ctx.beginPath();
  ctx.arc(c, c, 2.5, 0, Math.PI * 2);
  ctx.fillStyle = p.fg;
  ctx.fill();

  // Roll pointers on the scale: believed first, true on top.
  pointer(ctx, c, R, s.est.roll, p.believed, p.bg);
  pointer(ctx, c, R, s.true.roll, p.true, p.bg);
}

function wings(ctx: CanvasRenderingContext2D, c: number, R: number) {
  ctx.beginPath();
  ctx.moveTo(c - R * 0.5, c);
  ctx.lineTo(c - R * 0.16, c);
  ctx.lineTo(c - R * 0.08, c + 5);
  ctx.moveTo(c + R * 0.5, c);
  ctx.lineTo(c + R * 0.16, c);
  ctx.lineTo(c + R * 0.08, c + 5);
  ctx.stroke();
}

function pointer(
  ctx: CanvasRenderingContext2D,
  c: number,
  R: number,
  roll: number,
  color: string,
  halo: string,
) {
  ctx.save();
  ctx.translate(c, c);
  ctx.rotate(-roll * D2R);
  ctx.beginPath();
  ctx.moveTo(0, -R + 1);
  ctx.lineTo(-4.5, -R + 8.5);
  ctx.lineTo(4.5, -R + 8.5);
  ctx.closePath();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = halo;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}
