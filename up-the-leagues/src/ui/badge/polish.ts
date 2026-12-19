import { BADGE_H, BADGE_W, outlinePath } from './shapes';
import { renderDesign, type BadgeDesign } from './BadgeDesigner';

// Offline "Make it realistic": no network. Cleans the drawing (smoothed lines,
// tidied colours) and dresses it as a finished badge with a metallic border,
// shine and a drop shadow. Produces four finishes.

type Finish = 'gold' | 'silver' | 'enamel' | 'embroidered';

const METALS: Record<'gold' | 'silver', string[]> = {
  gold: ['#6e4f0c', '#f9e79a', '#b8861b', '#fff4c2', '#8c6414', '#e8c65a'],
  silver: ['#4b5560', '#f2f5f8', '#9aa4ae', '#ffffff', '#5f6a75', '#d5dbe1'],
};

/** Blur + threshold + palette snap: smooths shaky strokes and tidies colours. */
export function cleanDrawing(src: HTMLCanvasElement, maxColors = 7): HTMLCanvasElement {
  const w = src.width, h = src.height;
  const blurred = document.createElement('canvas');
  blurred.width = w; blurred.height = h;
  const bg = blurred.getContext('2d', { willReadFrequently: true })!;
  bg.filter = `blur(${Math.max(1.5, w / 260)}px)`;
  bg.drawImage(src, 0, 0);
  bg.filter = 'none';
  const img = bg.getImageData(0, 0, w, h);
  const d = img.data;

  // palette from the original (unblurred) pixels: most common quantised colours
  const og = src.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  const counts = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < og.length; i += 16) {
    if (og[i + 3] < 200) continue;
    const key = ((og[i] >> 4) << 8) | ((og[i + 1] >> 4) << 4) | (og[i + 2] >> 4);
    const e = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++; e.r += og[i]; e.g += og[i + 1]; e.b += og[i + 2];
    counts.set(key, e);
  }
  const palette: [number, number, number][] = [];
  for (const e of [...counts.values()].sort((a, b) => b.n - a.n)) {
    const c: [number, number, number] = [e.r / e.n, e.g / e.n, e.b / e.n];
    if (palette.every((p) => (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2 > 45 ** 2)) palette.push(c);
    if (palette.length >= maxColors) break;
  }
  if (!palette.length) palette.push([255, 255, 255]);

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 110) { d[i + 3] = 0; continue; }
    // un-premultiply the blurred edge colour, then snap to the nearest palette colour
    let best = palette[0], bd = Infinity;
    for (const p of palette) {
      const dd = (p[0] - d[i]) ** 2 + (p[1] - d[i + 1]) ** 2 + (p[2] - d[i + 2]) ** 2;
      if (dd < bd) { bd = dd; best = p; }
    }
    d[i] = best[0]; d[i + 1] = best[1]; d[i + 2] = best[2]; d[i + 3] = 255;
  }
  bg.putImageData(img, 0, 0);
  // light anti-aliasing pass
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  const og2 = out.getContext('2d')!;
  og2.filter = 'blur(0.7px)';
  og2.drawImage(blurred, 0, 0);
  return out;
}

function metalGradient(g: CanvasRenderingContext2D, stops: string[], angle: number) {
  const r = 420;
  const cx = BADGE_W / 2, cy = BADGE_H / 2;
  const grd = g.createLinearGradient(cx - Math.cos(angle) * r, cy - Math.sin(angle) * r, cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
  stops.forEach((s, i) => grd.addColorStop(i / (stops.length - 1), s));
  return grd;
}

function compose(clean: HTMLCanvasElement, outline: Path2D, finish: Finish, colors: { primary: string; secondary: string }, seed: number): string {
  const scale = 1.2;
  const pad = 40;
  const c = document.createElement('canvas');
  c.width = (BADGE_W + pad * 2) * scale;
  c.height = (BADGE_H + pad * 2) * scale;
  const g = c.getContext('2d')!;
  g.scale(scale, scale);
  g.translate(pad, pad);
  const angle = 0.6 + ((seed * 0.37) % 1.2);

  // drop shadow
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.55)';
  g.shadowBlur = 28;
  g.shadowOffsetY = 16;
  g.fillStyle = '#000';
  g.fill(outline);
  g.restore();

  // base + drawing
  g.save();
  g.clip(outline);
  g.fillStyle = finish === 'embroidered' ? colors.secondary : '#f3f1e7';
  g.fillRect(0, 0, BADGE_W, BADGE_H);
  g.drawImage(clean, 0, 0, BADGE_W, BADGE_H);

  if (finish === 'embroidered') {
    // thread texture: fine diagonal hatching
    g.globalAlpha = 0.16;
    g.strokeStyle = '#000';
    g.lineWidth = 1;
    for (let x = -BADGE_H; x < BADGE_W; x += 5) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + BADGE_H, BADGE_H); g.stroke(); }
    g.globalAlpha = 0.1;
    g.strokeStyle = '#fff';
    for (let x = -BADGE_H + 2; x < BADGE_W; x += 5) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + BADGE_H, BADGE_H); g.stroke(); }
    g.globalAlpha = 1;
  }
  // enamel / metal depth: darker towards the edges
  const vign = g.createRadialGradient(BADGE_W / 2, BADGE_H * 0.42, 60, BADGE_W / 2, BADGE_H / 2, 360);
  vign.addColorStop(0, 'rgba(0,0,0,0)');
  vign.addColorStop(1, finish === 'embroidered' ? 'rgba(0,0,0,0.18)' : 'rgba(0,0,0,0.32)');
  g.fillStyle = vign;
  g.fillRect(0, 0, BADGE_W, BADGE_H);
  // shine
  if (finish !== 'embroidered') {
    const shine = g.createLinearGradient(0, 0, BADGE_W * 0.7, BADGE_H * 0.7);
    shine.addColorStop(0, 'rgba(255,255,255,0.45)');
    shine.addColorStop(0.45, 'rgba(255,255,255,0.08)');
    shine.addColorStop(0.5, 'rgba(255,255,255,0)');
    g.fillStyle = shine;
    g.beginPath();
    g.ellipse(BADGE_W * 0.32, BADGE_H * 0.18, BADGE_W * 0.55, BADGE_H * 0.3, -0.5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.beginPath();
    g.moveTo(BADGE_W * 0.62, 0); g.lineTo(BADGE_W * 0.72, 0); g.lineTo(BADGE_W * 0.2, BADGE_H); g.lineTo(BADGE_W * 0.1, BADGE_H);
    g.fill();
  }
  g.restore();

  // border
  g.lineJoin = 'round';
  if (finish === 'gold' || finish === 'silver') {
    g.lineWidth = 34; g.strokeStyle = '#1a1410'; g.stroke(outline);
    g.lineWidth = 26; g.strokeStyle = metalGradient(g, METALS[finish], angle); g.stroke(outline);
    g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,0.7)'; g.stroke(outline);
  } else if (finish === 'enamel') {
    g.lineWidth = 34; g.strokeStyle = '#0b1320'; g.stroke(outline);
    g.lineWidth = 22; g.strokeStyle = colors.primary; g.stroke(outline);
    g.lineWidth = 6; g.strokeStyle = metalGradient(g, METALS.gold, angle); g.stroke(outline);
  } else {
    g.lineWidth = 30; g.strokeStyle = colors.primary; g.stroke(outline);
    g.lineWidth = 3; g.strokeStyle = '#f3f1e7'; g.setLineDash([9, 7]); g.stroke(outline);
    g.setLineDash([]);
    g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,0.5)'; g.stroke(outline);
  }
  return c.toDataURL('image/png');
}

export function polishBadge(design: BadgeDesign, o: { primary: string; secondary: string; seed?: number }): string[] {
  const raw = renderDesign(design, 1);
  const clean = cleanDrawing(raw);
  const outline = outlinePath(design.outline);
  const order: Finish[] = ['gold', 'silver', 'enamel', 'embroidered'];
  const seed = o.seed ?? 0;
  return order.map((f, i) => compose(clean, outline, f, o, seed + i));
}

export { BADGE_W, BADGE_H };
