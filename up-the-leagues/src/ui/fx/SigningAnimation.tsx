import { useEffect, useRef, useState } from 'react';
import type { Appearance } from '../../game/appearance';
import { SigningScene, signingTimeline } from '../../three/signing';
import { reducedMotion } from '../../three/stage';
import { playChant, playCrowd, playShutter } from '../sound';
import './signing.css';

export interface SigningInfo {
  clubName: string;
  clubColors: { primary: string; secondary: string };
  badgeUrl: string;
  playerName: string;
  shirtName: string;
  number: number;
  position: string;
  ovr: number;
  age: number;
  feeLabel: string; // "£2.4m", "Free", "Loan (50% wages)"
  contractLabel: string; // "4 years", "Season-long loan"
  kind: 'transfer' | 'loan' | 'free';
  big: boolean;
  player: Appearance;
  manager: Appearance;
}

/** Full-screen skippable signing celebration. Falls back to a static card when motion is reduced. */
export function SigningAnimation({ info, onDone, forceReducedMotion, sound = true }: { info: SigningInfo; onDone: () => void; forceReducedMotion?: boolean; sound?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const flash = useRef<HTMLDivElement>(null);
  const reduce = forceReducedMotion ?? reducedMotion();
  const tl = signingTimeline(info.big);
  const [phase, setPhase] = useState<'intro' | 'banner' | 'card'>('intro');

  useEffect(() => {
    if (reduce) return;
    const stops: (() => void)[] = [];
    const scene = new SigningScene({
      canvas: canvas.current!,
      badgeUrl: info.badgeUrl,
      clubColors: info.clubColors,
      player: info.player,
      manager: info.manager,
      shirtName: info.shirtName,
      number: info.number,
      big: info.big,
      onFlash: () => {
        const el = flash.current;
        if (el) { el.classList.remove('go'); void el.offsetWidth; el.classList.add('go'); }
        if (sound) playShutter(info.big ? 0.3 : 0.2);
      },
    });
    if (sound) {
      stops.push(playCrowd(tl.end, info.big ? 0.22 : 0.12));
      if (info.big) setTimeout(() => stops.push(playChant(0.14)), tl.shirt * 1000);
    }
    const timers = [
      setTimeout(() => setPhase('banner'), tl.banner * 1000),
      setTimeout(() => setPhase('card'), tl.card * 1000),
      setTimeout(onDone, tl.end * 1000),
    ];
    return () => { scene.dispose(); timers.forEach(clearTimeout); stops.forEach((s) => s()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const card = (
    <div className={`sg-card ${info.big ? 'big' : ''}`} style={{ borderColor: info.clubColors.primary }}>
      <img src={info.badgeUrl} alt="" className="sg-card-badge" />
      <div className="sg-card-kind">{info.kind === 'loan' ? 'LOAN SIGNING' : info.kind === 'free' ? 'FREE TRANSFER' : 'NEW SIGNING'}</div>
      <h2>{info.playerName}</h2>
      <div className="sg-card-sub">#{info.number} · {info.position} · {info.age} yrs</div>
      <div className="sg-card-grid">
        <div><b>{info.ovr}</b><span>Overall</span></div>
        <div><b>{info.feeLabel}</b><span>Fee</span></div>
        <div><b>{info.contractLabel}</b><span>Contract</span></div>
      </div>
      <div className="sg-tap">Tap to continue</div>
    </div>
  );

  if (reduce) {
    return (
      <div className="sg-root reduced" onClick={onDone} role="dialog" aria-label="New signing">
        <div className="sg-banner static">{info.big ? 'HERE WE GO!!' : 'HERE WE GO!'}</div>
        {card}
      </div>
    );
  }

  return (
    <div className={`sg-root ${info.big ? 'big' : ''}`} onClick={onDone} role="dialog" aria-label="New signing">
      <div className="sg-dim" />
      <canvas ref={canvas} className="sg-canvas" />
      <div ref={flash} className="sg-flash" />
      {phase !== 'intro' && <div className="sg-banner">{info.big ? 'HERE WE GO!!' : 'HERE WE GO!'}</div>}
      {phase === 'card' && card}
      <div className="sg-skip">Tap to skip</div>
    </div>
  );
}
