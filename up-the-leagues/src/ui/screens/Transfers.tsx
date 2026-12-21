import { useMemo, useState } from 'react';
import { TIER_NAMES } from '../../game/config';
import { formatMoney } from '../../game/economy';
import { formatShortDate } from '../../game/fixtures';
import {
  shiftBudget, BUDGET_WEEKS,
  MAX_ACTIVE_SCOUTS, acceptCounter, askingPrice, cancelScout, ensureTransfers, knowledgeOf, ovrRange, respondToOffer, scoutSearch,
  squadOf, wageBill, windowStatus,
} from '../../game/transfers';
import { POSITIONS, type Bid, type Player, type Position } from '../../game/types';
import { Card, ClubLink, Empty, Ovr, Pos, age } from '../components';
import { useNav } from '../nav';
import { store, useGame } from '../store';
import './transfers.css';

type Tab = 'search' | 'shortlist' | 'offers' | 'scouts' | 'news';

export function TransfersScreen() {
  const state = useGame();
  const [tab, setTab] = useState<Tab>('search');
  const t = ensureTransfers(state);
  const club = state.clubs[state.userClubId];
  const w = windowStatus(state);
  const bill = wageBill(state, club.id);
  const incoming = t.bids.filter((b) => b.sellerId === club.id && b.status === 'pending').length;
  return (
    <div className="screen transfers">
      <Card className="tr-head">
        <div className="tr-window">
          <span className={`dot ${w.open ? 'open' : ''}`} />
          <strong>{w.open ? `${w.name} open` : 'Window closed'}</strong>
          <span className="muted small-text">{w.open ? (w.deadlineDay ? 'Deadline day!' : `${w.daysLeft} days left`) : `${w.name} opens in ${w.opensIn} days`}</span>
        </div>
        <div className="tr-budgets">
          <div><span className="muted tiny-text">Transfer budget</span><b>{formatMoney(club.transferBudget ?? 0)}</b></div>
          <div><span className="muted tiny-text">Wages / week</span><b className={bill > (club.wageBudget ?? 0) ? 'neg' : ''}>{formatMoney(bill)} <small className="muted">of {formatMoney(club.wageBudget ?? 0)}</small></b></div>
          <div><span className="muted tiny-text">Squad</span><b>{squadOf(state, club.id).length}/30</b></div>
        </div>
        <BudgetSplit />
        {!w.open && <p className="muted tiny-text">Free agents can be signed at any time. Bids for players at other clubs need an open window.</p>}
      </Card>
      <div className="seg scroll">
        {([['search', 'Search'], ['shortlist', `Shortlist (${t.shortlist.length})`], ['offers', `Offers${incoming ? ` (${incoming})` : ''}`], ['scouts', 'Scouting'], ['news', 'News']] as [Tab, string][]).map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'search' && <SearchTab />}
      {tab === 'shortlist' && <PlayerList players={t.shortlist.map((id) => state.players[id]).filter(Boolean)} empty="Add players to your shortlist from their profile, or run a scouting search." />}
      {tab === 'offers' && <OffersTab />}
      {tab === 'scouts' && <ScoutsTab />}
      {tab === 'news' && <NewsTab />}
    </div>
  );
}

/** Move money between the transfer and wage budgets in sensible steps. */
function BudgetSplit() {
  const state = useGame();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const club = state.clubs[state.userClubId];
  const step = Math.max(50, Math.round((club.wageBudget ?? 0) * 0.05 / 50) * 50);
  if (!open) return <button className="link tiny-text" onClick={() => setOpen(true)}>Adjust budget split…</button>;
  const go = (w: number) => { setMsg(shiftBudget(state, w)); store.bump(); };
  return (
    <div className="tr-split">
      <span className="muted tiny-text">{formatMoney(step)} a week of wages costs {formatMoney(step * BUDGET_WEEKS)} of transfer budget.</span>
      <div className="row-gap wrap">
        <button className="btn small" onClick={() => go(-step)}>− wages, + transfers</button>
        <button className="btn small" onClick={() => go(step)}>+ wages, − transfers</button>
        <button className="btn tiny ghost" onClick={() => setOpen(false)}>Done</button>
      </div>
      {msg && <span className="neg tiny-text">{msg}</span>}
    </div>
  );
}

function SearchTab() {
  const state = useGame();
  const [q, setQ] = useState('');
  const [pos, setPos] = useState<Position | 'all'>('all');
  const [scope, setScope] = useState<'all' | 'free' | 'listed' | 'loan'>('all');
  const [tier, setTier] = useState<number | 'all'>(() => state.clubs[state.userClubId].tier);
  const [maxAge, setMaxAge] = useState(40);
  const [maxValue, setMaxValue] = useState<number | null>(null);
  const club = state.clubs[state.userClubId];
  const budgetSteps = [10_000, 50_000, 100_000, 250_000, 500_000, 1_000_000, 5_000_000, 20_000_000];
  const results = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out: Player[] = [];
    for (const id in state.players) {
      const p = state.players[id];
      if (p.clubId === state.userClubId || p.youth) continue;
      if (scope === 'free' && p.clubId !== null) continue;
      if (scope === 'listed' && p.listed !== 'transfer') continue;
      if (scope === 'loan' && p.listed !== 'loan') continue;
      if (pos !== 'all' && p.position !== pos && !p.secondary.includes(pos)) continue;
      if (tier !== 'all' && p.clubId !== null && state.clubs[p.clubId].tier !== tier) continue;
      if (state.season - p.born > maxAge) continue;
      if (maxValue !== null && p.value > maxValue) continue;
      if (needle && !`${p.first} ${p.last}`.toLowerCase().includes(needle)) continue;
      out.push(p);
    }
    // sort by what we *think* they're worth on the pitch
    const est = (p: Player) => { const r = ovrRange(state, p); return r ? (r[0] + r[1]) / 2 : p.ovr; };
    return out.sort((a, b) => est(b) - est(a)).slice(0, 60);
  }, [state, q, pos, tier, maxAge, maxValue, scope]);
  return (
    <>
      <input className="search" placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="seg scroll">
        {([['all', 'Everyone'], ['free', 'Free agents'], ['listed', 'Transfer listed'], ['loan', 'Available for loan']] as const).map(([k, l]) => <button key={k} className={scope === k ? 'on' : ''} onClick={() => setScope(k)}>{l}</button>)}
      </div>
      <div className="seg scroll">
        <button className={pos === 'all' ? 'on' : ''} onClick={() => setPos('all')}>All</button>
        {POSITIONS.map((p) => <button key={p} className={pos === p ? 'on' : ''} onClick={() => setPos(p)}>{p}</button>)}
      </div>
      <details className="more-filters">
        <summary>More filters<span className="muted"> · {[tier === 'all' ? 'all divisions' : TIER_NAMES[tier], maxValue === null ? 'any value' : `up to ${formatMoney(maxValue)}`, `age ${maxAge} or under`].join(', ')}</span></summary>
      <div className="seg scroll">
        <button className={tier === 'all' ? 'on' : ''} onClick={() => setTier('all')}>All divisions</button>
        {TIER_NAMES.map((n, i) => <button key={i} className={tier === i ? 'on' : ''} onClick={() => setTier(i)}>{n}{i === club.tier ? ' ●' : ''}</button>)}
      </div>
      <div className="sort-row">
        <span className="muted tiny-text">Max value</span>
        <button className={`chip ${maxValue === null ? 'on' : ''}`} onClick={() => setMaxValue(null)}>Any</button>
        {budgetSteps.map((v) => <button key={v} className={`chip ${maxValue === v ? 'on' : ''}`} onClick={() => setMaxValue(v)}>{formatMoney(v)}</button>)}
      </div>
      <label className="field inline"><span>Max age {maxAge}</span><input type="range" min={16} max={40} value={maxAge} onChange={(e) => setMaxAge(Number(e.target.value))} /></label>
      </details>
      <PlayerList players={results} empty="Nobody matches those filters." />
      <p className="muted center tiny-text">Ratings you haven't scouted are shown as a range. Scout a player for a clearer picture.</p>
    </>
  );
}

export function OvrGuess({ p }: { p: Player }) {
  const state = useGame();
  const r = ovrRange(state, p);
  if (!r) return <Ovr value={p.ovr} />;
  return <span className="ovr-range"><Ovr value={(r[0] + r[1]) / 2} small /><small>{r[0]}–{r[1]}</small></span>;
}

function PlayerList({ players, empty }: { players: Player[]; empty: string }) {
  const state = useGame();
  const nav = useNav();
  if (!players.length) return <Empty>{empty}</Empty>;
  return (
    <div className="list">
      {players.map((p) => (
        <div key={p.id} className="player-row tr-row" onClick={() => nav.push({ type: 'player', id: p.id })}>
          <Pos pos={p.position} />
          <div className="pr-name">
            <strong>{p.first} {p.last}{p.listed === 'transfer' && <span className="tag">For sale</span>}{p.listed === 'loan' && <span className="tag">Loan</span>}{p.loan && <span className="tag">On loan</span>}</strong>
            <span className="muted">{age(state, p)}y · {knowledgeOf(state, p) >= 60 ? formatMoney(p.value) : `~${formatMoney(p.value)}`}{p.clubId === null && ' · free agent'}</span>
          </div>
          <div className="pr-club">{p.clubId !== null ? <ClubLink state={state} id={p.clubId} size={14} short /> : <span className="muted">Free</span>}</div>
          <OvrGuess p={p} />
        </div>
      ))}
    </div>
  );
}

function OffersTab() {
  const state = useGame();
  const nav = useNav();
  const t = ensureTransfers(state);
  const [msg, setMsg] = useState<string | null>(null);
  const [counter, setCounter] = useState<Record<number, number>>({});
  const club = state.clubs[state.userClubId];
  const incoming = t.bids.filter((b) => b.sellerId === club.id && b.status === 'pending');
  const outgoing = t.bids.filter((b) => b.buyerId === club.id).slice(-25).reverse();
  const act = (fn: () => string) => { setMsg(fn()); store.bump(); void store.save(); };
  const name = (b: Bid) => { const p = state.players[b.playerId]; return p ? `${p.first} ${p.last}` : 'Retired player'; };
  return (
    <>
      {msg && <div className="banner warn small-text" onClick={() => setMsg(null)}>{msg}</div>}
      <Card title="Offers for our players">
        {incoming.length === 0 && <p className="muted small-text">No offers right now. List players for transfer or loan from their profile to attract bids.</p>}
        {incoming.map((b) => {
          const p = state.players[b.playerId];
          const c = counter[b.id] ?? Math.round(b.fee * 1.25);
          return (
            <div key={b.id} className="offer">
              <div className="row-between">
                <button className="link" onClick={() => nav.push({ type: 'player', id: b.playerId })}>{name(b)}</button>
                <ClubLink state={state} id={b.buyerId} size={16} short />
              </div>
              <div className="small-text">{b.kind === 'loan' ? `Loan to end of season · they pay ${Math.round(b.wageShare * 100)}% of wages` : <>Bid <b>{formatMoney(b.fee)}</b> · value {formatMoney(p?.value ?? 0)}</>}</div>
              <div className="row-gap wrap">
                <button className="btn small primary" onClick={() => act(() => respondToOffer(state, b.id, 'accept'))}>Accept</button>
                <button className="btn small" onClick={() => act(() => respondToOffer(state, b.id, 'reject'))}>Reject</button>
                {b.kind === 'transfer' && (
                  <span className="counter">
                    <button className="btn tiny" onClick={() => setCounter({ ...counter, [b.id]: Math.max(b.fee, Math.round(c * 0.9)) })}>−</button>
                    <span className="small-text strong">{formatMoney(c)}</span>
                    <button className="btn tiny" onClick={() => setCounter({ ...counter, [b.id]: Math.round(c * 1.1) })}>+</button>
                    <button className="btn small" onClick={() => act(() => respondToOffer(state, b.id, 'counter', c))}>Counter</button>
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </Card>
      <Card title="Our bids">
        {outgoing.length === 0 && <p className="muted small-text">We haven't made any offers yet.</p>}
        {outgoing.map((b) => (
          <div key={b.id} className="offer">
            <div className="row-between">
              <button className="link" onClick={() => nav.push({ type: 'player', id: b.playerId })}>{name(b)}</button>
              <span className={`status s-${b.status}`}>{STATUS[b.status]}</span>
            </div>
            <div className="small-text muted">{b.kind === 'loan' ? `Loan, paying ${Math.round(b.wageShare * 100)}% of wages` : formatMoney(b.fee)} · {state.clubs[b.sellerId].name}{b.status === 'countered' && b.counter ? ` · they want ${formatMoney(b.counter)}` : ''}</div>
            {b.status === 'accepted' && <button className="btn small primary" onClick={() => nav.push({ type: 'deal', playerId: b.playerId })}>Agree personal terms</button>}
            {b.status === 'countered' && b.counter !== undefined && (
              <button className="btn small" onClick={() => { const r = acceptCounter(state, b.id); setMsg(r.text); store.bump(); if (r.result === 'accepted') nav.push({ type: 'deal', playerId: b.playerId }); }}>Pay {formatMoney(b.counter)}</button>
            )}
          </div>
        ))}
      </Card>
    </>
  );
}

const STATUS: Record<Bid['status'], string> = {
  pending: 'Waiting', accepted: 'Fee agreed', rejected: 'Rejected', countered: 'Counter-offer', completed: 'Done', withdrawn: 'Off', expired: 'Expired', collapsed: 'Collapsed',
};

function ScoutsTab() {
  const state = useGame();
  const t = ensureTransfers(state);
  const [pos, setPos] = useState<Position | undefined>(undefined);
  const [maxAge, setMaxAge] = useState(30);
  const [maxValue, setMaxValue] = useState<number | undefined>(undefined);
  const [tier, setTier] = useState<number | undefined>(undefined);
  const [msg, setMsg] = useState<string | null>(null);
  const club = state.clubs[state.userClubId];
  const steps = [25_000, 100_000, 500_000, 2_000_000, 10_000_000];
  return (
    <>
      <Card title={`Assignments (${t.scouts.length}/${MAX_ACTIVE_SCOUTS})`}>
        {t.scouts.length === 0 && <p className="muted small-text">Your scouts are free. Scout a player from his profile, or send them on a search below.</p>}
        {t.scouts.map((s) => {
          const p = s.playerId !== undefined ? state.players[s.playerId] : undefined;
          const label = s.kind === 'player' ? `Watching ${p ? `${p.first} ${p.last}` : 'a player'}` : `Search: ${s.filter?.pos ?? 'any position'}${s.filter?.maxAge ? `, ≤${s.filter.maxAge}y` : ''}${s.filter?.maxValue ? `, ≤${formatMoney(s.filter.maxValue)}` : ''}${s.filter?.tier !== undefined ? `, ${TIER_NAMES[s.filter.tier]}` : ''}`;
          return (
            <div key={s.id} className="scout-row">
              <div className="row-between"><span className="small-text">{label}</span><button className="btn tiny ghost" onClick={() => { cancelScout(state, s.id); store.bump(); }}>✕</button></div>
              <div className="progress"><i style={{ width: `${((s.total - s.daysLeft) / s.total) * 100}%` }} /></div>
              <span className="muted tiny-text">Report in {s.daysLeft} days</span>
            </div>
          );
        })}
      </Card>
      <Card title="New scouting search">
        <div className="seg scroll">
          <button className={pos === undefined ? 'on' : ''} onClick={() => setPos(undefined)}>Any</button>
          {POSITIONS.map((p) => <button key={p} className={pos === p ? 'on' : ''} onClick={() => setPos(p)}>{p}</button>)}
        </div>
        <label className="field inline"><span>Max age {maxAge}</span><input type="range" min={17} max={36} value={maxAge} onChange={(e) => setMaxAge(Number(e.target.value))} /></label>
        <div className="sort-row">
          <span className="muted tiny-text">Max value</span>
          <button className={`chip ${maxValue === undefined ? 'on' : ''}`} onClick={() => setMaxValue(undefined)}>Any</button>
          {steps.map((v) => <button key={v} className={`chip ${maxValue === v ? 'on' : ''}`} onClick={() => setMaxValue(v)}>{formatMoney(v)}</button>)}
        </div>
        <div className="seg scroll">
          <button className={tier === undefined ? 'on' : ''} onClick={() => setTier(undefined)}>Any division</button>
          {TIER_NAMES.map((n, i) => <button key={i} className={tier === i ? 'on' : ''} onClick={() => setTier(i)}>{n}{i === club.tier ? ' ●' : ''}</button>)}
        </div>
        {msg && <p className="small-text">{msg}</p>}
        <button className="btn primary" disabled={t.scouts.length >= MAX_ACTIVE_SCOUTS} onClick={() => { const e = scoutSearch(state, { pos, maxAge, maxValue, tier }); setMsg(e ?? 'Scouts sent out: their report will arrive in your inbox in two weeks.'); store.bump(); }}>Send scouts (14 days)</button>
      </Card>
    </>
  );
}

function NewsTab() {
  const state = useGame();
  const nav = useNav();
  const t = ensureTransfers(state);
  const [scope, setScope] = useState<'mine' | 'league' | 'all'>('league');
  const club = state.clubs[state.userClubId];
  const inScope = (id: number | null) => id !== null && (scope === 'all' || (scope === 'league' ? state.clubs[id].tier === club.tier : id === club.id));
  const log = t.log.filter((e) => !e.loanReturn && (inScope(e.from) || inScope(e.to))).slice(-80).reverse();
  const biggest = [...t.log].filter((e) => e.season === state.season && e.fee > 0).sort((a, b) => b.fee - a.fee).slice(0, 5);
  return (
    <>
      {biggest.length > 0 && (
        <Card title="Biggest deals this season">
          {biggest.map((e, i) => <div key={i} className="row-between small-text"><span>{e.name} → {e.to !== null ? state.clubs[e.to].short : 'free'}</span><b>{formatMoney(e.fee)}</b></div>)}
        </Card>
      )}
      <div className="seg">
        {([['mine', 'Us'], ['league', 'Our division'], ['all', 'Everywhere']] as const).map(([k, l]) => <button key={k} className={scope === k ? 'on' : ''} onClick={() => setScope(k)}>{l}</button>)}
      </div>
      <Card>
        {log.length === 0 && <p className="muted small-text">No transfers yet.</p>}
        {log.map((e, i) => (
          <div key={i} className="news-row" onClick={() => state.players[e.playerId] && nav.push({ type: 'player', id: e.playerId })}>
            <span className="muted tiny-text">{formatShortDate(e.season, e.day)}</span>
            <span className="small-text"><b>{e.name}</b> {e.from !== null ? state.clubs[e.from].short : 'free agent'} → {e.to !== null ? state.clubs[e.to].short : 'released'}</span>
            <span className="small-text strong">{e.loan ? 'Loan' : e.fee ? formatMoney(e.fee) : e.to === null ? '' : 'Free'}</span>
          </div>
        ))}
      </Card>
    </>
  );
}

export { askingPrice };
