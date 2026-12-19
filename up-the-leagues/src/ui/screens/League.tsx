import { useState } from 'react';
import { MATCHDAYS, TIER_COUNT, TIER_NAMES } from '../../game/config';
import { seasonLabel } from '../../game/fixtures';
import { leagueTable } from '../../game/table';
import type { GameState, TableRow } from '../../game/types';
import { Card, ClubLink, FixtureRow, FormDots } from '../components';
import { useNav } from '../nav';
import { useGame } from '../store';

function zone(tier: number, idx: number): string {
  if (tier > 0 && idx < 2) return 'z-up';
  if (tier > 0 && idx >= 2 && idx < 6) return 'z-po';
  if (tier === 0 && idx === 0) return 'z-up';
  if (tier < TIER_COUNT - 1 && idx >= 17) return 'z-down';
  return '';
}

export function MiniTable({ state, rows, highlight, around }: { state: GameState; rows: TableRow[]; highlight: number; around: number }) {
  const idx = rows.findIndex((r) => r.clubId === highlight);
  const lo = Math.max(0, Math.min(idx - around, rows.length - (around * 2 + 1)));
  const shown = rows.slice(lo, lo + around * 2 + 1);
  const tier = state.clubs[highlight].tier;
  return (
    <table className="table mini">
      <tbody>
        {shown.map((r) => {
          const i = rows.indexOf(r);
          return (
            <tr key={r.clubId} className={`${r.clubId === highlight ? 'hl' : ''} ${zone(tier, i)}`}>
              <td className="num">{i + 1}</td>
              <td className="club"><ClubLink state={state} id={r.clubId} size={16} /></td>
              <td className="num">{r.p}</td>
              <td className="num">{r.gf - r.ga > 0 ? '+' : ''}{r.gf - r.ga}</td>
              <td className="num strong">{r.pts}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function FullTable({ state, rows, tier }: { state: GameState; rows: TableRow[]; tier: number }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr><th>#</th><th className="club">Club</th><th>P</th><th>W</th><th>D</th><th>L</th><th className="hide-xs">GF</th><th className="hide-xs">GA</th><th>GD</th><th>Pts</th><th className="hide-xs">Form</th></tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.clubId} className={`${r.clubId === state.userClubId ? 'hl' : ''} ${zone(tier, i)}`}>
              <td className="num">{i + 1}</td>
              <td className="club"><ClubLink state={state} id={r.clubId} size={16} /></td>
              <td className="num">{r.p}</td>
              <td className="num">{r.w}</td>
              <td className="num">{r.d}</td>
              <td className="num">{r.l}</td>
              <td className="num hide-xs">{r.gf}</td>
              <td className="num hide-xs">{r.ga}</td>
              <td className="num">{r.gf - r.ga > 0 ? '+' : ''}{r.gf - r.ga}</td>
              <td className="num strong">{r.pts}</td>
              <td className="hide-xs"><FormDots form={r.form} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="legend">
        {tier > 0 && <span><i className="z-up" />Promotion</span>}
        {tier > 0 && <span><i className="z-po" />Play-offs</span>}
        {tier < TIER_COUNT - 1 && <span><i className="z-down" />Relegation</span>}
      </div>
    </div>
  );
}

export function LeagueScreen({ tier: initialTier }: { tier: number }) {
  const state = useGame();
  const nav = useNav();
  const [tier, setTier] = useState(initialTier);
  const fixtures = state.fixtures.filter((f) => f.comp === 'league' && f.tier === tier);
  const lastPlayed = fixtures.filter((f) => f.result).reduce((m, f) => Math.max(m, f.round), 0);
  const [md, setMd] = useState(Math.max(1, Math.min(MATCHDAYS, lastPlayed || 1)));
  const offseasonTable = state.offseason ? state.history[state.history.length - 1]?.tables.find((t) => t.tier === tier) : null;
  const rows = offseasonTable ? offseasonTable.rows : leagueTable(state, tier);
  const po = state.playoffs.find((p) => p.tier === tier);
  const poFixtures = po ? state.fixtures.filter((f) => f.comp === 'playoff' && f.tier === tier) : [];

  return (
    <div className="screen">
      <div className="seg scroll">
        {state.leagues.map((l) => <button key={l.tier} className={l.tier === tier ? 'on' : ''} onClick={() => setTier(l.tier)}>{TIER_NAMES[l.tier]}</button>)}
      </div>
      <Card title={`${TIER_NAMES[tier]} ${offseasonTable ? `· final table ${seasonLabel(state.season)}` : ''}`}>
        <FullTable state={state} rows={rows} tier={tier} />
      </Card>
      {poFixtures.length > 0 && (
        <Card title="Play-offs">
          {poFixtures.map((f) => <FixtureRow key={f.id} state={state} f={f} onClick={f.result ? () => nav.push({ type: 'fixture', id: f.id }) : undefined} />)}
        </Card>
      )}
      {fixtures.length > 0 && (
        <Card title={`Matchday ${md}`} right={
          <span className="stepper">
            <button onClick={() => setMd(Math.max(1, md - 1))}>‹</button>
            <button onClick={() => setMd(Math.min(MATCHDAYS, md + 1))}>›</button>
          </span>}>
          {fixtures.filter((f) => f.round === md).map((f) => (
            <FixtureRow key={f.id} state={state} f={f} onClick={f.result ? () => nav.push({ type: 'fixture', id: f.id }) : undefined} />
          ))}
        </Card>
      )}
    </div>
  );
}

export function LeaguesScreen() {
  const state = useGame();
  const nav = useNav();
  return (
    <div className="screen">
      {state.leagues.map((l) => {
        const rows = leagueTable(state, l.tier);
        return (
          <Card key={l.tier} title={`${l.tier + 1}. ${TIER_NAMES[l.tier]}`} right={<button className="link" onClick={() => nav.push({ type: 'league', tier: l.tier })}>Table ›</button>}>
            <table className="table mini">
              <tbody>
                {rows.slice(0, 3).map((r, i) => (
                  <tr key={r.clubId} className={r.clubId === state.userClubId ? 'hl' : ''}>
                    <td className="num">{i + 1}</td>
                    <td className="club"><ClubLink state={state} id={r.clubId} size={16} /></td>
                    <td className="num strong">{r.pts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        );
      })}
      <button className="btn" onClick={() => nav.push({ type: 'history' })}>History & records</button>
    </div>
  );
}
