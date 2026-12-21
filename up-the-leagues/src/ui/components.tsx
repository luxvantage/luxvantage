import type { ReactNode } from 'react';
import { attrBand } from '../game/ratings';
import { POSITION_NAMES, type Fixture, type GameState, type Player, type Position } from '../game/types';
import { Crest } from './Crest';
import { useNav } from './nav';

export function Card({ title, right, children, className }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className ?? ''}`}>
      {(title || right) && <header className="card-head"><h3>{title}</h3>{right}</header>}
      {children}
    </section>
  );
}

export function ClubLink({ state, id, size = 20, short = false }: { state: GameState; id: number; size?: number; short?: boolean }) {
  const nav = useNav();
  const club = state.clubs[id];
  return (
    <button className={`club-link ${id === state.userClubId ? 'is-user' : ''}`} onClick={(e) => { e.stopPropagation(); nav.push({ type: 'club', id }); }}>
      {size > 0 && <Crest club={club} size={size} />}
      <span>{short ? club.short : club.name}</span>
    </button>
  );
}

export function PlayerLink({ player }: { player: Player }) {
  const nav = useNav();
  return (
    <button className="player-link" onClick={(e) => { e.stopPropagation(); nav.push({ type: 'player', id: player.id }); }}>
      {player.first[0]}. {player.last}
    </button>
  );
}

export function AttrBar({ label, value, range }: { label: string; value: number; range?: [number, number] }) {
  const v = Math.round(value);
  if (range) {
    const [lo, hi] = range;
    return (
      <div className="attr-row">
        <span className="attr-label">{label}</span>
        <div className="attr-track">
          <div className={`attr-fill band-${attrBand((lo + hi) / 2)} is-range`} style={{ left: `${lo}%`, width: `${Math.max(2, hi - lo)}%` }} />
        </div>
        <span className="attr-val muted">{lo}–{hi}</span>
      </div>
    );
  }
  return (
    <div className="attr-row">
      <span className="attr-label">{label}</span>
      <div className="attr-track"><div className={`attr-fill band-${attrBand(v)}`} style={{ width: `${v}%` }} /></div>
      <span className={`attr-val band-text-${attrBand(v)}`}>{v}</span>
    </div>
  );
}

export function Ovr({ value, small }: { value: number; small?: boolean }) {
  return <span className={`ovr band-${attrBand(value)} ${small ? 'small' : ''}`}>{Math.round(value)}</span>;
}

export function Pos({ pos, dim }: { pos: Position; dim?: boolean }) {
  return <span className={`pos pos-${pos} ${dim ? 'dim' : ''}`} title={POSITION_NAMES[pos] ?? pos}>{pos}</span>;
}

export function FormDots({ form }: { form: string[] }) {
  return <span className="form">{form.map((f, i) => <i key={i} className={`f-${f}`}>{f}</i>)}</span>;
}

export function Bar({ value, max = 100, kind }: { value: number; max?: number; kind?: 'fitness' | 'morale' }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  const cls = pct >= 80 ? 'good' : pct >= 60 ? 'ok' : pct >= 40 ? 'warn' : 'bad';
  return <span className={`mini-bar ${kind ?? ''}`}><i className={cls} style={{ width: `${pct}%` }} /></span>;
}

export function ScoreBox({ f }: { f: Fixture }) {
  const r = f.result;
  if (!r) return <span className="score pending">v</span>;
  return (
    <span className="score">
      {r.hg}–{r.ag}
      {r.pens && <small> ({r.pens.h}–{r.pens.a}p)</small>}
      {r.et && !r.pens && <small> aet</small>}
    </span>
  );
}

export function FixtureRow({ state, f, onClick }: { state: GameState; f: Fixture; onClick?: () => void }) {
  const userInvolved = f.home === state.userClubId || f.away === state.userClubId;
  return (
    <div className={`fixture-row ${userInvolved ? 'is-user' : ''} ${onClick ? 'clickable' : ''}`} onClick={onClick}>
      <span className="fx-home"><ClubLink state={state} id={f.home} size={16} /></span>
      <ScoreBox f={f} />
      <span className="fx-away"><ClubLink state={state} id={f.away} size={16} /></span>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export const age = (state: GameState, p: Player) => state.season - p.born;
