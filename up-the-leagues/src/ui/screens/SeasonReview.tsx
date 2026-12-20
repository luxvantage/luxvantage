import { TIER_NAMES } from '../../game/config';
import { seasonLabel } from '../../game/fixtures';
import { CUP_NAME, ordinal } from '../../game/season';
import { Card, ClubLink } from '../components';
import { useNav } from '../nav';
import { useGame } from '../store';
import { FullTable } from './League';
import { AwardsBlock } from './Awards';

export function SeasonReviewScreen({ season }: { season: number }) {
  const state = useGame();
  const nav = useNav();
  const h = state.history.find((x) => x.season === season);
  if (!h) return <div className="screen"><p className="empty">No review for this season.</p></div>;
  const up = h.userPosition;
  const userTable = up ? h.tables.find((t) => t.tier === up.tier) : null;
  return (
    <div className="screen">
      <Card title={`Season review ${seasonLabel(season)}`}>
        {up && (
          <p className="big-line">
            <ClubLink state={state} id={h.userClubId} size={20} /> finished <strong>{ordinal(up.position)}</strong> in the {TIER_NAMES[up.tier]}.
            {h.promoted.some((p) => p.clubIds.includes(h.userClubId)) && <strong className="good"> PROMOTED! ▲</strong>}
            {h.relegated.some((p) => p.clubIds.includes(h.userClubId)) && <strong className="bad"> Relegated ▼</strong>}
          </p>
        )}
        {h.cupWinner && <p>🏆 {CUP_NAME} winners: <ClubLink state={state} id={h.cupWinner.clubId} size={18} /></p>}
      </Card>
      {h.tables.map((t) => {
        const promoted = h.promoted.find((p) => p.tier === t.tier)?.clubIds ?? [];
        const relegated = h.relegated.find((p) => p.tier === t.tier)?.clubIds ?? [];
        const po = h.playoffWinners.find((p) => p.tier === t.tier);
        const ts = h.topScorers.find((x) => x.tier === t.tier);
        return (
          <Card key={t.tier} title={TIER_NAMES[t.tier]}>
            <div className="kv-grid">
              <span>Champions</span><strong><ClubLink state={state} id={t.rows[0].clubId} size={16} /></strong>
              {po && <><span>Play-off winners</span><strong><ClubLink state={state} id={po.clubId} size={16} /></strong></>}
              {promoted.length > 0 && <><span>Promoted ▲</span><span className="stack">{promoted.map((id) => <ClubLink key={id} state={state} id={id} size={16} />)}</span></>}
              {relegated.length > 0 && <><span>Relegated ▼</span><span className="stack">{relegated.map((id) => <ClubLink key={id} state={state} id={id} size={16} />)}</span></>}
              {ts && <><span>Top scorer</span><strong>{ts.name} ({ts.clubName}) – {ts.goals}</strong></>}
            </div>
          </Card>
        );
      })}
      {h.awards && h.awards.length > 0 && (
        <Card title="🏅 Awards">
          {[...h.awards].sort((a, b) => (a.tier === up?.tier ? -1 : b.tier === up?.tier ? 1 : a.tier - b.tier)).map((a) => <AwardsBlock key={a.tier} a={a} userClubId={h.userClubId} />)}
        </Card>
      )}
      {userTable && <Card title={`Final table: ${userTable.name}`}><FullTable state={state} rows={userTable.rows} tier={userTable.tier} /></Card>}
      <button className="btn primary big" onClick={() => nav.reset()}>Done</button>
    </div>
  );
}
