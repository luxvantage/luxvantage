import type { AwardWinner, TierAwards } from '../../game/awards';
import { TIER_NAMES } from '../../game/config';
import { useNav } from '../nav';

const ROWS: [keyof TierAwards, string][] = [
  ['player', 'Player of the Season'],
  ['young', 'Young Player'],
  ['boot', 'Golden Boot'],
  ['keeper', 'Golden Glove'],
  ['manager', 'Manager of the Season'],
];

export function AwardsBlock({ a, userClubId }: { a: TierAwards; userClubId: number }) {
  const nav = useNav();
  const open = (w: AwardWinner) => (w.playerId !== undefined ? nav.push({ type: 'player', id: w.playerId }) : nav.push({ type: 'club', id: w.clubId }));
  return (
    <div className="awards">
      <h4>{TIER_NAMES[a.tier]}</h4>
      {ROWS.map(([k, label]) => {
        const w = a[k] as AwardWinner | undefined;
        if (!w) return null;
        return (
          <div key={k} className={`award-row ${w.clubId === userClubId ? 'mine' : ''}`} onClick={() => open(w)}>
            <span className="muted tiny-text">{label}</span>
            <span><strong>{w.name}</strong> <span className="muted tiny-text">{w.clubName}</span></span>
            <span className="tiny-text muted">{w.detail}</span>
          </div>
        );
      })}
      {a.team && a.team.length > 0 && (
        <div className="award-team tiny-text">
          <span className="muted">Team of the Season: </span>
          {a.team.map((w, i) => <span key={i} className={w.clubId === userClubId ? 'accent' : ''}>{w.name}{i < a.team!.length - 1 ? ', ' : ''}</span>)}
        </div>
      )}
    </div>
  );
}
