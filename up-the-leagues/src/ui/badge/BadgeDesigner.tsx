import { useCallback, useEffect, useRef, useState } from 'react';
import { BADGE_H, BADGE_W, OUTLINES, STAMPS, drawStamp, outlinePath, type OutlineId, type StampId } from './shapes';
import { polishBadge } from './polish';
import { aiSettings, realisticBadges, saveAiSettings, type AiSettings } from './aiBadge';
import './badge.css';

export type Op =
  | { t: 'stroke'; pts: number[]; color: string; size: number; erase: boolean }
  | { t: 'stamp'; stamp: StampId; x: number; y: number; size: number; color: string }
  | { t: 'text'; text: string; x: number; y: number; size: number; color: string }
  | { t: 'fill'; color: string }
  | { t: 'clear' };

export interface BadgeDesign {
  outline: OutlineId;
  ops: Op[];
}

type Tool = 'brush' | 'eraser' | 'stamp' | 'text' | 'fill';

const PALETTE = ['#ffffff', '#111111', '#d4af37', '#9aa3ad', '#c8102e', '#003399', '#1b5e20', '#f9d71c', '#0b1f44', '#7a1f3d', '#6cb4e4', '#e65100', '#6a1b9a', '#00897b'];
const SIZES = [4, 10, 20, 36];

function strokePath(g: CanvasRenderingContext2D, pts: number[]) {
  g.beginPath();
  if (pts.length === 2) { g.arc(pts[0], pts[1], 0.01, 0, Math.PI * 2); return; }
  g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length - 2; i += 2) {
    const mx = (pts[i] + pts[i + 2]) / 2, my = (pts[i + 1] + pts[i + 3]) / 2;
    g.quadraticCurveTo(pts[i], pts[i + 1], mx, my);
  }
  g.lineTo(pts[pts.length - 2], pts[pts.length - 1]);
}

export function drawOp(g: CanvasRenderingContext2D, op: Op, clip: Path2D) {
  g.save();
  g.clip(clip);
  switch (op.t) {
    case 'clear':
      g.clearRect(0, 0, BADGE_W, BADGE_H);
      break;
    case 'fill':
      g.fillStyle = op.color;
      g.fill(clip);
      break;
    case 'stroke':
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.lineWidth = op.size;
      g.strokeStyle = op.color;
      if (op.erase) g.globalCompositeOperation = 'destination-out';
      strokePath(g, op.pts);
      if (op.pts.length === 2) { g.fillStyle = op.color; g.lineWidth = 0; g.beginPath(); g.arc(op.pts[0], op.pts[1], op.size / 2, 0, Math.PI * 2); g.fill(); }
      else g.stroke();
      break;
    case 'stamp':
      drawStamp(g, op, clip);
      break;
    case 'text':
      g.fillStyle = op.color;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `900 ${op.size}px system-ui, 'Arial Black', sans-serif`;
      g.lineWidth = Math.max(2, op.size * 0.06);
      g.strokeStyle = 'rgba(0,0,0,0.25)';
      g.strokeText(op.text, op.x, op.y);
      g.fillText(op.text, op.x, op.y);
      break;
  }
  g.restore();
}

/** Render a design (drawing only, transparent outside the outline) at a given scale. */
export function renderDesign(design: BadgeDesign, scale = 1, target?: HTMLCanvasElement): HTMLCanvasElement {
  const c = target ?? document.createElement('canvas');
  c.width = BADGE_W * scale;
  c.height = BADGE_H * scale;
  const g = c.getContext('2d')!;
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.clearRect(0, 0, BADGE_W, BADGE_H);
  const clip = outlinePath(design.outline);
  for (const op of design.ops) drawOp(g, op, clip);
  return c;
}

/** The plain hand-drawn badge with an ink border, as a PNG data URL. */
export function exportPlain(design: BadgeDesign, scale = 1): string {
  const pad = 14;
  const c = document.createElement('canvas');
  c.width = (BADGE_W + pad * 2) * scale;
  c.height = (BADGE_H + pad * 2) * scale;
  const g = c.getContext('2d')!;
  g.scale(scale, scale);
  g.translate(pad, pad);
  g.drawImage(renderDesign(design, scale), 0, 0, BADGE_W, BADGE_H);
  g.lineWidth = 12;
  g.strokeStyle = '#1a1410';
  g.lineJoin = 'round';
  g.stroke(outlinePath(design.outline));
  return c.toDataURL('image/png');
}

export const defaultDesign = (primary: string, outline: OutlineId = 'shield'): BadgeDesign => ({ outline, ops: [{ t: 'fill', color: primary }] });

interface Props {
  clubName: string;
  initials: string;
  founded: number;
  colors: { primary: string; secondary: string };
  initial?: BadgeDesign;
  onSave: (pngDataUrl: string, design: BadgeDesign) => void;
  onCancel?: () => void;
}

export function BadgeDesigner({ clubName, initials, founded, colors, initial, onSave, onCancel }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const [design, setDesign] = useState<BadgeDesign>(initial ?? defaultDesign(colors.primary));
  const [redo, setRedo] = useState<Op[]>([]);
  const [tool, setTool] = useState<Tool>('brush');
  const [color, setColor] = useState(colors.secondary);
  const [size, setSize] = useState(10);
  const [stamp, setStamp] = useState<StampId>('star');
  const [stampSize, setStampSize] = useState(70);
  const [text, setText] = useState(initials);
  const [results, setResults] = useState<null | { mode: 'ai' | 'offline'; images: string[]; error?: string; loading?: boolean }>(null);
  const [showSettings, setShowSettings] = useState(false);
  const live = useRef<Op | null>(null);
  const scale = 2;

  const redraw = useCallback(() => {
    if (canvas.current) renderDesign(design, scale, canvas.current);
  }, [design]);

  useEffect(redraw, [redraw]);

  // outline guide: dim everything outside the badge
  useEffect(() => {
    const c = overlay.current!;
    c.width = BADGE_W * scale; c.height = BADGE_H * scale;
    const g = c.getContext('2d')!;
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.clearRect(0, 0, BADGE_W, BADGE_H);
    const p = outlinePath(design.outline);
    g.fillStyle = 'rgba(6, 30, 18, 0.75)';
    g.beginPath();
    g.rect(0, 0, BADGE_W, BADGE_H);
    g.fill();
    g.globalCompositeOperation = 'destination-out';
    g.fill(p);
    g.globalCompositeOperation = 'source-over';
    g.lineWidth = 6;
    g.strokeStyle = '#1a1410';
    g.stroke(p);
    g.setLineDash([10, 8]);
    g.lineWidth = 2;
    g.strokeStyle = '#f3f1e7';
    g.stroke(p);
  }, [design.outline]);

  const commit = (op: Op) => {
    setDesign((d) => ({ ...d, ops: [...d.ops, op] }));
    setRedo([]);
  };

  const toBadge = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * BADGE_W, ((e.clientY - r.top) / r.height) * BADGE_H];
  };

  const onDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const [x, y] = toBadge(e);
    if (tool === 'brush' || tool === 'eraser') {
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      live.current = { t: 'stroke', pts: [x, y], color, size, erase: tool === 'eraser' };
      drawLive();
    } else if (tool === 'stamp') {
      commit({ t: 'stamp', stamp, x, y, size: stampSize, color });
    } else if (tool === 'text') {
      if (text.trim()) commit({ t: 'text', text: text.trim(), x, y, size: stampSize, color });
    } else if (tool === 'fill') {
      commit({ t: 'fill', color });
    }
  };
  const onMove = (e: React.PointerEvent) => {
    const op = live.current;
    if (!op || op.t !== 'stroke') return;
    const [x, y] = toBadge(e);
    const n = op.pts.length;
    if (Math.hypot(x - op.pts[n - 2], y - op.pts[n - 1]) < 2) return;
    op.pts.push(x, y);
    drawLive();
  };
  const onUp = () => {
    if (live.current) { commit(live.current); live.current = null; }
  };
  const drawLive = () => {
    const c = canvas.current!;
    const g = c.getContext('2d')!;
    // replay committed ops + the live stroke (fast enough for hundreds of ops)
    renderDesign(design, scale, c);
    g.setTransform(scale, 0, 0, scale, 0, 0);
    drawOp(g, live.current!, outlinePath(design.outline));
  };

  const undo = () => {
    if (design.ops.length <= 0) return;
    const last = design.ops[design.ops.length - 1];
    setDesign({ ...design, ops: design.ops.slice(0, -1) });
    setRedo([...redo, last]);
  };
  const redoOp = () => {
    if (!redo.length) return;
    setDesign({ ...design, ops: [...design.ops, redo[redo.length - 1]] });
    setRedo(redo.slice(0, -1));
  };

  const makeRealistic = async (attempt = 0) => {
    const s = aiSettings();
    if (!s.apiKey) {
      const images = polishBadge(design, { primary: colors.primary, secondary: colors.secondary, seed: attempt });
      setResults({ mode: 'offline', images });
      return;
    }
    setResults({ mode: 'ai', images: [], loading: true });
    try {
      const images = await realisticBadges(design, { clubName, initials, founded, colors, settings: s });
      setResults({ mode: 'ai', images });
    } catch (err) {
      const fallback = polishBadge(design, { primary: colors.primary, secondary: colors.secondary, seed: attempt });
      setResults({ mode: 'offline', images: fallback, error: `AI request failed: ${(err as Error).message}. Showing offline polish instead.` });
    }
  };

  const swatches = [colors.primary, colors.secondary, ...PALETTE.filter((c) => c !== colors.primary && c !== colors.secondary)];

  return (
    <div className="bd">
      <div className="bd-top">
        <div className="seg">
          {(Object.keys(OUTLINES) as OutlineId[]).map((id) => (
            <button key={id} className={design.outline === id ? 'on' : ''} onClick={() => setDesign({ ...design, outline: id })}>{OUTLINES[id].label}</button>
          ))}
        </div>
      </div>

      <div className="bd-canvas-wrap">
        <canvas ref={canvas} className="bd-canvas" />
        <canvas ref={overlay} className="bd-overlay"
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} />
      </div>

      <div className="bd-tools">
        {([['brush', '🖌', 'Brush'], ['eraser', '⌫', 'Eraser'], ['fill', '🪣', 'Fill'], ['stamp', '★', 'Stamps'], ['text', 'T', 'Text']] as [Tool, string, string][]).map(([id, icon, label]) => (
          <button key={id} className={`bd-tool ${tool === id ? 'on' : ''}`} onClick={() => setTool(id)} title={label}><span>{icon}</span><small>{label}</small></button>
        ))}
        <button className="bd-tool" onClick={undo} disabled={!design.ops.length} title="Undo"><span>↶</span><small>Undo</small></button>
        <button className="bd-tool" onClick={redoOp} disabled={!redo.length} title="Redo"><span>↷</span><small>Redo</small></button>
        <button className="bd-tool" onClick={() => commit({ t: 'clear' })} title="Clear"><span>✕</span><small>Clear</small></button>
      </div>

      <div className="bd-row bd-colors">
        {swatches.map((c, i) => (
          <button key={c} className={`bd-swatch ${color === c ? 'on' : ''} ${i < 2 ? 'club' : ''}`} style={{ background: c }} onClick={() => setColor(c)} aria-label={`Colour ${c}`} />
        ))}
        <label className="bd-swatch custom" title="Custom colour">
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />+
        </label>
      </div>

      {(tool === 'brush' || tool === 'eraser') && (
        <div className="bd-row">
          <span className="muted small-text">Size</span>
          {SIZES.map((s) => (
            <button key={s} className={`bd-size ${size === s ? 'on' : ''}`} onClick={() => setSize(s)}><i style={{ width: Math.max(4, s * 0.6), height: Math.max(4, s * 0.6) }} /></button>
          ))}
        </div>
      )}
      {tool === 'stamp' && (
        <>
          <div className="bd-row bd-stamps">
            {STAMPS.map((s) => (
              <button key={s.id} className={`bd-stamp ${stamp === s.id ? 'on' : ''}`} onClick={() => setStamp(s.id)} title={s.label}><span>{s.icon}</span><small>{s.label}</small></button>
            ))}
          </div>
          <label className="bd-row"><span className="muted small-text">Stamp size</span><input type="range" min={20} max={200} value={stampSize} onChange={(e) => setStampSize(Number(e.target.value))} /></label>
          <p className="muted tiny-text">Tap the badge to place. Stripes, hoops and sash cover the whole badge.</p>
        </>
      )}
      {tool === 'text' && (
        <>
          <div className="bd-row">
            <input className="bd-text" value={text} maxLength={14} onChange={(e) => setText(e.target.value)} />
            <button className="btn small" onClick={() => setText(initials)}>{initials}</button>
            <button className="btn small" onClick={() => setText(`EST. ${founded}`)}>EST. {founded}</button>
          </div>
          <label className="bd-row"><span className="muted small-text">Text size</span><input type="range" min={20} max={160} value={stampSize} onChange={(e) => setStampSize(Number(e.target.value))} /></label>
          <p className="muted tiny-text">Tap the badge where the text should go.</p>
        </>
      )}
      {tool === 'fill' && <p className="muted tiny-text">Tap the badge to fill it with the selected colour.</p>}

      <div className="bd-actions">
        <button className="btn primary big" onClick={() => makeRealistic(0)}>✨ Make it realistic</button>
        <div className="bd-row">
          <button className="btn" onClick={() => onSave(exportPlain(design, 1), design)}>Use my drawing</button>
          <button className="btn ghost" onClick={() => setShowSettings(true)}>AI settings</button>
          {onCancel && <button className="btn ghost" onClick={onCancel}>Cancel</button>}
        </div>
        <p className="muted tiny-text">{aiSettings().apiKey ? `AI: ${aiSettings().model} (${aiSettings().quality} quality)` : 'No AI key set: "Make it realistic" uses the offline polish.'}</p>
      </div>

      {results && (
        <div className="bd-modal" onClick={() => !results.loading && setResults(null)}>
          <div className="bd-sheet" onClick={(e) => e.stopPropagation()}>
            <h3>{results.mode === 'ai' ? 'AI versions' : 'Polished versions'}</h3>
            {results.error && <p className="bad small-text">{results.error}</p>}
            {results.mode === 'offline' && !results.error && <p className="muted small-text">Offline polish: smoothed lines, metallic border, shine and shadow. Add an API key in AI settings for AI versions.</p>}
            {results.loading ? (
              <div className="bd-loading"><div className="spinner" /><p>Painting your crest… (10–40 s)</p></div>
            ) : (
              <div className="bd-results">
                {results.images.map((src, i) => (
                  <button key={i} className="bd-result" onClick={() => { onSave(src, design); setResults(null); }}>
                    <img src={src} alt={`Version ${i + 1}`} />
                  </button>
                ))}
                <button className="bd-result mine" onClick={() => { onSave(exportPlain(design, 1), design); setResults(null); }}>
                  <img src={exportPlain(design, 0.5)} alt="My drawing" />
                  <small>Keep my drawing</small>
                </button>
              </div>
            )}
            {!results.loading && (
              <div className="bd-row">
                <button className="btn" onClick={() => makeRealistic(Math.floor(Math.random() * 1000) + 1)}>↻ Try again</button>
                <button className="btn ghost" onClick={() => setResults(null)}>Back to drawing</button>
              </div>
            )}
          </div>
        </div>
      )}
      {showSettings && <AiSettingsSheet onClose={() => setShowSettings(false)} />}
    </div>
  );
}

export function AiSettingsSheet({ onClose }: { onClose: () => void }) {
  const [s, setS] = useState<AiSettings>(aiSettings());
  return (
    <div className="bd-modal" onClick={onClose}>
      <div className="bd-sheet" onClick={(e) => e.stopPropagation()}>
        <h3>AI badge settings</h3>
        <p className="small-text">"Make it realistic" uses the <strong>OpenAI Images API</strong> (image edit / image-to-image). Your key is stored only in this browser and sent only to api.openai.com.</p>
        <label className="field"><span>OpenAI API key</span>
          <input type="password" value={s.apiKey} placeholder="sk-…" onChange={(e) => setS({ ...s, apiKey: e.target.value.trim() })} />
        </label>
        <label className="field"><span>Model</span>
          <input value={s.model} onChange={(e) => setS({ ...s, model: e.target.value.trim() })} />
        </label>
        <div className="field"><span>Quality (cost per image)</span>
          <div className="seg">
            {(['low', 'medium', 'high'] as const).map((q) => <button key={q} className={s.quality === q ? 'on' : ''} onClick={() => setS({ ...s, quality: q })}>{q}</button>)}
          </div>
        </div>
        <label className="field"><span>Versions per try</span>
          <input type="number" min={1} max={4} value={s.count} onChange={(e) => setS({ ...s, count: Math.max(1, Math.min(4, Number(e.target.value))) })} />
        </label>
        <p className="muted tiny-text">You can also put VITE_OPENAI_API_KEY in up-the-leagues/.env.local; a key typed here takes priority.</p>
        <div className="bd-row">
          <button className="btn primary" onClick={() => { saveAiSettings(s); onClose(); }}>Save</button>
          <button className="btn ghost" onClick={() => { saveAiSettings({ ...s, apiKey: '' }); onClose(); }}>Remove key</button>
        </div>
      </div>
    </div>
  );
}
