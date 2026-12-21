import { useState } from 'react';
import { TIER_NAMES } from '../../game/config';
import { formatDate, formatShortDate, seasonLabel } from '../../game/fixtures';
import { CUP_NAME, CUP_ROUNDS, nextUserFixture, ordinal, userFixtureToday } from '../../game/season';
import { leagueTable } from '../../game/table';
import type { Fixture, GameState } from '../../game/types';
import { continueGame, holiday } from '../actions';
import { getLiveMatch } from '../match/liveMatch';
import { Card, ClubLink, FixtureRow, FormDots } from '../components';
import { Crest } from '../Crest';
import { useNav } from '../nav';
import { useGame } from '../store';
import { MiniTable } from './League';
import { bigGameReason, pendingPress, skipPress } from '../../game/press';
import { confidenceLabel, ensureBoard } from '../../game/board';
import { store } from '../store';
import { fin } from '../../game/finance';

export function compLabel(_state: GameState, f: Fixture): string {
  if (f.comp === 'league') return `${TIER_NAMES[f.tier]} · Matchday ${f.round}`;
  if (f.comp === 'cup') return `${CUP_NAME} · ${CUP_ROUNDS[f.round]}`;
  return `${TIER_NAMES[f.tier]} play-off ${f.round === 0 ? 'semi-final' : 'final'}`;
}

export function HomeScreen() {
  const state = useGame();
  const nav = useNav();
  const [busy, setBusy] = useState<string | null>(null);
  const club = state.clubs[state.userClubId];
  const today = userFixtureToday(state);
  const next = today ?? nextUserFixture(state);
  const table = leagueTable(state, club.tier);
  const pos = table.findIndex((r) => r.clubId === club.id) + 1;
  const row = table[pos - 1];
  const recent = state.fixtures
    .filter((f) => f.result && (f.home === club.id || f.away === club.id))
    .sort((a, b) => b.day - a.day)
    .slice(0, 5);

  const press = pendingPress(state, next ?? undefined);
  const board = ensureBoard(state);

  const run = async (label: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(label);
    await new Promise((r) => setTimeout(r, 10));
    try { await fn(); } finally { setBusy(null); }
  };

  return (
    <div className="screen home">
      {next && (
        <section className="board" aria-label={today ? 'Match day' : 'Next match'}>
          <div className="board-top">
            <strong>{today ? 'Match day' : 'Next match'}</strong>
            <span>{formatDate(state.season, next.day, true)}</span>
          </div>
          <div className="board-teams">
            {[next.home, next.away].map((id, i) => {
              const c = state.clubs[id];
              const lp = next.comp === 'league' ? table.findIndex((r) => r.clubId === id) + 1 : 0;
              return (
                <button key={id} className="board-team" onClick={() => nav.push({ type: 'club', id })} style={{ gridColumn: i === 0 ? 1 : 3 }}>
                  <Crest club={c} size={64} />
                  <b>{c.name}</b>
                  <small>{lp > 0 && row?.p ? `${ordinal(lp)} in the table` : i === 0 ? 'Home' : 'Away'}</small>
                </button>
              );
            })}
            <div className="board-v" style={{ gridColumn: 2, gridRow: 1 }}>{next.neutral ? 'N' : 'v'}</div>
          </div>
          <div className="board-foot">{compLabel(state, next)} · {next.neutral ? 'Neutral ground' : state.clubs[next.home].stadium.name}</div>
        </section>
      )}
      {!next && state.offseason && (
        <Card title={`${seasonLabel(state.season)} is over`}>
          <p>The new season starts on 1 July. Check the season review, then continue.</p>
          <button className="btn" onClick={() => nav.push({ type: 'seasonReview', season: state.history[state.history.length - 1].season })}>Season review</button>
        </Card>
      )}
      {!next && !state.offseason && (
        <Card title="No more matches">
          <p>Our season is finished. Other competitions are still being played.</p>
        </Card>
      )}

      {press && (
        <Card className="press-card" title="🎙 Press conference">
          <p className="small-text">{bigGameReason(state, press)} The press want to hear from you before the game.</p>
          <div className="row-gap">
            <button className="btn primary" onClick={() => nav.push({ type: 'press' })}>Face the press</button>
            <button className="btn ghost" onClick={() => { skipPress(state, press); store.bump(); }}>Send the assistant</button>
          </div>
        </Card>
      )}
      {(board.warned || club.balance < 0) && (
        <Card className="warn-card" title={board.warned === 'ultimatum' ? '⚠ Final warning from the board' : board.warned ? '⚠ The board is concerned' : '⚠ The club is in debt'}>
          <p className="small-text">
            {board.warned ? `Board confidence: ${confidenceLabel(board.confidence)} (${Math.round(board.confidence)}). ` : ''}
            {club.balance < 0 && (fin(state, club.id).promotionCover?.left ?? 0) > 0 && (fin(state, club.id).promotionCover!.season >= state.season) ? 'We have just been promoted, so the board will cover the shortfall at the end of the month. ' : club.balance < 0 ? (board.debtMonths >= 1 ? 'Clear the debt before the end of the month or the club goes into administration.' : 'If we are still in debt at the end of the month the board will issue a final warning.') : 'Results need to improve.'}
          </p>
          <button className="btn" onClick={() => nav.push({ type: club.balance < 0 ? 'finances' : 'board' })}>{club.balance < 0 ? 'Finances' : 'Board'}</button>
        </Card>
      )}

      <div className="cta-row">
        {today ? (
          <button className="btn primary big" disabled={!!busy} onClick={() => nav.push({ type: getLiveMatch() ? 'match' : 'prematch' })}>
            {getLiveMatch() ? 'Resume match' : 'Play match'}
          </button>
        ) : (
          <button className="btn primary big" disabled={!!busy} onClick={() => run('Continuing…', () => continueGame(nav.push))}>
            {busy ?? 'Continue'}
          </button>
        )}
      </div>

      <Card title={TIER_NAMES[club.tier]} right={<button className="link" onClick={() => nav.push({ type: 'league', tier: club.tier })}>Full table ›</button>}>
        {row && row.p > 0 && (
          <div className="pos-summary">
            <span className="big-pos">{ordinal(pos)}</span>
            <span>{row.pts} pts · P{row.p} W{row.w} D{row.d} L{row.l}</span>
            <FormDots form={row.form} />
          </div>
        )}
        <MiniTable state={state} rows={table} highlight={club.id} around={3} />
      </Card>

      {recent.length > 0 && (
        <Card title="Recent results">
          {recent.map((f) => (
            <div key={f.id} className="recent">
              <span className="muted date">{formatShortDate(state.season, f.day)}</span>
              <FixtureRow state={state} f={f} onClick={() => nav.push({ type: 'fixture', id: f.id })} />
            </div>
          ))}
        </Card>
      )}

      <div className="quick-links">
        <button className="btn" onClick={() => nav.push({ type: 'leagues' })}>All leagues</button>
        <button className="btn" onClick={() => nav.push({ type: 'fixtures', clubId: club.id })}>Fixtures</button>
        <button className="btn" onClick={() => nav.push({ type: 'cup' })}>{CUP_NAME}</button>
        <button className="btn" onClick={() => nav.push({ type: 'players' })}>Player search</button>
      </div>

      <Card title="Fast forward">
        <p className="muted small-text">Let your assistant run the club until the end of the season.</p>
        <button className="btn" disabled={!!busy} onClick={() => run('Simulating season…', () => holiday(nav.push))}>
          {busy === 'Simulating season…' ? busy : 'Holiday to end of season'}
        </button>
      </Card>
      <div className="muted center tiny-text">Manager: <ClubLink state={state} id={club.id} size={14} /> · {state.managers[state.userManagerId].name}</div>
    </div>
  );
}
