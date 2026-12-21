import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { FORMATIONS, FORMATION_IDS } from '../../game/formations';
import { ratingAt } from '../../game/ratings';
import { clubPlayers } from '../../game/squad';
import {
  BENCH_SIZE, ISSUE_LABEL, LINES, MENTALITIES, PASSING, PRESSING, TEMPOS, assistantPick, blockingIssues, changeFormation,
  dropFromSelection, ensureUserTactics, slotIssues, swapSelection, type SelKey, type SlotIssue,
} from '../../game/tactics';
import type { Player, SetPieces, TeamInstructions } from '../../game/types';
import { Bar, Card, Ovr, Pos } from '../components';
import { useNav } from '../nav';
import { store, useGame } from '../store';
import '../match/match.css';

const keyStr = (k: SelKey) => (k.kind === 'reserve' ? `r:${k.id}` : `${k.kind[0]}:${k.i}`);
const parseKey = (s: string): SelKey | null => {
  const [a, b] = s.split(':');
  const n = Number(b);
  if (a === 's') return { kind: 'slot', i: n };
  if (a === 'b') return { kind: 'bench', i: n };
  if (a === 'r') return { kind: 'reserve', id: n };
  return null;
};

const SEVERE: SlotIssue[] = ['empty', 'injured', 'suspended', 'gk'];
const issueClass = (iss: SlotIssue[]) => (iss.some((x) => SEVERE.includes(x)) ? 'bad' : iss.includes('unfamiliar') || iss.includes('tired') ? 'warn' : iss.includes('partly') ? 'meh' : '');

export const INSTRUCTION_ROWS: { key: keyof TeamInstructions; label: string; values: string[]; help: string }[] = [
  { key: 'mentality', label: 'Mentality', values: MENTALITIES, help: 'How many players commit forward. Attacking sides score more but leave gaps for counter-attacks.' },
  { key: 'pressing', label: 'Pressing', values: PRESSING, help: 'High pressing wins the ball back faster but tires players and gives away more fouls.' },
  { key: 'tempo', label: 'Tempo', values: TEMPOS, help: 'Fast tempo moves the ball forward quickly but loses it more often.' },
  { key: 'passing', label: 'Passing', values: PASSING, help: 'Short passing keeps the ball (needs good passers); direct skips midfield.' },
  { key: 'line', label: 'Defensive line', values: LINES, help: 'A high line squeezes the pitch and catches strikers offside, but balls in behind hurt.' },
];

export function TacticsScreen() {
  const state = useGame();
  const nav = useNav();
  const t = ensureUserTactics(state);
  const club = state.clubs[state.userClubId];
  const [sel, setSel] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ key: string; x: number; y: number; label: string } | null>(null);
  const dragStart = useRef<{ key: string; x: number; y: number; moved: boolean; label: string } | null>(null);
  const [help, setHelp] = useState<string | null>(null);

  const slots = FORMATIONS[t.formation];
  const inSquad = new Set([...t.starters, ...t.bench]);
  const reserves = clubPlayers(state, state.userClubId).filter((p) => !inSquad.has(p.id)).sort((a, b) => b.ovr - a.ovr);
  const blocking = blockingIssues(state, t);

  const commit = () => { store.bump(); void store.save(); };
  const doSwap = (a: string, b: string) => {
    const ka = parseKey(a), kb = parseKey(b);
    if (ka && kb && swapSelection(t, ka, kb)) commit();
  };

  const tap = (key: string) => {
    if (sel === null) { setSel(key); return; }
    if (sel === key) { setSel(null); return; }
    doSwap(sel, key);
    setSel(null);
  };

  // drag & drop with pointer events (works for touch and mouse)
  const onDown = (key: string, label: string) => (e: RPointerEvent) => {
    dragStart.current = { key, x: e.clientX, y: e.clientY, moved: false, label };
  };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = dragStart.current;
      if (!d) return;
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) d.moved = true;
      if (d.moved) { setDrag({ key: d.key, x: e.clientX, y: e.clientY, label: d.label }); e.preventDefault(); }
    };
    const up = (e: PointerEvent) => {
      const d = dragStart.current;
      dragStart.current = null;
      if (!d) return;
      if (!d.moved) { tapRef.current(d.key); return; }
      setDrag(null);
      const el = document.elementsFromPoint(e.clientX, e.clientY).find((x) => (x as HTMLElement).dataset?.sel) as HTMLElement | undefined;
      if (el?.dataset.sel && el.dataset.sel !== d.key) doSwapRef.current(d.key, el.dataset.sel);
      setSel(null);
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
  }, []);
  const tapRef = useRef(tap); tapRef.current = tap;
  const doSwapRef = useRef(doSwap); doSwapRef.current = doSwap;

  const selected = sel ? parseKey(sel) : null;
  const selectedPlayer = selected ? (selected.kind === 'reserve' ? state.players[selected.id] : selected.kind === 'slot' ? state.players[t.starters[selected.i]] : state.players[t.bench[selected.i]]) : undefined;

  const setInstr = (k: keyof TeamInstructions, v: string) => { (t.instructions as unknown as Record<string, string>)[k] = v; commit(); };
  const setSP = (k: keyof SetPieces, v: number | null) => { t.setPieces[k] = v; commit(); };
  const xi = t.starters.map((id) => state.players[id]).filter(Boolean) as Player[];

  return (
    <div className="screen tactics">
      <Card title="Formation" right={<button className="btn small" onClick={() => { state.userTactics = assistantPick(state, t.formation, t); commit(); }}>Assistant pick</button>}>
        <div className="seg scroll">
          {FORMATION_IDS.map((f) => <button key={f} className={t.formation === f ? 'on' : ''} onClick={() => { changeFormation(state, t, f); commit(); }}>{f}</button>)}
        </div>
      </Card>

      {blocking.length > 0 && (
        <div className="banner bad">
          {blocking.map((b, i) => <div key={i}>{slots[b.slot].label}: {ISSUE_LABEL[b.issue]}</div>)}
          <div className="tiny-text muted">Your assistant will fill these gaps at kick-off if you don't.</div>
        </div>
      )}

      <div className="tac-pitch" style={{ ['--kit' as string]: club.colors.primary, ['--kit2' as string]: kitInk(club.colors.primary, club.colors.secondary) }}>
        <div className="tp-lines"><i className="tp-half" /><i className="tp-circle" /><i className="tp-box top" /><i className="tp-box bottom" /></div>
        {slots.map((s, i) => {
          const id = t.starters[i];
          const p = id >= 0 ? state.players[id] : undefined;
          const iss = slotIssues(p, s.pos);
          const k = keyStr({ kind: 'slot', i });
          const rating = p ? Math.round(ratingAt(p, s.pos)) : 0;
          return (
            <div key={i} data-sel={k} className={`tp-slot ${sel === k ? 'sel' : ''} ${drag?.key === k ? 'dragging' : ''} ${issueClass(iss)}`}
              style={{ left: `${s.x}%`, bottom: `${4 + s.y * 0.88}%` }} onPointerDown={onDown(k, p?.last ?? s.label)}>
              <div className="tp-shirt">{p ? p.squadNumber : '+'}{iss.length > 0 && <b className="tp-warn">!</b>}</div>
              <div className="tp-name">{p ? p.last : s.label}</div>
              <div className="tp-meta"><span>{s.label}</span>{p && <span className="tp-rt">{rating}</span>}</div>
              {p && <div className="tp-fit"><i style={{ width: `${p.fitness}%` }} className={p.fitness < 75 ? 'low' : ''} /></div>}
            </div>
          );
        })}
      </div>

      {selectedPlayer && selected && (
        <div className="tac-hint">
          <span><strong>{selectedPlayer.first[0]}. {selectedPlayer.last}</strong> selected: tap another player or slot to swap.</span>
          <span className="row-gap">
            <button className="btn tiny" onClick={() => { nav.push({ type: 'player', id: selectedPlayer.id }); setSel(null); }}>Profile</button>
            {selected.kind !== 'reserve' && <button className="btn tiny" onClick={() => { dropFromSelection(t, selected); setSel(null); commit(); }}>Drop</button>}
          </span>
        </div>
      )}
      {!selectedPlayer && <p className="muted tiny-text center">Tap a player then another to swap them, or drag one onto another.</p>}

      <Card title={`Substitutes (${t.bench.length}/${BENCH_SIZE})`}>
        <div className="sel-list">
          {Array.from({ length: BENCH_SIZE }, (_, i) => {
            const id = t.bench[i];
            const p = id !== undefined ? state.players[id] : undefined;
            const k = keyStr({ kind: 'bench', i: p ? i : t.bench.length });
            if (!p && i > t.bench.length) return null;
            return p ? <SelRow key={k} k={k} p={p} sel={sel === k} onDown={onDown(k, p.last)} />
              : <div key={k} data-sel={k} className={`sel-row empty ${sel === k ? 'sel' : ''}`} onPointerDown={onDown(k, 'Bench')}><span className="muted">+ Empty bench place</span></div>;
          })}
        </div>
      </Card>

      <Card title="Not in the squad">
        <div className="sel-list">
          {reserves.map((p) => { const k = keyStr({ kind: 'reserve', id: p.id }); return <SelRow key={k} k={k} p={p} sel={sel === k} onDown={onDown(k, p.last)} />; })}
          {reserves.length === 0 && <p className="muted small-text">Everyone is in the matchday squad.</p>}
        </div>
      </Card>

      <Card title="Team instructions">
        {INSTRUCTION_ROWS.map((row) => (
          <div key={row.key} className="instr-row">
            <div className="row-between"><span className="small-text strong">{row.label}</span><button className="link tiny-text" onClick={() => setHelp(help === row.key ? null : row.key)}>?</button></div>
            {help === row.key && <p className="muted tiny-text">{row.help}</p>}
            <div className="seg">{row.values.map((v) => <button key={v} className={`cap ${t.instructions[row.key] === v ? 'on' : ''}`} onClick={() => setInstr(row.key, v)}>{v}</button>)}</div>
          </div>
        ))}
      </Card>

      <Card title="Set pieces & captain">
        {([['captain', 'Captain'], ['penalties', 'Penalties'], ['freeKicks', 'Free kicks'], ['corners', 'Corners']] as [keyof SetPieces, string][]).map(([k, label]) => (
          <label key={k} className="sp-row">
            <span>{label}</span>
            <select value={t.setPieces[k] ?? ''} onChange={(e) => setSP(k, e.target.value === '' ? null : Number(e.target.value))}>
              <option value="">Auto</option>
              {xi.map((p) => <option key={p.id} value={p.id}>{p.squadNumber}. {p.first[0]}. {p.last}</option>)}
            </select>
          </label>
        ))}
      </Card>

      {drag && <div className="drag-ghost" style={{ left: drag.x, top: drag.y }}>{drag.label}</div>}
    </div>
  );
}

function SelRow({ k, p, sel, onDown }: { k: string; p: Player; sel: boolean; onDown: (e: RPointerEvent) => void }) {
  const iss = slotIssues(p, p.position).filter((x) => x === 'injured' || x === 'suspended' || x === 'tired');
  return (
    <div data-sel={k} className={`sel-row ${sel ? 'sel' : ''}`} onPointerDown={onDown}>
      <span className="shirt">{p.squadNumber}</span>
      <Pos pos={p.position} />
      <span className="sr-name">{p.first[0]}. {p.last}{p.injury && <span className="tag inj">INJ</span>}{p.suspension > 0 && <span className="tag sus">SUS</span>}</span>
      <Bar value={p.fitness} kind="fitness" />
      <Ovr value={p.ovr} small />
      {iss.length > 0 && <span className="sr-warn" title={iss.map((x) => ISSUE_LABEL[x]).join(', ')}>!</span>}
    </div>
  );
}

/** Shirt-number colour: the club's second colour when it reads well on the shirt, otherwise black or white. */
function kitInk(shirt: string, second: string): string {
  const lum = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const ls = lum(shirt);
  if (ratio(ls, lum(second)) >= 4.5) return second;
  return ratio(ls, 0) >= ratio(ls, 1) ? '#000' : '#fff';
}
