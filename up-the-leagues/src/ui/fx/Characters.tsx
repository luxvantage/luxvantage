import { useEffect, useRef, useState } from 'react';
import type { Pose } from '../../three/character';
import { LiveScene, portraits, type CharacterSpec, type Framing } from '../../three/stage';

/** A character rendered once to an image and cached – cheap enough for long lists. */
export function Portrait({ spec, size = 64, framing = 'bust', className }: { spec: CharacterSpec; size?: number; framing?: Framing; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const key = JSON.stringify(spec);
  useEffect(() => {
    let alive = true;
    portraits.get(spec, framing, Math.max(96, size)).then((u) => alive && setSrc(u));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, framing, size]);
  return (
    <span className={`portrait ${className ?? ''}`} style={{ width: size, height: size }}>
      {src ? <img src={src} width={size} height={size} alt="" draggable={false} /> : <i className="portrait-ph" />}
    </span>
  );
}

/** Live animated 3D characters (idle breathing, blinking, head turns). Use sparingly. */
export function LiveCharacters({ specs, framing = 'full', spacing = 1.0, className, pose }: { specs: CharacterSpec[]; framing?: Framing; spacing?: number; className?: string; pose?: Pose }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<LiveScene | null>(null);
  useEffect(() => {
    scene.current = new LiveScene(canvas.current!, framing);
    return () => scene.current?.dispose();
  }, [framing]);
  useEffect(() => {
    const s = scene.current!;
    s.clear();
    specs.forEach((spec, i) => {
      const ch = s.add(spec, (i - (specs.length - 1) / 2) * spacing);
      if (specs.length > 1) ch.root.rotation.y = i === 0 ? 0.35 : -0.35;
    });
    if (specs.length > 1 && framing === 'full') {
      s.camera.position.set(0, 0.9, 4.2 + specs.length * 0.4);
      s.camera.lookAt(0, 0.7, 0);
    }
  }, [JSON.stringify(specs), spacing, framing]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (pose) for (const c of scene.current?.characters ?? []) c.pose = pose;
  }, [pose, JSON.stringify(specs)]); // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={canvas} className={`live3d ${className ?? ''}`} />;
}

/** Small popup with the scorer's 3D face celebrating. */
export function GoalPopup({ spec, title, subtitle, onDone, duration = 3800 }: { spec: CharacterSpec; title: string; subtitle: string; onDone: () => void; duration?: number }) {
  useEffect(() => {
    const t = setTimeout(onDone, duration);
    return () => clearTimeout(t);
  }, [onDone, duration]);
  return (
    <div className="goal-pop" onClick={onDone}>
      <LiveCharacters specs={[{ ...spec, mood: 'happy' }]} framing="bust" pose="celebrate" className="goal-pop-3d" />
      <div className="goal-pop-text">
        <b>{title}</b>
        <span>{subtitle}</span>
      </div>
    </div>
  );
}
