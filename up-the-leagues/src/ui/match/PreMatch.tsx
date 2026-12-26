import { useEffect, useState } from 'react';
import { FORMATIONS } from '../../game/formations';
import { getLineup, userFixtureToday } from '../../game/season';
import { teamStrength } from '../../game/squad';
import { leagueTable } from '../../game/table';
import { ISSUE_LABEL, blockingIssues, ensureUserTactics, slotIssues, userLineup } from '../../game/tactics';
import { Card, FormDots, Ovr, Pos } from '../components';
import { Crest } from '../Crest';
import { useNav } from '../nav';
import { compLabel } from '../screens/Home';
import { useGame } from '../store';
import { prepareGoalPictures } from './goalPictures';
import { quickResult } from './liveMatch';
import './match.css';

export function PreMatchScreen() {
  const state = useGame();
  const nav = useNav();
  const [busy, setBusy] = useState(false);
  const f = userFixtureToday(state);
  // get the goal-popup pictures ready while the manager reads the team news
  useEffect(() => {
    if (!f) return;
    const opp = f.home === state.userClubId ? f.away : f.home;
    const ids = (clubId: number) => { const lu = clubId === state.userClubId ? userLineup(state) : getLineup(state, clubId); return [...lu.starters, ...lu.bench]; };
    return prepareGoalPictures(state, [{ clubId: state.userClubId, ids: ids(state.userClubId) }, { clubId: opp, ids: ids(opp) }]);
  }, [f?.home, f?.away]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!f) return <div className="screen"><p className="empty">No match today.</p></div>;
  const t = ensureUserTactics(state);
  const oppId = f.home === state.userClubId ? f.away : f.home;
  const opp = state.clubs[oppId];
  const mine = userLineup(state);
  const theirs = getLineup(state, oppId);
  const sMine = teamStrength(state, mine);
  const sTheirs = teamStrength(state, theirs);
  const blocking = blockingIssues(state, t);
  const slots = FORMATIONS[t.formation];
  const warnings = t.starters.flatMap((id, i) => {
    const p = state.players[id];
    if (!p) return [];
    return slotIssues(p, slots[i].pos).filter((x) => x === 'unfamiliar' || x === 'tired' || x === 'gk').map((x) => `${p.last} (${slots[i].label}): ${ISSUE_LABEL[x].toLowerCase()}`);
  });
  const formOf = (clubId: number) => {
    const club = state.clubs[clubId];
    const row = leagueTable(state, club.tier).find((r) => r.clubId === clubId);
    return row;
  };
  const oppRow = formOf(oppId);
  const theirKey = theirs.starters.map((id) => state.players[id]).filter(Boolean).sort((a, b) => b.ovr - a.ovr).slice(0, 3);

  const quick = async () => {
    if (busy) return;
    setBusy(true);
    const day = await quickResult();
    nav.replace({ type: 'results', day });
  };

  return (
    <div className="screen prematch">
      <Card title={compLabel(state, f)}>
        <div className="nm-teams">
          <div className="nm-team"><Crest club={state.clubs[f.home]} size={52} /><span>{state.clubs[f.home].name}</span></div>
          <div className="nm-v">{f.neutral ? 'N' : 'v'}</div>
          <div className="nm-team"><Crest club={state.clubs[f.away]} size={52} /><span>{state.clubs[f.away].name}</span></div>
        </div>
        <div className="pm-compare">
          <div><Ovr value={sMine.avg} /> <span className="muted tiny-text">our XI</span></div>
          <div className="muted tiny-text">{f.neutral ? 'Neutral ground' : f.home === state.userClubId ? 'Home' : 'Away'} · {state.clubs[f.home].stadium.name}</div>
          <div><span className="muted tiny-text">their XI</span> <Ovr value={sTheirs.avg} /></div>
        </div>
      </Card>

      <Card title="Scouting report">
        {oppRow && oppRow.p > 0 && <div className="row-between small-text"><span>Form</span><FormDots form={oppRow.form} /></div>}
        <div className="row-between small-text"><span>Formation</span><strong>{theirs.formation}</strong></div>
        <div className="small-text muted">Key players</div>
        {theirKey.map((p) => <div key={p.id} className="row-between small-text"><span><Pos pos={p.position} /> {p.first[0]}. {p.last}</span><Ovr value={p.ovr} small /></div>)}
      </Card>

      <Card title={`Our team · ${t.formation} · ${t.instructions.mentality}`} right={<button className="link" onClick={() => nav.push({ type: 'tactics' })}>Edit tactics ›</button>}>
        {blocking.length > 0 && <div className="banner bad small-text">{blocking.length} gap{blocking.length > 1 ? 's' : ''} in the XI: the assistant will fill {blocking.length > 1 ? 'them' : 'it'}.</div>}
        {warnings.length > 0 && <div className="banner warn small-text">{warnings.map((w) => <div key={w}>⚠ {w}</div>)}</div>}
        <div className="pm-xi">
          {mine.starters.map((id, i) => {
            const p = state.players[id];
            if (!p) return null;
            return <div key={id} className="pm-pl"><span className="muted">{slots[i]?.label}</span><span>{p.last}</span></div>;
          })}
        </div>
      </Card>

      <button className="btn primary big" onClick={() => nav.replace({ type: 'match' })}>Watch the match</button>
      <button className="btn big" disabled={busy} onClick={quick}>{busy ? 'Simulating…' : 'Quick result'}</button>
      <p className="muted tiny-text center">{opp.name}'s manager: {state.managers[opp.managerId]?.name ?? 'unknown'}</p>
    </div>
  );
}
