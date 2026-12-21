import type { ReactNode } from 'react';
import { TIER_NAMES } from '../../game/config';
import { formatMoney } from '../../game/economy';
import { seasonLabel } from '../../game/fixtures';
import { leagueTable } from '../../game/table';
import { clubPlayers } from '../../game/squad';
import { Card, ClubLink, FormDots } from '../components';
import { Crest } from '../Crest';
import { useNav } from '../nav';
import { useGame } from '../store';
import { PlayerRow, sortPlayers } from './Squad';
import { ordinal } from '../../game/season';

export function ClubScreen({ id, own, afterHead }: { id: number; own?: boolean; afterHead?: ReactNode }) {
  const state = useGame();
  const nav = useNav();
  const club = state.clubs[id];
  const manager = state.managers[club.managerId];
  const squad = sortPlayers(state, clubPlayers(state, id), 'pos');
  const table = leagueTable(state, club.tier);
  const pos = table.findIndex((r) => r.clubId === id);
  const row = table[pos];
  const best11 = squad.map((p) => p.ovr).sort((a, b) => b - a).slice(0, 11);
  const avg = Math.round(best11.reduce((a, b) => a + b, 0) / Math.max(1, best11.length));
  const f = club.facilities;
  return (
    <div className="screen">
      <div className="club-head" style={{ background: `linear-gradient(135deg, ${club.colors.primary} 0%, ${club.colors.primary} 55%, ${club.colors.secondary} 55%)` }}>
        <Crest club={club} size={72} />
        <div className="ch-text">
          <h2>{club.name}</h2>
          <span>{club.nickname} · est. {club.founded}</span>
        </div>
      </div>
      {afterHead}

      <Card title="Overview">
        <div className="kv-grid">
          <span>League</span><strong><button className="link" onClick={() => nav.push({ type: 'league', tier: club.tier })}>{TIER_NAMES[club.tier]}</button></strong>
          {row && row.p > 0 && <><span>Position</span><strong>{ordinal(pos + 1)} · {row.pts} pts <FormDots form={row.form} /></strong></>}
          <span>Manager</span><strong>{manager ? manager.name : 'Vacant'}{manager?.isUser ? ' (you)' : ''}</strong>
          {manager && !manager.isUser && <><span>Formation</span><strong>{manager.formation}</strong></>}
          <span>Stadium</span><strong>{club.stadium.name}</strong>
          <span>Capacity</span><strong>{club.stadium.capacity.toLocaleString()}</strong>
          <span>Reputation</span><strong>{club.reputation} / 100</strong>
          <span>Balance</span><strong className={club.balance < 0 ? 'neg' : ''}>{formatMoney(club.balance)}</strong>
          <span>Best XI average</span><strong>{avg}</strong>
          <span>Fan happiness</span><strong>{Math.round(club.fanHappiness)}%</strong>
        </div>
      </Card>

      <Card title="Facilities">
        <div className="kv-grid">
          <span>Stadium</span><strong>Level {f.stadium}</strong>
          <span>Training ground</span><strong>Level {f.training}</strong>
          <span>Youth academy</span><strong>Level {f.academy}</strong>
          <span>Youth recruitment</span><strong>Level {f.youthRecruitment}</strong>
          <span>Medical centre</span><strong>Level {f.medical}</strong>
        </div>
      </Card>

      {club.trophies.length > 0 && (
        <Card title={`Trophy cabinet (${club.trophies.length})`}>
          <ul className="trophies">
            {[...club.trophies].reverse().map((t, i) => <li key={i}>🏆 {t.name} <span className="muted">{seasonLabel(t.season)}</span></li>)}
          </ul>
        </Card>
      )}

      <div className="quick-links">
        <button className="btn" onClick={() => nav.push({ type: 'fixtures', clubId: id })}>Fixtures & results</button>
      </div>

      {!own && (
        <Card title={`Squad (${squad.length})`}>
          {squad.map((p) => <PlayerRow key={p.id} state={state} p={p} />)}
        </Card>
      )}

      {club.history.length > 0 && (
        <Card title="Season history">
          <table className="table">
            <thead><tr><th>Season</th><th className="club">League</th><th>Pos</th><th>Pts</th><th className="club">Cup</th></tr></thead>
            <tbody>
              {[...club.history].reverse().map((h) => (
                <tr key={h.season} className={h.promoted ? 'z-up' : h.relegated ? 'z-down' : ''}>
                  <td>{seasonLabel(h.season)}</td>
                  <td className="club">{TIER_NAMES[h.tier]}</td>
                  <td className="num">{ordinal(h.position)}{h.champion ? ' 🏆' : ''}{h.promoted ? ' ▲' : ''}{h.relegated ? ' ▼' : ''}</td>
                  <td className="num">{h.points}</td>
                  <td className="club">{h.cup}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {own && <p className="muted center tiny-text">You manage <ClubLink state={state} id={id} size={14} /></p>}
    </div>
  );
}
