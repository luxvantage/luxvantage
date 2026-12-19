// Draws the top-down pitch: home attacks up the screen.
import { PITCH_L, PITCH_W, type Vec } from '../../game/engine/shape';
import type { DotState } from './playback';

export interface Kit { main: string; text: string; gk: string; gkText: string }

const M = 10; // margin in css px

function luminance(hex: string) {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}
function colourDist(a: string, b: string) {
  const pa = parseInt(a.replace('#', ''), 16), pb = parseInt(b.replace('#', ''), 16);
  return Math.hypot(((pa >> 16) & 255) - ((pb >> 16) & 255), ((pa >> 8) & 255) - ((pb >> 8) & 255), (pa & 255) - (pb & 255));
}
const textOn = (bg: string) => (luminance(bg) > 0.6 ? '#111' : '#fff');

/** Home in first colours; away switches to their second colour if the kits clash (or are too close to the grass). */
export function pickKits(home: { primary: string; secondary: string }, away: { primary: string; secondary: string }): [Kit, Kit] {
  const grass = '#2f7d3b';
  const hMain = colourDist(home.primary, grass) < 70 ? home.secondary : home.primary;
  let aMain = away.primary;
  if (colourDist(aMain, hMain) < 110 || colourDist(aMain, grass) < 70) aMain = away.secondary;
  if (colourDist(aMain, hMain) < 110) aMain = luminance(hMain) > 0.5 ? '#1f2937' : '#f8fafc';
  return [
    { main: hMain, text: textOn(hMain), gk: '#facc15', gkText: '#111' },
    { main: aMain, text: textOn(aMain), gk: '#a855f7', gkText: '#fff' },
  ];
}

export function drawPitch(ctx: CanvasRenderingContext2D, w: number, h: number, dots: DotState[], ball: Vec, ballH: number, kits: [Kit, Kit], focus?: number | null) {
  const pw = w - M * 2, ph = h - M * 2;
  const sx = (y: number) => M + (y / PITCH_W) * pw;
  const sy = (x: number) => M + (1 - x / PITCH_L) * ph;
  const k = pw / PITCH_W; // px per metre

  // grass stripes
  ctx.fillStyle = '#2b7a39';
  ctx.fillRect(0, 0, w, h);
  const stripes = 12;
  for (let i = 0; i < stripes; i++) {
    if (i % 2) continue;
    ctx.fillStyle = '#318843';
    ctx.fillRect(0, M + (ph / stripes) * i, w, ph / stripes);
  }
  // lines
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = Math.max(1, k * 0.18);
  ctx.strokeRect(M, M, pw, ph);
  ctx.beginPath(); ctx.moveTo(M, sy(PITCH_L / 2)); ctx.lineTo(M + pw, sy(PITCH_L / 2)); ctx.stroke();
  ctx.beginPath(); ctx.arc(sx(PITCH_W / 2), sy(PITCH_L / 2), 9.15 * k, 0, Math.PI * 2); ctx.stroke();
  for (const end of [0, 1]) {
    const gx = end ? PITCH_L : 0;
    const dir = end ? -1 : 1;
    const box = (depth: number, width: number) => {
      const y0 = sy(gx), y1 = sy(gx + dir * depth);
      ctx.strokeRect(sx(PITCH_W / 2 - width / 2), Math.min(y0, y1), width * k, Math.abs(y1 - y0));
    };
    box(16.5, 40.3);
    box(5.5, 18.3);
    ctx.beginPath(); ctx.arc(sx(PITCH_W / 2), sy(gx + dir * 11), Math.max(1.2, k * 0.3), 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
    // goal
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    const gy = sy(gx);
    ctx.fillRect(sx(PITCH_W / 2 - 3.66), end ? gy - 2.2 * k : gy, 7.32 * k, 2.2 * k * 0.6);
  }

  // players
  const r = Math.max(6, k * 1.55);
  ctx.font = `800 ${Math.round(r * 1.05)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const d of dots) {
    const x = sx(d.pos.y), y = sy(d.pos.x);
    const kit = kits[d.team];
    ctx.beginPath(); ctx.ellipse(x + r * 0.25, y + r * 0.35, r, r * 0.8, 0, 0, Math.PI * 2); ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = d.gk ? kit.gk : kit.main; ctx.fill();
    ctx.lineWidth = d.hasBall || d.pid === focus ? 2.5 : 1.2;
    ctx.strokeStyle = d.hasBall ? '#c6f432' : d.pid === focus ? '#fff' : 'rgba(0,0,0,0.55)';
    ctx.stroke();
    ctx.fillStyle = d.gk ? kit.gkText : kit.text;
    ctx.fillText(String(d.num), x, y + 0.5);
  }

  // ball (+ shadow when in the air)
  const bx = sx(ball.y), by = sy(ball.x);
  const br = Math.max(3, k * 0.6) * (1 + ballH * 0.12);
  ctx.beginPath(); ctx.ellipse(bx + ballH * k * 0.5, by + ballH * k * 0.7, br * 0.9, br * 0.6, 0, 0, Math.PI * 2); ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fill();
  ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  ctx.lineWidth = 1; ctx.strokeStyle = '#111'; ctx.stroke();
}
