import { Card } from '../components';
import { useGame } from '../store';

export function TacticsScreen() {
  const state = useGame();
  const m = state.managers[state.userManagerId];
  return (
    <div className="screen">
      <Card title="Tactics">
        <p>Formation: <strong>{m.formation}</strong></p>
        <p className="muted">Picking your XI, formations and team instructions arrive in stage 2. For now your assistant picks the strongest available team.</p>
      </Card>
    </div>
  );
}
