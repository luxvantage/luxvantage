import { Card } from '../components';
import { useNav } from '../nav';

export function TransfersScreen() {
  const nav = useNav();
  return (
    <div className="screen">
      <Card title="Transfers">
        <p className="muted">Scouting, bids, contracts and loans arrive in stage 3. Meanwhile you can browse every player in the world.</p>
        <button className="btn" onClick={() => nav.push({ type: 'players' })}>Player search</button>
      </Card>
    </div>
  );
}
