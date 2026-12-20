import { useEffect, useState } from 'react';
import { appearanceFromSeed, managerAppearance } from '../../game/appearance';
import { TIERS } from '../../game/config';
import { formatMoney } from '../../game/economy';
import { signingQueue, type SigningNotice } from '../../game/transfers';
import { crestDataUrl } from '../crestImage';
import { useGame } from '../store';
import { SigningAnimation, type SigningInfo } from './SigningAnimation';

/** Plays the signing celebration whenever the user completes a deal. */
export function SigningHost() {
  const state = useGame();
  const [current, setCurrent] = useState<SigningNotice | null>(null);
  useEffect(() => {
    if (!current && signingQueue.length) setCurrent(signingQueue.shift()!);
  });
  if (!current) return null;
  const p = state.players[current.playerId];
  const club = state.clubs[state.userClubId];
  if (!p) return null;
  const info: SigningInfo = {
    clubName: club.name,
    clubColors: club.colors,
    badgeUrl: club.customBadge ?? crestDataUrl(club, 256),
    playerName: `${p.first} ${p.last}`,
    shirtName: p.last,
    number: p.squadNumber,
    position: p.position,
    ovr: p.ovr,
    age: state.season - p.born,
    feeLabel: current.kind === 'loan' ? `Loan (${Math.round(current.wageShare * 100)}% wages)` : current.kind === 'free' ? 'Free' : formatMoney(current.fee),
    contractLabel: current.kind === 'loan' ? 'Season-long loan' : `${current.years} year${current.years > 1 ? 's' : ''}`,
    kind: current.kind,
    big: p.ovr >= TIERS[club.tier].ratingMean + 8 || current.fee >= Math.max(250_000, (club.balance + current.fee) * 0.25),
    player: appearanceFromSeed(p.id),
    manager: managerAppearance(state.userManagerId),
  };
  return <SigningAnimation info={info} onDone={() => setCurrent(null)} />;
}
