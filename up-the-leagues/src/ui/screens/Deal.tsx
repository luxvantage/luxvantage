import { useState } from 'react';
import { formatMoney, roundMoney } from '../../game/economy';
import {
  askingPrice, canBuy, importance, knowledgeOf, ensureTransfers, loanTerms, makeBid, offerContract, playerDemands, wageBill, windowStatus, type Demands,
} from '../../game/transfers';
import type { Player } from '../../game/types';
import { Card, ClubLink, Pos, age } from '../components';
import { useNav } from '../nav';
import { store, useGame } from '../store';
import { OvrGuess } from './Transfers';

interface Line { who: 'us' | 'them'; text: string; good?: boolean }

/** Steps the money in sensible increments for its size. */
function step(v: number) {
  if (v < 1000) return 50;
  if (v < 10_000) return 500;
  if (v < 100_000) return 2_500;
  if (v < 1_000_000) return 25_000;
  if (v < 10_000_000) return 250_000;
  return 1_000_000;
}

function Money({ value, onChange, min = 0 }: { value: number; onChange: (v: number) => void; min?: number }) {
  return (
    <div className="money">
      <button className="btn" onClick={() => onChange(Math.max(min, value - step(value - 1)))}>−</button>
      <b>{formatMoney(value)}</b>
      <button className="btn" onClick={() => onChange(value + step(value))}>+</button>
    </div>
  );
}

export function DealScreen({ playerId }: { playerId: number }) {
  const state = useGame();
  const nav = useNav();
  const t = ensureTransfers(state);
  const p = state.players[playerId];
  const user = state.clubs[state.userClubId];
  const [lines, setLines] = useState<Line[]>([]);
  const [startMode] = useState(() => { const q = state.players[playerId]; return q && q.clubId === state.userClubId && !q.loan ? 'renew' : 'buy'; });
  const say = (l: Line) => setLines((ls) => [...ls, l]);
  if (!p) return <div className="screen"><p className="empty">Player not found.</p></div>;

  const agreed = t.bids.find((b) => b.playerId === p.id && b.buyerId === user.id && b.status === 'accepted');
  const mode: 'renew' | 'free' | 'terms' | 'club' = p.clubId === user.id && !p.loan ? 'renew' : p.clubId === null ? 'free' : agreed ? 'terms' : 'club';
  const done = startMode === 'buy' && p.clubId === user.id;

  return (
    <div className="screen deal">
      <Card>
        <div className="deal-head">
          <Pos pos={p.position} />
          <div className="pr-name">
            <strong>{p.first} {p.last}</strong>
            <span className="muted small-text">{age(state, p)} years · {p.clubId !== null ? <ClubLink state={state} id={p.clubId} size={14} /> : 'free agent'}{p.contract ? ` · ${formatMoney(p.contract.wage)}/wk until ${p.contract.expires + 1}` : ''}</span>
          </div>
          <OvrGuess p={p} />
        </div>
      </Card>

      {lines.length > 0 && (
        <div className="talk">
          {lines.map((l, i) => <div key={i} className={`bubble ${l.who} ${l.good ? 'good' : ''}`}>{l.text}</div>)}
        </div>
      )}

      {done ? (
        <button className="btn primary big" onClick={() => nav.pop()}>Done</button>
      ) : mode === 'club' ? (
        <ClubTalks p={p} say={say} />
      ) : (
        <TermsTalks key={mode} p={p} kind={mode === 'renew' ? 'renew' : mode === 'free' ? 'free' : agreed!.kind} say={say} />
      )}
      <p className="muted tiny-text center">Wage bill {formatMoney(wageBill(state, user.id))} of {formatMoney(user.wageBudget ?? 0)} a week · transfer budget {formatMoney(user.transferBudget ?? 0)}</p>
    </div>
  );
}

function ClubTalks({ p, say }: { p: Player; say: (l: Line) => void }) {
  const state = useGame();
  const user = state.clubs[state.userClubId];
  const loan = loanTerms(state, p, user.id);
  const [kind, setKind] = useState<'transfer' | 'loan'>(p.listed === 'loan' ? 'loan' : 'transfer');
  const [fee, setFee] = useState(() => roundMoney(Math.max(500, knowledgeOf(state, p) >= 60 ? askingPrice(state, p) * 0.9 : p.value)));
  const [share, setShare] = useState(loan.ok ? Math.max(0.3, loan.wageShare - 0.2) : 0.5);
  const err = canBuy(state, p, kind);
  const submit = () => {
    const r = kind === 'loan' ? makeBid(state, p.id, 0, 'loan', share) : makeBid(state, p.id, fee, 'transfer');
    say({ who: 'us', text: kind === 'loan' ? `We'd like him on loan, paying ${Math.round(share * 100)}% of his wages.` : `We offer ${formatMoney(fee)}.` });
    say({ who: 'them', text: r.text, good: r.result === 'accepted' });
    if (r.result === 'countered') setFee(r.counter);
    store.bump();
    void store.save();
  };
  return (
    <Card title={`Offer to ${state.clubs[p.clubId!].name}`}>
      <div className="seg">
        <button className={kind === 'transfer' ? 'on' : ''} onClick={() => setKind('transfer')}>Transfer</button>
        <button className={kind === 'loan' ? 'on' : ''} onClick={() => setKind('loan')}>Loan</button>
      </div>
      {kind === 'transfer' ? (
        <>
          <p className="muted small-text">Valued at about {formatMoney(p.value)}.{p.contract?.releaseClause ? ` Release clause: ${formatMoney(p.contract.releaseClause)}.` : ''}{p.listed === 'transfer' ? ' He is transfer listed.' : ''}{knowledgeOf(state, p) >= 60 ? ` They'll want about ${formatMoney(askingPrice(state, p))}.` : importance(state, p) > 0.6 ? ' He looks like a key player for them: expect to pay a premium.' : ''}</p>
          <Money value={fee} onChange={setFee} min={0} />
        </>
      ) : (
        <>
          <p className="muted small-text">{loan.ok ? 'Season-long loan. How much of his wage will we pay?' : loan.reason}</p>
          {loan.ok && (
            <div className="seg">{[0.3, 0.5, 0.75, 1].map((v) => <button key={v} className={Math.abs(share - v) < 0.01 ? 'on' : ''} onClick={() => setShare(v)}>{v * 100}%</button>)}</div>
          )}
        </>
      )}
      {err && <p className="neg small-text">{err}</p>}
      <button className="btn primary big" disabled={!!err || (kind === 'loan' && !loan.ok)} onClick={submit}>Make offer</button>
      <p className="muted tiny-text">Clubs lose patience: lowball them too often and they'll stop talking for a while.</p>
    </Card>
  );
}

function TermsTalks({ p, kind, say }: { p: Player; kind: 'transfer' | 'loan' | 'free' | 'renew'; say: (l: Line) => void }) {
  const state = useGame();
  const nav = useNav();
  const user = state.clubs[state.userClubId];
  const first: Demands = playerDemands(state, p, user.id, kind);
  const [d, setD] = useState<Demands>(first);
  const [wage, setWage] = useState(roundMoney(kind === 'renew' ? Math.max(p.contract?.wage ?? 0, first.wage * 0.85) : first.wage * 0.85));
  const [years, setYears] = useState(Math.min(first.maxYears, Math.max(first.minYears, 3)));
  const [clause, setClause] = useState<number | null>(null);
  const w = windowStatus(state);
  const submit = () => {
    say({ who: 'us', text: kind === 'loan' ? 'Welcome! Shall we make it official?' : `We offer ${formatMoney(wage)} a week for ${years} year${years > 1 ? 's' : ''}${clause ? ` with a ${formatMoney(clause)} release clause` : ''}.` });
    const r = offerContract(state, p.id, { wage, years, releaseClause: clause }, kind);
    say({ who: 'them', text: r.text, good: r.result === 'signed' });
    if (r.result === 'counter') { setD(r.demands); }
    store.bump();
    void store.save();
    if (r.result === 'signed' && kind === 'renew') setTimeout(() => nav.pop(), 900);
  };
  if (!first.interested) {
    return <Card><p>{first.reason}</p><button className="btn" onClick={() => nav.pop()}>Back</button></Card>;
  }
  return (
    <Card title={kind === 'renew' ? 'New contract' : kind === 'loan' ? 'Loan agreed' : 'Personal terms'}>
      {kind === 'loan' ? (
        <p className="small-text">He keeps his current wage of {formatMoney(p.contract?.wage ?? 0)} a week; we pay our agreed share. The loan lasts until the end of the season.</p>
      ) : (
        <>
          <p className="muted small-text">His agent is looking for about {formatMoney(d.wage)} a week and {d.minYears === d.maxYears ? `${d.minYears} year${d.minYears > 1 ? 's' : ''}` : `${d.minYears}–${d.maxYears} years`}.</p>
          <span className="muted tiny-text">Weekly wage</span>
          <Money value={wage} onChange={setWage} min={20} />
          {wage < d.wage && <button className="chip" onClick={() => setWage(d.wage)}>Meet his demand: {formatMoney(d.wage)}</button>}
          <span className="muted tiny-text">Length</span>
          <div className="seg">{[1, 2, 3, 4, 5].map((y) => <button key={y} className={years === y ? 'on' : ''} onClick={() => setYears(y)}>{y}y</button>)}</div>
          <span className="muted tiny-text">Release clause</span>
          <div className="sort-row">
            <button className={`chip ${clause === null ? 'on' : ''}`} onClick={() => setClause(null)}>None</button>
            {[1.5, 2.5, 4].map((m) => { const v = roundMoney(Math.max(1000, p.value * m)); return <button key={m} className={`chip ${clause === v ? 'on' : ''}`} onClick={() => setClause(v)}>{formatMoney(v)}</button>; })}
          </div>
          <p className="muted tiny-text">A low release clause makes players more willing to sign, but rival clubs can trigger it.</p>
        </>
      )}
      {kind !== 'free' && kind !== 'renew' && !w.open && <p className="neg small-text">The window is closed: the deal can't go through until it reopens.</p>}
      <button className="btn primary big" onClick={submit}>{kind === 'loan' ? 'Complete the loan' : kind === 'renew' ? 'Offer contract' : 'Offer contract'}</button>
    </Card>
  );
}
