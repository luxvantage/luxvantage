// Badge outlines and stamps for the badge designer. Badge space is 500 x 600.

export const BADGE_W = 500;
export const BADGE_H = 600;

export type OutlineId = 'shield' | 'classic' | 'round' | 'modern';

export const OUTLINES: Record<OutlineId, { label: string; d: string }> = {
  shield: { label: 'Shield', d: 'M40 40 H460 V300 C460 450 340 540 250 580 C160 540 40 450 40 300 Z' },
  classic: { label: 'Classic', d: 'M40 75 L135 40 L250 75 L365 40 L460 75 V320 C460 460 340 540 250 580 C160 540 40 460 40 320 Z' },
  round: { label: 'Round', d: 'M250 70 A230 230 0 1 1 249.9 70 Z' },
  modern: { label: 'Modern', d: 'M70 40 H430 Q465 40 465 75 V380 L250 580 L35 380 V75 Q35 40 70 40 Z' },
};

const pathCache = new Map<string, Path2D>();
export function outlinePath(id: OutlineId): Path2D {
  let p = pathCache.get(id);
  if (!p) { p = new Path2D(OUTLINES[id].d); pathCache.set(id, p); }
  return p;
}

export type StampId = 'shield' | 'circle' | 'star' | 'stripes' | 'hoops' | 'sash' | 'lion' | 'bird' | 'fox' | 'fish' | 'bull' | 'ball';

export const STAMPS: { id: StampId; label: string; icon: string }[] = [
  { id: 'shield', label: 'Shield', icon: '⛉' },
  { id: 'circle', label: 'Ring', icon: '◯' },
  { id: 'star', label: 'Star', icon: '★' },
  { id: 'ball', label: 'Ball', icon: '⚽' },
  { id: 'stripes', label: 'Stripes', icon: '▥' },
  { id: 'hoops', label: 'Hoops', icon: '▤' },
  { id: 'sash', label: 'Sash', icon: '◩' },
  { id: 'lion', label: 'Lion', icon: '🦁' },
  { id: 'bird', label: 'Bird', icon: '🐦' },
  { id: 'fox', label: 'Fox', icon: '🦊' },
  { id: 'fish', label: 'Fish', icon: '🐟' },
  { id: 'bull', label: 'Bull', icon: '🐂' },
];

/** Unit-space (-1..1) silhouettes for the animal stamps. */
const ANIMALS: Record<string, string> = {
  bird: 'M-1 -0.1 C-0.6 -0.6 -0.2 -0.4 0 0 C0.2 -0.4 0.6 -0.6 1 -0.1 C0.55 -0.25 0.25 -0.05 0.12 0.3 L0 0.8 L-0.12 0.3 C-0.25 -0.05 -0.55 -0.25 -1 -0.1 Z',
  fox: 'M-0.8 -0.9 L-0.35 -0.35 L0.35 -0.35 L0.8 -0.9 L0.75 0 C0.6 0.4 0.25 0.7 0 0.95 C-0.25 0.7 -0.6 0.4 -0.75 0 Z',
  fish: 'M-0.95 0 C-0.5 -0.6 0.3 -0.6 0.6 0 C0.3 0.6 -0.5 0.6 -0.95 0 Z M0.55 0 L1 -0.45 L0.95 0 L1 0.45 Z',
  bull: 'M-1 -0.7 C-0.9 -0.3 -0.6 -0.2 -0.4 -0.25 L0.4 -0.25 C0.6 -0.2 0.9 -0.3 1 -0.7 C0.95 -0.1 0.7 0.05 0.5 0.05 L0.45 0.55 C0.35 0.85 -0.35 0.85 -0.45 0.55 L-0.5 0.05 C-0.7 0.05 -0.95 -0.1 -1 -0.7 Z',
};

export interface StampOp {
  stamp: StampId;
  x: number;
  y: number;
  size: number;
  color: string;
}

export function drawStamp(g: CanvasRenderingContext2D, op: StampOp, clip: Path2D) {
  const { x, y, size: s, color } = op;
  g.save();
  g.fillStyle = color;
  g.strokeStyle = color;
  switch (op.stamp) {
    case 'stripes':
      g.clip(clip);
      for (let i = 0; i < 6; i++) g.fillRect(55 + i * 80, 0, 40, 600);
      break;
    case 'hoops':
      g.clip(clip);
      for (let i = 0; i < 5; i++) g.fillRect(0, 70 + i * 110, 500, 50);
      break;
    case 'sash':
      g.clip(clip);
      g.beginPath();
      g.moveTo(0, 80); g.lineTo(80, 0); g.lineTo(500, 470); g.lineTo(500, 600); g.lineTo(440, 600); g.closePath();
      g.fill();
      break;
    case 'shield': {
      g.translate(x, y);
      g.scale(s / 100, s / 100);
      g.lineWidth = 12;
      g.stroke(new Path2D('M-80 -90 H80 V0 C80 60 30 90 0 105 C-30 90 -80 60 -80 0 Z'));
      break;
    }
    case 'circle':
      g.lineWidth = Math.max(6, s * 0.12);
      g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.stroke();
      break;
    case 'star': {
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? s : s * 0.42;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        g.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
      }
      g.closePath(); g.fill();
      break;
    }
    case 'ball': {
      g.fillStyle = '#ffffff';
      g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.fill();
      g.lineWidth = Math.max(3, s * 0.07); g.strokeStyle = color; g.stroke();
      g.fillStyle = color;
      g.beginPath();
      for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5; g.lineTo(x + s * 0.38 * Math.cos(a), y + s * 0.38 * Math.sin(a)); }
      g.closePath(); g.fill();
      break;
    }
    case 'lion': {
      // mane
      g.beginPath();
      for (let i = 0; i < 24; i++) {
        const r = i % 2 === 0 ? s : s * 0.8;
        const a = (i * Math.PI) / 12;
        g.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
      }
      g.closePath(); g.fill();
      // face cut-out in white, features in colour
      g.fillStyle = '#ffffff';
      g.beginPath(); g.ellipse(x, y + s * 0.05, s * 0.55, s * 0.62, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = color;
      g.beginPath(); g.arc(x - s * 0.2, y - s * 0.1, s * 0.07, 0, Math.PI * 2); g.arc(x + s * 0.2, y - s * 0.1, s * 0.07, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(x - s * 0.12, y + s * 0.15); g.lineTo(x + s * 0.12, y + s * 0.15); g.lineTo(x, y + s * 0.3); g.closePath(); g.fill();
      g.lineWidth = Math.max(2, s * 0.05);
      g.beginPath(); g.moveTo(x, y + s * 0.3); g.lineTo(x, y + s * 0.42); g.moveTo(x - s * 0.15, y + s * 0.48); g.quadraticCurveTo(x, y + s * 0.38, x + s * 0.15, y + s * 0.48); g.stroke();
      break;
    }
    default: {
      const d = ANIMALS[op.stamp];
      if (d) {
        g.translate(x, y);
        g.scale(s, s);
        g.fill(new Path2D(d), 'evenodd');
      }
    }
  }
  g.restore();
}
