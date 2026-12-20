import { ask } from './ask';
import { useEffect, useMemo, useState } from 'react';
import { TIER_NAMES, TIER_COUNT } from '../game/config';
import { formatMoney } from '../game/economy';
import { clubPlayers } from '../game/squad';
import type { GameState } from '../game/types';
import { createWorld, newGame } from '../game/world';
import { SLOT_COUNT, deleteSlot, listSlots, loadGame, type SlotMeta } from '../storage/saves';
import { Crest } from './Crest';
import { store } from './store';
import { HallOfFame } from './screens/CareerOver';

export function StartScreen() {
  const [slots, setSlots] = useState<(SlotMeta | null)[]>([]);
  const [mode, setMode] = useState<'menu' | 'new' | 'hof'>('menu');
  const [busy, setBusy] = useState(false);

  const refresh = () => listSlots().then(setSlots).catch(() => setSlots(Array(SLOT_COUNT).fill(null)));
  useEffect(() => { refresh(); }, []);

  const load = async (slot: number) => {
    setBusy(true);
    const s = await loadGame(slot);
    setBusy(false);
    if (s) store.set(s, slot);
  };

  if (mode === 'hof') return <HallOfFame onBack={() => setMode('menu')} />;
  if (mode === 'new') return <NewGame slots={slots} onCancel={() => setMode('menu')} />;

  return (
    <div className="start">
      <div className="start-hero">
        <img src="./icon.svg" alt="" width={72} height={72} />
        <h1>Up the Leagues</h1>
        <p>From the National Division to the Top Flight.</p>
      </div>
      <button className="btn primary big" onClick={() => setMode('new')}>New career</button>
      <button className="btn big hof-btn" onClick={() => setMode('hof')}>🏆 Hall of Fame</button>
      <h3 className="section-title">Saved games</h3>
      <div className="slots">
        {slots.map((m, i) => (
          <div key={i} className={`slot ${m ? '' : 'empty-slot'}`}>
            <div className="slot-num">{i + 1}</div>
            {m ? (
              <>
                <div className="slot-info" onClick={() => !busy && load(m.slot)}>
                  <strong>{m.clubName}</strong>
                  <span>{m.managerName} · {m.tierName}</span>
                  <span className="muted">{m.dateLabel} · saved {new Date(m.savedAt).toLocaleString()}</span>
                </div>
                <button className="btn small" disabled={busy} onClick={() => load(m.slot)}>Load</button>
                <button className="btn small ghost" onClick={async () => { if (ask(`Delete save ${m.slot} (${m.clubName})?`)) { await deleteSlot(m.slot); refresh(); } }}>✕</button>
              </>
            ) : <div className="slot-info muted">Empty slot</div>}
          </div>
        ))}
      </div>
      {busy && <p className="muted center">Loading…</p>}
    </div>
  );
}

function NewGame({ slots, onCancel }: { slots: (SlotMeta | null)[]; onCancel: () => void }) {
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 2 ** 31));
  const world = useMemo<GameState>(() => createWorld({ seed }), [seed]);
  const [name, setName] = useState('');
  const [tier, setTier] = useState(TIER_COUNT - 1);
  const [clubId, setClubId] = useState<number | null>(null);
  const firstEmpty = slots.findIndex((s) => !s);
  const [slot, setSlot] = useState(firstEmpty >= 0 ? firstEmpty + 1 : 1);

  const clubs = world.leagues[tier].clubIds.map((id) => world.clubs[id]).sort((a, b) => b.reputation - a.reputation);

  const start = async () => {
    if (clubId === null) return;
    if (slots[slot - 1] && !ask(`Overwrite save slot ${slot}?`)) return;
    const s = newGame({ seed, clubId, managerName: name.trim() || 'The Gaffer', world });
    store.set(s, slot);
    await store.save(slot);
  };

  return (
    <div className="start new-game">
      <header className="ng-head">
        <button className="btn ghost small" onClick={onCancel}>‹ Back</button>
        <h2>New career</h2>
      </header>
      <label className="field">
        <span>Your name</span>
        <input value={name} maxLength={30} placeholder="The Gaffer" onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="field">
        <span>Save slot</span>
        <div className="seg">
          {Array.from({ length: SLOT_COUNT }, (_, i) => (
            <button key={i} className={slot === i + 1 ? 'on' : ''} onClick={() => setSlot(i + 1)}>{i + 1}{slots[i] ? '*' : ''}</button>
          ))}
        </div>
      </div>
      <div className="field">
        <span>World <button className="btn tiny ghost" onClick={() => { setSeed(Math.floor(Math.random() * 2 ** 31)); setClubId(null); }}>↻ New world</button></span>
        <div className="seg scroll">
          {world.leagues.map((l) => (
            <button key={l.tier} className={tier === l.tier ? 'on' : ''} onClick={() => setTier(l.tier)}>{TIER_NAMES[l.tier]}</button>
          ))}
        </div>
      </div>
      <p className="muted small-text">The real challenge is to start in the National Division and climb all the way up.</p>
      <div className="club-pick">
        {clubs.map((c) => {
          const squad = clubPlayers(world, c.id);
          const avg = Math.round(squad.map((p) => p.ovr).sort((a, b) => b - a).slice(0, 11).reduce((a, b) => a + b, 0) / 11);
          return (
            <button key={c.id} className={`club-card ${clubId === c.id ? 'on' : ''}`} onClick={() => setClubId(c.id)}>
              <Crest club={c} size={34} />
              <div>
                <strong>{c.name}</strong>
                <span>{c.stadium.name} ({c.stadium.capacity.toLocaleString()})</span>
                <span className="muted">Rep {c.reputation} · Best XI {avg} · {formatMoney(c.balance)}</span>
              </div>
            </button>
          );
        })}
      </div>
      <div className="sticky-cta">
        <button className="btn primary big" disabled={clubId === null} onClick={start}>
          {clubId === null ? 'Pick a club' : `Take charge of ${world.clubs[clubId].name}`}
        </button>
      </div>
      <p className="muted center tiny-text">{TIER_NAMES[TIER_COUNT - 1]} is tier 5 of 5.</p>
    </div>
  );
}
