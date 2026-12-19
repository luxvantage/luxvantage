import { BADGE_H, BADGE_W, outlinePath } from './shapes';
import { renderDesign, type BadgeDesign } from './BadgeDesigner';

// "Make it realistic": OpenAI Images API, edit endpoint (image-to-image).
// Key comes from this browser's localStorage (AI settings) or VITE_OPENAI_API_KEY.

export interface AiSettings {
  apiKey: string;
  model: string;
  quality: 'low' | 'medium' | 'high';
  count: number;
}

const KEY = 'utl.ai.settings';

export function aiSettings(): AiSettings {
  let stored: Partial<AiSettings> = {};
  try { stored = JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { /* ignore */ }
  const envKey = (import.meta.env?.VITE_OPENAI_API_KEY as string | undefined) ?? '';
  return {
    apiKey: stored.apiKey || envKey || '',
    model: stored.model || 'gpt-image-1',
    quality: stored.quality ?? 'medium',
    count: stored.count ?? 4,
  };
}

export function saveAiSettings(s: AiSettings) {
  localStorage.setItem(KEY, JSON.stringify(s));
}

/** Square 1024px PNG of the sketch on white, with an ink outline (what we send to the API). */
export async function sketchPng(design: BadgeDesign): Promise<Blob> {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, size, size);
  const s = (size * 0.86) / BADGE_H;
  g.translate((size - BADGE_W * s) / 2, (size - BADGE_H * s) / 2);
  g.scale(s, s);
  g.drawImage(renderDesign(design, 2), 0, 0, BADGE_W, BADGE_H);
  g.lineWidth = 10;
  g.strokeStyle = '#1a1410';
  g.stroke(outlinePath(design.outline));
  return new Promise((res) => c.toBlob((b) => res(b!), 'image/png'));
}

export function badgePrompt(o: { clubName: string; initials: string; founded: number; colors: { primary: string; secondary: string } }) {
  return [
    `Turn this sketch into a polished, realistic football club crest for "${o.clubName}".`,
    'Embroidered / metallic finish, crisp edges, subtle bevel and shine, professional sports branding.',
    'Keep the same overall shape, layout, symbols, colours and any text exactly as drawn',
    `(club colours ${o.colors.primary} and ${o.colors.secondary}; initials "${o.initials}", founded ${o.founded}).`,
    'Centred on a plain white background, no extra text, no mockup, no photo background.',
  ].join(' ');
}

export async function realisticBadges(
  design: BadgeDesign,
  o: { clubName: string; initials: string; founded: number; colors: { primary: string; secondary: string }; settings: AiSettings },
): Promise<string[]> {
  const form = new FormData();
  form.append('model', o.settings.model);
  form.append('image', await sketchPng(design), 'badge-sketch.png');
  form.append('prompt', badgePrompt(o));
  form.append('n', String(o.settings.count));
  form.append('size', '1024x1024');
  form.append('quality', o.settings.quality);
  const res = await fetch('https://api.openai.com/v1/images/edits', {
    method: 'POST',
    headers: { Authorization: `Bearer ${o.settings.apiKey}` },
    body: form,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error?.message ?? `HTTP ${res.status}`);
  const data = (json.data ?? []) as { b64_json?: string; url?: string }[];
  const images = data.map((d) => (d.b64_json ? `data:image/png;base64,${d.b64_json}` : d.url ?? '')).filter(Boolean);
  if (!images.length) throw new Error('no images returned');
  return images;
}
