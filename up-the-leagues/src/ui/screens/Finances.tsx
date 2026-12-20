import { useMemo, useRef, useState } from 'react';
import { formatMoney, roundMoney } from '../../game/economy';
import {
  EXPENSE_LABELS, INCOME_LABELS, REF_PRICE, chooseSponsor, defaultSeasonTicketPrice, estimateCrowd, fin, forecast, ledgerTotal, loanWeekly,
  maxLoan, repayLoan, seasonTicketSales, seasonTicketsOnSale, setSeasonTicketPrice, setTicketPrice, takeLoan, weeklyBills,
  type ExpenseCat, type IncomeCat, type Ledger,
} from '../../game/finance';
import { formatShortDate } from '../../game/fixtures';
import { Card, ClubLink, Empty } from '../components';
import { store, useGame } from '../store';
import './finances.css';

type Tab = 'overview' | 'money' | 'tickets' | 'sponsor' | 'loans';

export function FinancesScreen() {
  const state = useGame();
  const [tab, setTab] = useState<Tab>('overview');
  const f = fin(state, state.userClubId);
  return (
    <div className="screen finances">
      <div className="seg scroll">
        {([['overview', 'Overview'], ['money', 'In & out'], ['tickets', 'Tickets'], ['sponsor', f.sponsorOffers ? 'Sponsor ●' : 'Sponsor'], ['loans', 'Loans']] as [Tab, string][]).map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'overview' && <Overview />}
      {tab === 'money' && <MoneyTab />}
      {tab === 'tickets' && <TicketsTab />}
      {tab === 'sponsor' && <SponsorTab />}
      {tab === 'loans' && <LoansTab />}
    </div>
  );
}

// ---------------------------------------------------------------- overview

function Overview() {
  const state = useGame();
  const club = state.clubs[state.userClubId];
  const f = fin(state, club.id);
  const fc = forecast(state);
  const b = weeklyBills(state, club);
  const weekly = b.wages + b.staff + b.upkeep + b.interest + b.loan;
  const sIn = ledgerTotal(f.season, 'in'), sOut = ledgerTotal(f.season, 'out');
  return (
    <>
      <Card className="fin-head">
        <div className="fin-big">
          <span className="muted tiny-text">Balance</span>
          <b className={club.balance < 0 ? 'neg' : ''}>{formatMoney(club.balance)}</b>
        </div>
        <div className="fin-row">
          <div><span className="muted tiny-text">Season so far</span><b className={sIn - sOut < 0 ? 'neg' : ''}>{sIn - sOut >= 0 ? '+' : ''}{formatMoney(sIn - sOut)}</b></div>
          <div><span className="muted tiny-text">End-of-season forecast</span><b className={fc.endBalance < 0 ? 'neg' : ''}>{formatMoney(fc.endBalance)}</b></div>
        </div>
        {club.balance < 0 && <p className="neg small-text">We are overdrawn and paying 12% interest on it. Sell players, cut wages or take a bank loan.</p>}
      </Card>
      <Card title="Balance over time">
        <BalanceChart points={(f.balanceLog ?? []).map((p) => ({ label: formatShortDate(p.season, p.day), value: p.balance }))} />
      </Card>
      <Card title="Every week">
        <div className="kv-grid">
          <span>Player wages</span><strong>{formatMoney(b.wages)}</strong>
          <span>Staff wages</span><strong>{formatMoney(b.staff)}</strong>
          <span>Ground & facility upkeep</span><strong>{formatMoney(b.upkeep)}</strong>
          {b.loan + b.interest > 0 && <><span>Loan & interest</span><strong>{formatMoney(b.loan + b.interest)}</strong></>}
          <span>Total</span><strong>{formatMoney(weekly)}</strong>
        </div>
        <p className="muted tiny-text">Bills go out every week. TV money, sponsorship and merchandise come in monthly from August to May; gate money after every home game.</p>
      </Card>
      <Card title="Budgets from the board">
        <div className="kv-grid">
          <span>Transfer budget</span><strong>{formatMoney(club.transferBudget ?? 0)}</strong>
          <span>Wage budget</span><strong>{formatMoney(club.wageBudget ?? 0)} a week</strong>
        </div>
        <p className="muted tiny-text">Move money between the two from the Transfers screen.</p>
      </Card>
    </>
  );
}

/** One-series line chart with a touch/hover crosshair. */
export function BalanceChart({ points }: { points: { label: string; value: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  if (points.length < 2) return <Empty>The chart fills in week by week as the season goes on.</Empty>;
  const W = 320, H = 150, L = 6, R = 6, T = 12, B = 20;
  const vals = points.map((p) => p.value);
  let lo = Math.min(0, ...vals), hi = Math.max(...vals);
  if (hi - lo < 1) hi = lo + 1;
  const pad = (hi - lo) * 0.08; lo -= Math.min(0, ...vals) < 0 ? pad : 0; hi += pad;
  const x = (i: number) => L + (i / (points.length - 1)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('');
  const pick = (clientX: number) => {
    const r = svg.current!.getBoundingClientRect();
    const rel = ((clientX - r.left) / r.width) * W;
    setHover(Math.max(0, Math.min(points.length - 1, Math.round(((rel - L) / (W - L - R)) * (points.length - 1)))));
  };
  const h = hover !== null ? points[hover] : null;
  return (
    <div className="bal-chart">
      <div className="bal-tip">{h ? <><span className="muted">{h.label}</span> <b className={h.value < 0 ? 'neg' : ''}>{formatMoney(h.value)}</b></> : <span className="muted">Touch the chart for a week's balance</span>}</div>
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Balance from ${formatMoney(points[0].value)} to ${formatMoney(points[points.length - 1].value)}`}
        onPointerMove={(e) => pick(e.clientX)} onPointerDown={(e) => pick(e.clientX)} onPointerLeave={() => setHover(null)}>
        {[hi - pad, (hi + lo) / 2].map((v, i) => <line key={i} x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="grid" />)}
        {lo < 0 && <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} className="zero" />}
        <path d={d} className="line" />
        {h && hover !== null && <><line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="cross" /><circle cx={x(hover)} cy={y(h.value)} r={4.5} className="dot" /></>}
        <text x={L} y={H - 5} className="axis">{points[0].label}</text>
        <text x={W - R} y={H - 5} className="axis" textAnchor="end">{points[points.length - 1].label}</text>
        <text x={W - R} y={y(hi - pad) - 3} className="axis" textAnchor="end">{formatMoney(hi - pad)}</text>
        {lo < 0 && <text x={W - R} y={y(0) - 3} className="axis" textAnchor="end">£0</text>}
      </svg>
      <details className="tiny-text">
        <summary className="muted">Show as a table</summary>
        <table className="table"><tbody>{points.slice().reverse().map((p, i) => <tr key={i}><td>{p.label}</td><td className="num">{formatMoney(p.value)}</td></tr>)}</tbody></table>
      </details>
    </div>
  );
}

// ---------------------------------------------------------------- in & out

type Period = 'matchday' | 'month' | 'lastMonth' | 'season' | 'lastSeason';

function MoneyTab() {
  const state = useGame();
  const f = fin(state, state.userClubId);
  const [period, setPeriod] = useState<Period>('season');
  const lastMd = f.periods?.[f.periods.length - 1];
  const ledger: Ledger | undefined = period === 'matchday' ? lastMd?.ledger : period === 'month' ? f.month : period === 'lastMonth' ? f.lastMonth : period === 'season' ? f.season : f.lastSeason;
  const opts: [Period, string][] = [['matchday', lastMd ? lastMd.label : 'Last matchday'], ['month', 'This month'], ['lastMonth', 'Last month'], ['season', 'This season'], ['lastSeason', 'Last season']];
  return (
    <>
      <div className="seg scroll">{opts.map(([k, l]) => <button key={k} className={period === k ? 'on' : ''} onClick={() => setPeriod(k)}>{l}</button>)}</div>
      {!ledger ? <Empty>Nothing recorded for that period yet.</Empty> : <LedgerView l={ledger} />}
      {f.periods && f.periods.length > 1 && (
        <Card title="Matchday by matchday">
          <table className="table">
            <thead><tr><th className="club">Period</th><th>In</th><th>Out</th><th>Net</th></tr></thead>
            <tbody>
              {f.periods.slice().reverse().slice(0, 12).map((p, i) => {
                const a = ledgerTotal(p.ledger, 'in'), b = ledgerTotal(p.ledger, 'out');
                return <tr key={i}><td className="club">{p.label}</td><td className="num">{formatMoney(a)}</td><td className="num">{formatMoney(b)}</td><td className={`num ${a - b < 0 ? 'neg' : ''}`}>{formatMoney(a - b)}</td></tr>;
              })}
            </tbody>
          </table>
          <p className="muted tiny-text">Each period runs from one league matchday to the next and includes that day's gate.</p>
        </Card>
      )}
    </>
  );
}

function LedgerView({ l }: { l: Ledger }) {
  const tin = ledgerTotal(l, 'in'), tout = ledgerTotal(l, 'out');
  const max = Math.max(1, ...Object.values(l.in).map((v) => v ?? 0), ...Object.values(l.out).map((v) => v ?? 0));
  const rows = <K extends string>(o: Partial<Record<K, number>>, labels: Record<K, string>, cls: string) =>
    (Object.entries(o) as [K, number][]).filter(([, v]) => v).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
      <div key={k} className="money-row">
        <span className="mr-label small-text">{labels[k]}</span>
        <span className="mr-bar"><i className={cls} style={{ width: `${Math.max(1.5, (v / max) * 100)}%` }} /></span>
        <span className="mr-val small-text">{formatMoney(v)}</span>
      </div>
    ));
  return (
    <>
      <Card title="Money in" right={<b className="small-text">{formatMoney(tin)}</b>}>
        {tin ? rows<IncomeCat>(l.in, INCOME_LABELS, 'in') : <Empty>Nothing yet.</Empty>}
      </Card>
      <Card title="Money out" right={<b className="small-text">{formatMoney(tout)}</b>}>
        {tout ? rows<ExpenseCat>(l.out, EXPENSE_LABELS, 'out') : <Empty>Nothing yet.</Empty>}
      </Card>
      <p className={`center small-text ${tin - tout < 0 ? 'neg' : ''}`}>{tin - tout >= 0 ? 'Profit' : 'Loss'}: <b>{formatMoney(Math.abs(tin - tout))}</b></p>
    </>
  );
}

// ---------------------------------------------------------------- tickets

function Stepper({ value, onChange, step, min, format = formatMoney }: { value: number; onChange: (v: number) => void; step: number; min: number; format?: (v: number) => string }) {
  return (
    <div className="money">
      <button className="btn" onClick={() => onChange(Math.max(min, value - step))}>−</button>
      <b>{format(value)}</b>
      <button className="btn" onClick={() => onChange(value + step)}>+</button>
    </div>
  );
}

function priceVerdict(price: number, tier: number): string {
  const r = price / REF_PRICE[tier];
  if (r < 0.75) return 'Bargain: fans love it';
  if (r < 0.95) return 'Cheap';
  if (r <= 1.15) return 'Fair for this division';
  if (r <= 1.5) return 'Pricey: fans will grumble';
  return 'Rip-off: fans are angry';
}

function TicketsTab() {
  const state = useGame();
  const club = state.clubs[state.userClubId];
  const f = fin(state, club.id);
  const est = useMemo(() => estimateCrowd(state, club, null, 'league'), [state, club, f.ticketPrice, f.seasonTickets]);
  const stOpen = seasonTicketsOnSale(state);
  const stSales = seasonTicketSales(state, club);
  const [msg, setMsg] = useState<string | null>(null);
  const games = [...(f.homeGames ?? [])].reverse();
  return (
    <>
      <Card title="Match-day tickets">
        <Stepper value={f.ticketPrice} step={1} min={1} onChange={(v) => { setTicketPrice(state, v); store.bump(); }} format={(v) => `£${v}`} />
        <p className="center small-text">{priceVerdict(f.ticketPrice, club.tier)} <span className="muted">(going rate £{REF_PRICE[club.tier]})</span></p>
        <div className="kv-grid">
          <span>Expected crowd</span><strong>{est.attendance.toLocaleString()} / {est.capacity.toLocaleString()}</strong>
          <span>Season-ticket holders</span><strong>{est.holders.toLocaleString()}</strong>
          <span>Ticket money per game</span><strong>{formatMoney(est.gate)}</strong>
          <span>Food, drink & shop</span><strong>{formatMoney(est.spend)}</strong>
        </div>
        <p className="muted tiny-text">Crowds also depend on form, the opponent, how happy the fans are ({Math.round(club.fanHappiness)}%) and the size of the ground. A full ground means you could charge more, but pricey tickets upset the fans.</p>
      </Card>
      <Card title="Season tickets">
        {stOpen ? (
          <>
            <Stepper value={f.seasonTicketPrice} step={roundMoney(Math.max(5, f.seasonTicketPrice * 0.05))} min={10} onChange={(v) => { setMsg(setSeasonTicketPrice(state, v)); store.bump(); }} />
            <div className="kv-grid">
              <span>Expected sales</span><strong>{stSales.toLocaleString()}</strong>
              <span>Money up front</span><strong>{formatMoney(stSales * f.seasonTicketPrice)}</strong>
              <span>Per league game</span><strong>£{(f.seasonTicketPrice / 19).toFixed(2)} <small className="muted">(usual price {formatMoney(defaultSeasonTicketPrice(club.tier))})</small></strong>
            </div>
            <p className="muted tiny-text">Season tickets go on sale on 1 August. Holders pay once for all 19 home league games, so cheaper season tickets mean money now but less on match days.</p>
          </>
        ) : (
          <p className="small-text">{f.seasonTickets.toLocaleString()} sold at {formatMoney(f.seasonTicketPrice)}. You can set next season's price in the summer.</p>
        )}
        {msg && <p className="neg small-text">{msg}</p>}
      </Card>
      <Card title="Home games this season">
        {!games.length ? <Empty>No home games yet.</Empty> : (
          <table className="table">
            <thead><tr><th className="club">Opponent</th><th>Crowd</th><th>Tickets</th></tr></thead>
            <tbody>
              {games.map((g) => (
                <tr key={g.fixtureId}>
                  <td className="club"><span className="muted tiny-text">{formatShortDate(state.season, g.day)}{g.comp !== 'league' ? ` · ${g.comp}` : ''}</span> <ClubLink state={state} id={g.opp} size={14} short /></td>
                  <td className="num">{g.attendance.toLocaleString()}{g.attendance >= g.capacity ? ' ★' : ''}</td>
                  <td className="num">{formatMoney(g.gate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {games.some((g) => g.attendance >= g.capacity) && <p className="muted tiny-text">★ sold out</p>}
      </Card>
    </>
  );
}

// ---------------------------------------------------------------- sponsor

function SponsorTab() {
  const state = useGame();
  const f = fin(state, state.userClubId);
  if (f.sponsorOffers?.length) {
    return (
      <>
        <p className="muted small-text pad">Pick one before 1 August, or the first offer is taken for you.</p>
        {f.sponsorOffers.map((o, i) => (
          <Card key={i} title={o.name} right={<span className="tag">{o.kind === 'steady' ? 'One season' : o.kind === 'long' ? 'Three seasons' : 'Bonus deal'}</span>}>
            <div className="kv-grid">
              <span>Per season</span><strong>{formatMoney(o.perSeason)}</strong>
              <span>Length</span><strong>{o.years} season{o.years > 1 ? 's' : ''}</strong>
              {o.bonus && <><span>Bonus</span><strong>{formatMoney(o.bonus.amount)} if we {o.bonus.condition === 'promotion' ? 'go up' : 'finish top six'}</strong></>}
            </div>
            <p className="muted tiny-text">{o.kind === 'long' ? 'More money now, but it stays the same even if we go up a division.' : o.kind === 'bonus' ? 'Less guaranteed money, with a big reward if we do well.' : 'A fair one-year deal; next summer brings new offers.'}</p>
            <button className="btn primary" onClick={() => { chooseSponsor(state, i); store.bump(); void store.save(); }}>Sign with {o.name}</button>
          </Card>
        ))}
      </>
    );
  }
  const s = f.sponsor;
  return (
    <Card title="Shirt sponsor">
      {!s ? <Empty>No sponsor this season.</Empty> : (
        <div className="kv-grid">
          <span>Company</span><strong>{s.name}</strong>
          <span>Per season</span><strong>{formatMoney(s.perSeason)}</strong>
          <span>Seasons left</span><strong>{s.years}</strong>
          {s.bonus && <><span>Bonus</span><strong>{formatMoney(s.bonus.amount)} if we {s.bonus.condition === 'promotion' ? 'go up' : 'finish top six'}</strong></>}
        </div>
      )}
      <p className="muted tiny-text">New offers arrive each summer when a deal ends. Bigger clubs in higher divisions attract bigger sponsors.</p>
    </Card>
  );
}

// ---------------------------------------------------------------- loans

function LoansTab() {
  const state = useGame();
  const f = fin(state, state.userClubId);
  const [msg, setMsg] = useState<string | null>(null);
  const max = maxLoan(state, state.userClubId);
  const act = (fn: () => string | null) => { setMsg(fn() ?? 'Done.'); store.bump(); void store.save(); };
  if (f.loan) {
    return (
      <Card title="Bank loan">
        <div className="kv-grid">
          <span>Borrowed</span><strong>{formatMoney(f.loan.taken)}</strong>
          <span>Still owed</span><strong>{formatMoney(f.loan.principal)}</strong>
          <span>Weekly payment</span><strong>{formatMoney(f.loan.weekly)}</strong>
          <span>Weeks left</span><strong>{f.loan.weeksLeft}</strong>
        </div>
        <button className="btn" onClick={() => act(() => repayLoan(state))}>Pay it all off now ({formatMoney(f.loan.principal)})</button>
        {msg && <p className="small-text">{msg}</p>}
      </Card>
    );
  }
  const amounts = [0.25, 0.5, 1].map((k) => roundMoney(max * k));
  return (
    <Card title="Borrow from the bank">
      <p className="small-text">The bank will lend up to {formatMoney(max)}, repaid weekly over three years at 7% a year.</p>
      {amounts.map((a) => (
        <div key={a} className="row-between loan-opt">
          <span className="small-text"><b>{formatMoney(a)}</b> <span className="muted">· {formatMoney(loanWeekly(a))} a week</span></span>
          <button className="btn small" onClick={() => act(() => takeLoan(state, a))}>Borrow</button>
        </div>
      ))}
      {msg && <p className="small-text">{msg}</p>}
      <p className="muted tiny-text">Useful for building work that pays for itself, like a bigger ground. Being overdrawn costs 12% a year, so a loan is cheaper than going into the red.</p>
    </Card>
  );
}
