import { useState } from 'react';
import { formatMoney } from '../../game/economy';
import { clubPlayers } from '../../game/squad';
import { POSITIONS, type GameState, type Player } from '../../game/types';
import { Bar, Ovr, Pos, age } from '../components';
import { useNav } from '../nav';
import { useGame } from '../store';

type SortKey = 'pos' | 'ovr' | 'age' | 'fitness' | 'morale' | 'value';

export function sortPlayers(state: GameState, list: Player[], key: SortKey): Player[] {
  const by: Record<SortKey, (a: Player, b: Player) => number> = {
    pos: (a, b) => POSITIONS.indexOf(a.position) - POSITIONS.indexOf(b.position) || b.ovr - a.ovr,
    ovr: (a, b) => b.ovr - a.ovr,
    age: (a, b) => age(state, a) - age(state, b),
    fitness: (a, b) => b.fitness - a.fitness,
    morale: (a, b) => b.morale - a.morale,
    value: (a, b) => b.value - a.value,
  };
  return [...list].sort(by[key]);
}

export function PlayerRow({ state, p, extra }: { state: GameState; p: Player; extra?: React.ReactNode }) {
  const nav = useNav();
  return (
    <div className="player-row" onClick={() => nav.push({ type: 'player', id: p.id })}>
      <span className="shirt">{p.squadNumber || ''}</span>
      <Pos pos={p.position} />
      <div className="pr-name">
        <strong>{p.first} {p.last}</strong>
        <span className="muted">
          {age(state, p)}y · {formatMoney(p.value)}
          {p.injury && <b className="tag inj"> ✚ {p.injury.days}d</b>}
          {p.suspension > 0 && <b className="tag sus"> ▮ {p.suspension}</b>}
        </span>
      </div>
      {extra ?? (
        <div className="pr-bars">
          <Bar value={p.fitness} kind="fitness" />
          <Bar value={p.morale} kind="morale" />
        </div>
      )}
      <Ovr value={p.ovr} />
    </div>
  );
}

export function SquadScreen() {
  const state = useGame();
  const [sort, setSort] = useState<SortKey>('pos');
  const [view, setView] = useState<'first' | 'youth'>('first');
  const nav = useNav();
  const all = clubPlayers(state, state.userClubId, true);
  const list = sortPlayers(state, all.filter((p) => (view === 'youth' ? p.youth : !p.youth)), sort);
  const wages = all.reduce((s, p) => s + (p.contract?.wage ?? 0), 0);
  return (
    <div className="screen">
      <div className="seg">
        <button className={view === 'first' ? 'on' : ''} onClick={() => setView('first')}>First team ({all.filter((p) => !p.youth).length})</button>
        <button className={view === 'youth' ? 'on' : ''} onClick={() => setView('youth')}>Youth ({all.filter((p) => p.youth).length})</button>
      </div>
      {view === 'youth' && <button className="btn small pad-x" onClick={() => nav.push({ type: 'youth' })}>🌱 Youth team, league and academy ›</button>}
      <div className="sort-row">
        <span className="muted">Sort:</span>
        {(['pos', 'ovr', 'age', 'fitness', 'morale', 'value'] as SortKey[]).map((k) => (
          <button key={k} className={`chip ${sort === k ? 'on' : ''}`} onClick={() => setSort(k)}>{k === 'ovr' ? 'rating' : k}</button>
        ))}
      </div>
      <div className="legend-line muted tiny-text">Bars: fitness · morale. Weekly wage bill {formatMoney(wages)}.</div>
      <div className="list">
        {list.map((p) => <PlayerRow key={p.id} state={state} p={p} />)}
        {list.length === 0 && <p className="empty">No players here yet.</p>}
      </div>
    </div>
  );
}
