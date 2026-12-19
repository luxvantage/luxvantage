import { useMemo, useState } from 'react';
import { TIER_NAMES } from '../../game/config';
import { POSITIONS, type Position } from '../../game/types';
import { useGame } from '../store';
import { PlayerRow } from './Squad';
import { ClubLink } from '../components';

export function PlayersScreen() {
  const state = useGame();
  const [q, setQ] = useState('');
  const [pos, setPos] = useState<Position | 'all'>('all');
  const [tier, setTier] = useState<number | 'all'>('all');
  const [maxAge, setMaxAge] = useState(40);
  const results = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = [];
    for (const id in state.players) {
      const p = state.players[id];
      if (pos !== 'all' && p.position !== pos && !p.secondary.includes(pos)) continue;
      if (tier !== 'all' && (p.clubId === null || state.clubs[p.clubId].tier !== tier)) continue;
      if (state.season - p.born > maxAge) continue;
      if (needle && !`${p.first} ${p.last}`.toLowerCase().includes(needle)) continue;
      out.push(p);
    }
    return out.sort((a, b) => b.ovr - a.ovr).slice(0, 80);
  }, [state, q, pos, tier, maxAge]);
  return (
    <div className="screen">
      <input className="search" placeholder="Search players by name" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="seg scroll">
        <button className={pos === 'all' ? 'on' : ''} onClick={() => setPos('all')}>All</button>
        {POSITIONS.map((p) => <button key={p} className={pos === p ? 'on' : ''} onClick={() => setPos(p)}>{p}</button>)}
      </div>
      <div className="seg scroll">
        <button className={tier === 'all' ? 'on' : ''} onClick={() => setTier('all')}>All tiers</button>
        {TIER_NAMES.map((n, i) => <button key={i} className={tier === i ? 'on' : ''} onClick={() => setTier(i)}>{n}</button>)}
      </div>
      <label className="field inline"><span>Max age {maxAge}</span><input type="range" min={16} max={40} value={maxAge} onChange={(e) => setMaxAge(Number(e.target.value))} /></label>
      <div className="list">
        {results.map((p) => (
          <PlayerRow key={p.id} state={state} p={p} extra={<div className="pr-club">{p.clubId !== null ? <ClubLink state={state} id={p.clubId} size={14} short /> : <span className="muted">Free</span>}</div>} />
        ))}
      </div>
      <p className="muted center tiny-text">Showing the top {results.length} matches by rating.</p>
    </div>
  );
}
