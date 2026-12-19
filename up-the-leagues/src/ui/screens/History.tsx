import { TIER_NAMES } from '../../game/config';
import { seasonLabel } from '../../game/fixtures';
import { CUP_NAME } from '../../game/season';
import { Card, ClubLink, Empty } from '../components';
import { useNav } from '../nav';
import { useGame } from '../store';

export function HistoryScreen() {
  const state = useGame();
  const nav = useNav();
  const seasons = [...state.history].reverse();
  const mostTitles = [...state.clubs].map((c) => ({ c, n: c.trophies.length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 10);
  return (
    <div className="screen">
      {seasons.length === 0 && <Empty>History is written at the end of each season.</Empty>}
      {seasons.map((h) => (
        <Card key={h.season} title={seasonLabel(h.season)} right={<button className="link" onClick={() => nav.push({ type: 'seasonReview', season: h.season })}>Review ›</button>}>
          <div className="kv-grid">
            {h.champions.map((c) => (
              <span key={c.tier} style={{ display: 'contents' }}>
                <span>{TIER_NAMES[c.tier]}</span><strong><ClubLink state={state} id={c.clubId} size={16} /></strong>
              </span>
            ))}
            {h.cupWinner && <><span>{CUP_NAME}</span><strong><ClubLink state={state} id={h.cupWinner.clubId} size={16} /></strong></>}
          </div>
        </Card>
      ))}
      {mostTitles.length > 0 && (
        <Card title="Most trophies">
          {mostTitles.map(({ c, n }) => <div key={c.id} className="row-between"><ClubLink state={state} id={c.id} size={16} /><strong>{n}</strong></div>)}
        </Card>
      )}
    </div>
  );
}
