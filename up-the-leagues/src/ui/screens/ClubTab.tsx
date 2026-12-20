import { useNav } from '../nav';
import { useGame } from '../store';
import { ClubScreen } from './ClubView';

export function ClubTab() {
  const state = useGame();
  const nav = useNav();
  return (
    <div>
      <div className="quick-links pad">
        <button className="btn" onClick={() => nav.push({ type: 'board' })}>🏛 Board & fans</button>
        <button className="btn" onClick={() => nav.push({ type: 'finances' })}>💷 Finances</button>
        <button className="btn" onClick={() => nav.push({ type: 'facilities' })}>🏗 Facilities</button>
        <button className="btn" onClick={() => nav.push({ type: 'stadium' })}>🏟 Stadium</button>
        <button className="btn" onClick={() => nav.push({ type: 'staff' })}>🧑‍💼 Staff</button>
        <button className="btn" onClick={() => nav.push({ type: 'youth' })}>🌱 Youth</button>
        <button className="btn" onClick={() => nav.push({ type: 'saves' })}>Save / load</button>
        <button className="btn" onClick={() => nav.push({ type: 'leagues' })}>Leagues</button>
        <button className="btn" onClick={() => nav.push({ type: 'history' })}>History</button>
        <button className="btn" onClick={() => nav.push({ type: 'players' })}>Player search</button>
      </div>
      <ClubScreen id={state.userClubId} own />
    </div>
  );
}
