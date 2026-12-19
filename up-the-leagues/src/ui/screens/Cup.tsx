import { formatShortDate } from '../../game/fixtures';
import { CUP_NAME, CUP_ROUNDS } from '../../game/season';
import { Card, ClubLink, FixtureRow } from '../components';
import { useNav } from '../nav';
import { useGame } from '../store';

export function CupScreen() {
  const state = useGame();
  const nav = useNav();
  const rounds = CUP_ROUNDS.map((name, i) => ({ name, i, fixtures: state.fixtures.filter((f) => f.comp === 'cup' && f.round === i) })).filter((r) => r.fixtures.length);
  const userAlive = state.cup.alive.includes(state.userClubId) && state.cup.winner === null;
  return (
    <div className="screen">
      <Card title={CUP_NAME}>
        <p className="muted small-text">All 100 clubs enter. The 72 lowest-ranked clubs start in the preliminary round. Prize money grows in every round.</p>
        {state.cup.winner !== null && <p>🏆 Winners: <ClubLink state={state} id={state.cup.winner} /></p>}
        {state.cup.winner === null && <p>{userAlive ? 'We are still in the cup.' : 'We are out of the cup.'}</p>}
      </Card>
      {[...rounds].reverse().map((r) => (
        <Card key={r.i} title={r.name} right={<span className="muted">{formatShortDate(state.season, r.fixtures[0].day)}</span>}>
          {[...r.fixtures]
            .sort((a, b) => Number(b.home === state.userClubId || b.away === state.userClubId) - Number(a.home === state.userClubId || a.away === state.userClubId))
            .map((f) => <FixtureRow key={f.id} state={state} f={f} onClick={f.result ? () => nav.push({ type: 'fixture', id: f.id }) : undefined} />)}
        </Card>
      ))}
    </div>
  );
}
