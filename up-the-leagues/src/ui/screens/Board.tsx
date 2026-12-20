import { useState } from 'react';
import { managerAppearance } from '../../game/appearance';
import { applyForJob, confidenceLabel, ensureBoard, fanMood, openVacancies, retire, takeJob, declineJobs } from '../../game/board';
import { TIER_NAMES } from '../../game/config';
import { formatMoney } from '../../game/economy';
import { formatShortDate } from '../../game/fixtures';
import { CUP_ROUNDS, ordinal } from '../../game/season';
import { leagueTable } from '../../game/table';
import type { GameState } from '../../game/types';
import { Card } from "../components";
import { Crest } from '../Crest';
import { LiveCharacters, Portrait } from '../fx/Characters';
import { useNav } from '../nav';
import { store, useGame } from '../store';

function Meter({ value, label }: { value: number; label: string }) {
  const cls = value >= 60 ? 'good' : value >= 35 ? 'ok' : 'warn';
  return (
    <div className="meter" role="meter" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className="meter-track"><i className={cls} style={{ width: `${value}%` }} /></div>
      <div className="row-between tiny-text"><span className="muted">{label}</span><b>{Math.round(value)}%</b></div>
    </div>
  );
}

function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const w = 280, h = 44;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - (v / 100) * h}`).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="spark" preserveAspectRatio="none" aria-label="Board confidence by month">
      <line x1="0" x2={w} y1={h / 2} y2={h / 2} stroke="rgba(243,241,231,0.15)" strokeDasharray="3 4" />
      <polyline points={pts} fill="none" stroke="#c6f432" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

function goalProgress(state: GameState, kind: string, target: number): string {
  const club = state.clubs[state.userClubId];
  if (kind === 'league') {
    const pos = leagueTable(state, club.tier).findIndex((r) => r.clubId === club.id) + 1;
    return `Now ${ordinal(pos)} (target: ${ordinal(target)} or higher)`;
  }
  if (kind === 'finance') return `Balance ${formatMoney(club.balance)}`;
  const reached = state.cup.reached[club.id] ?? 0;
  const alive = state.cup.alive.includes(club.id) && state.cup.winner === null;
  return `${alive ? 'Still in, at the' : 'Went out in the'} ${CUP_ROUNDS[Math.min(reached, CUP_ROUNDS.length - 1)]}`;
}

export function BoardScreen() {
  const state = useGame();
  const nav = useNav();
  const b = ensureBoard(state);
  const club = state.clubs[state.userClubId];
  const m = state.managers[state.userManagerId];
  return (
    <div className="screen board">
      <Card title="Board confidence">
        <Meter value={b.confidence} label={confidenceLabel(b.confidence)} />
        <Spark values={[...b.trend, Math.round(b.confidence)]} />
        {b.warned && <p className="small-text neg">⚠ {b.warned === 'ultimatum' ? 'Final warning: one more bad run and you are out.' : 'The board is concerned about results.'}</p>}
      </Card>
      <Card title={`Goals for ${state.season}/${String((state.season + 1) % 100).padStart(2, '0')}`}>
        {b.goals.map((g) => (
          <div key={g.kind} className="goal-row">
            <span className="goal-mark">{g.met === undefined ? '◦' : g.met ? '✔' : '✘'}</span>
            <div><strong>{g.text}</strong><div className="muted tiny-text">{goalProgress(state, g.kind, g.target)}</div></div>
          </div>
        ))}
        <p className="muted tiny-text">Results against the odds, the league position each month and staying out of debt all move the board's confidence. In debt at the end of two months in a row means administration.</p>
      </Card>
      <Card title="Supporters" right={<b>{fanMood(club.fanHappiness)}</b>}>
        <Meter value={club.fanHappiness} label="Fan happiness" />
        {(state.fanLog ?? []).slice(0, 6).map((e, i) => (
          <div key={i} className="row-between small-text"><span>{e.text}</span><span className={e.delta >= 0 ? 'good' : 'neg'}>{e.delta >= 0 ? '+' : ''}{e.delta}</span></div>
        ))}
        <p className="muted tiny-text">Happy fans buy more tickets and shirts. Results, ticket prices, signings, sales and what you say to the press all count.</p>
      </Card>
      <Card title="You">
        <div className="row-gap">
          <Portrait spec={{ appearance: managerAppearance(state.userManagerId), outfit: { kind: 'casual' }, mood: b.confidence >= 60 ? 'happy' : b.confidence < 30 ? 'unhappy' : 'neutral' }} size={64} />
          <div className="kv-grid grow">
            <span>Manager</span><strong>{m.name}</strong>
            <span>Reputation</span><strong>{m.reputation} / 100</strong>
            <span>Games</span><strong>{state.career ? `${state.career.games.p} (W${state.career.games.w} D${state.career.games.d} L${state.career.games.l})` : '–'}</strong>
          </div>
        </div>
        <div className="row-gap wrap">
          <button className="btn small" onClick={() => nav.push({ type: 'jobs' })}>Jobs{(state.jobOffers?.length ?? 0) > 0 ? ` (${state.jobOffers!.length} offer)` : ''}</button>
          <button className="btn small" onClick={() => nav.push({ type: 'history' })}>My career</button>
        </div>
      </Card>
    </div>
  );
}

export function JobsScreen() {
  const state = useGame();
  const nav = useNav();
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmRetire, setConfirmRetire] = useState(false);
  const vac = openVacancies(state);
  const offers = state.jobOffers ?? [];
  const applied = new Set((state.jobApps ?? []).map((a) => a.clubId));
  const commit = (m: string | null) => { setMsg(m); store.bump(); void store.save(); };
  return (
    <div className="screen jobs">
      {msg && <div className="banner small-text" onClick={() => setMsg(null)}>{msg}</div>}
      {offers.length > 0 && (
        <Card title="Job offers">
          {offers.map((o) => (
            <div key={o.clubId} className="job-row">
              <Crest club={state.clubs[o.clubId]} size={30} />
              <div className="grow"><strong>{state.clubs[o.clubId].name}</strong><div className="muted tiny-text">{TIER_NAMES[state.clubs[o.clubId].tier]} · offer ends {formatShortDate(state.season, o.expires)}</div></div>
              <button className="btn small primary" onClick={() => { takeJob(state, o.clubId); store.bump(); void store.save(); nav.reset(); }}>Accept</button>
            </div>
          ))}
        </Card>
      )}
      <Card title="Vacancies">
        {vac.length === 0 && <p className="muted small-text">No clubs are looking for a manager right now. When a club sacks its manager, the job appears here for about ten days.</p>}
        {vac.map((v) => {
          const c = state.clubs[v.clubId];
          const pos = leagueTable(state, c.tier).findIndex((r) => r.clubId === c.id) + 1;
          return (
            <div key={v.clubId} className="job-row">
              <Crest club={c} size={30} />
              <div className="grow"><strong onClick={() => nav.push({ type: 'club', id: c.id })}>{c.name}</strong><div className="muted tiny-text">{TIER_NAMES[c.tier]} · {ordinal(pos)} · reputation {c.reputation}</div></div>
              <button className="btn small" disabled={applied.has(c.id)} onClick={() => commit(applyForJob(state, c.id) ?? `Application sent to ${c.name}. They will reply within a few days.`)}>{applied.has(c.id) ? 'Applied' : 'Apply'}</button>
            </div>
          );
        })}
        <p className="muted tiny-text">Your reputation: {state.managers[state.userManagerId].reputation}. Clubs much bigger than your reputation are unlikely to say yes.</p>
      </Card>
      <Card title="Retire">
        <p className="small-text muted">End your career now and see how it went.</p>
        {!confirmRetire ? <button className="btn small ghost" onClick={() => setConfirmRetire(true)}>Retire from management…</button>
          : <button className="btn small neg-btn" onClick={() => { retire(state); store.bump(); void store.save(); }}>Yes, retire</button>}
      </Card>
    </div>
  );
}

/** Full-screen: sacked, pick a new club or walk away. */
export function JobHuntOverlay() {
  const state = useGame();
  const jh = state.jobHunt!;
  const old = state.clubs[jh.sackedFrom];
  return (
    <div className="overlay jobhunt">
      <div className="jh-inner">
        <LiveCharacters specs={[{ appearance: managerAppearance(state.userManagerId), outfit: { kind: 'casual' }, mood: 'unhappy' }]} framing="bust" className="jh-3d" />
        <h2>Sacked</h2>
        <p className="muted">{old.name} have let you go. Your reputation is {state.managers[state.userManagerId].reputation}.</p>
        <Card title="Clubs that want you">
          {jh.offers.map((o) => {
            const c = state.clubs[o.clubId];
            return (
              <div key={o.clubId} className="job-row">
                <Crest club={c} size={30} />
                <div className="grow"><strong>{c.name}</strong><div className="muted tiny-text">{TIER_NAMES[c.tier]} · reputation {c.reputation}</div></div>
                <button className="btn small primary" onClick={() => { takeJob(state, o.clubId); store.bump(); void store.save(); }}>Take the job</button>
              </div>
            );
          })}
        </Card>
        <button className="btn big ghost" onClick={() => { declineJobs(state); store.bump(); void store.save(); }}>Walk away from football</button>
      </div>
    </div>
  );
}
