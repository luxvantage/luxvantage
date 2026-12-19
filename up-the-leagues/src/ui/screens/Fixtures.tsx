import { formatShortDate } from '../../game/fixtures';
import { Card, FixtureRow } from '../components';
import { useNav } from '../nav';
import { useGame } from '../store';
import { compLabel } from './Home';

export function FixturesScreen({ clubId }: { clubId: number }) {
  const state = useGame();
  const nav = useNav();
  const list = state.fixtures.filter((f) => f.home === clubId || f.away === clubId).sort((a, b) => a.day - b.day);
  return (
    <div className="screen">
      <Card title={`${state.clubs[clubId].name} fixtures`}>
        {list.map((f) => (
          <div key={f.id} className="fixture-item">
            <div className="fi-meta"><span>{formatShortDate(state.season, f.day)}</span><span className="muted">{compLabel(state, f)}</span></div>
            <FixtureRow state={state} f={f} onClick={f.result ? () => nav.push({ type: 'fixture', id: f.id }) : undefined} />
          </div>
        ))}
        {list.length === 0 && <p className="empty">No fixtures scheduled yet.</p>}
      </Card>
    </div>
  );
}
