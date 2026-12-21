// End-of-season awards for every division.

import { TIER_COUNT, TIER_NAMES } from './config';
import { seasonLabel } from './fixtures';
import { addMessage } from './inbox';
import type { GameState, Player } from './types';

export interface AwardWinner { playerId?: number; name: string; clubId: number; clubName: string; detail: string }
export interface TierAwards { tier: number; player?: AwardWinner; young?: AwardWinner; boot?: AwardWinner; keeper?: AwardWinner; manager?: AwardWinner; team?: AwardWinner[] }

const avg = (p: Player) => (p.stats.rated ? p.stats.ratingSum / p.stats.rated : 0);

function winner(state: GameState, p: Player, detail: string): AwardWinner {
  return { playerId: p.id, name: `${p.first} ${p.last}`, clubId: p.clubId!, clubName: state.clubs[p.clubId!].name, detail };
}

/** Pick the awards (call before promotion/relegation is applied). */
export function seasonAwards(state: GameState, champions: number[], overachievers: number[]): TierAwards[] {
  const byTier: Player[][] = Array.from({ length: TIER_COUNT }, () => []);
  for (const id in state.players) {
    const p = state.players[id];
    if (p.clubId === null || p.youth) continue;
    byTier[state.clubs[p.clubId].tier].push(p);
  }
  const out: TierAwards[] = [];
  for (let tier = 0; tier < TIER_COUNT; tier++) {
    const ps = byTier[tier];
    const regulars = ps.filter((p) => p.stats.apps >= 20);
    const pool = regulars.length >= 5 ? regulars : ps.filter((p) => p.stats.apps >= 10);
    const a: TierAwards = { tier };
    const best = [...pool].sort((x, y) => avg(y) - avg(x))[0];
    if (best) a.player = winner(state, best, `average rating ${avg(best).toFixed(2)}, ${best.stats.goals} goals`);
    const young = pool.filter((p) => state.season - p.born <= 21).sort((x, y) => avg(y) - avg(x))[0]
      ?? ps.filter((p) => state.season - p.born <= 21 && p.stats.apps >= 8).sort((x, y) => avg(y) - avg(x))[0];
    if (young) a.young = winner(state, young, `aged ${state.season - young.born}, average rating ${avg(young).toFixed(2)}`);
    const boot = [...ps].sort((x, y) => y.stats.leagueGoals - x.stats.leagueGoals)[0];
    if (boot && boot.stats.leagueGoals > 0) a.boot = winner(state, boot, `${boot.stats.leagueGoals} league goals`);
    const gk = ps.filter((p) => p.position === 'GK').sort((x, y) => y.stats.cleanSheets - x.stats.cleanSheets)[0];
    if (gk && gk.stats.cleanSheets > 0) a.keeper = winner(state, gk, `${gk.stats.cleanSheets} clean sheets`);
    // manager: champions, unless someone did something special
    const mClub = overachievers[tier] ?? champions[tier];
    if (mClub !== undefined) {
      const club = state.clubs[mClub];
      const m = state.managers[club.managerId];
      a.manager = { name: m?.name ?? 'Interim manager', clubId: club.id, clubName: club.name, detail: mClub === champions[tier] ? 'champions' : 'beat all expectations' };
    }
    // team of the season (4-4-2 by average rating)
    const slots: [Player['position'][], number][] = [[['GK'], 1], [['LB'], 1], [['RB'], 1], [['CB'], 2], [['CDM', 'CM', 'CAM'], 2], [['LM', 'LW'], 1], [['RM', 'RW'], 1], [['ST', 'CF'], 2]];
    const used = new Set<number>();
    a.team = [];
    for (const [poss, n] of slots) {
      const picks = pool.filter((p) => poss.includes(p.position) && !used.has(p.id)).sort((x, y) => avg(y) - avg(x)).slice(0, n);
      for (const p of picks) { used.add(p.id); a.team.push(winner(state, p, `${p.position} · ${avg(p).toFixed(2)}`)); }
    }
    out.push(a);
  }
  // honours on player profiles and news for the user
  const label = seasonLabel(state.season);
  const userId = state.userClubId;
  for (const a of out) {
    const name = TIER_NAMES[a.tier];
    const give = (w: AwardWinner | undefined, what: string) => {
      if (!w?.playerId) return;
      const p = state.players[w.playerId];
      if (!p) return;
      (p.honours ??= []).push(`${label} ${name} ${what}`);
      if (p.clubId === userId) addMessage(state, { from: 'League Office', category: 'news', subject: `${p.first} ${p.last}: ${what}`, body: `${p.first} ${p.last} has been named the ${name} ${what} for ${label} (${w.detail}).` });
    };
    give(a.player, 'Player of the Season');
    give(a.young, 'Young Player of the Season');
    give(a.boot, 'Golden Boot');
    give(a.keeper, 'Golden Glove');
    for (const t of a.team ?? []) { const p = t.playerId !== undefined ? state.players[t.playerId] : undefined; if (p) (p.honours ??= []).push(`${label} ${name} Team of the Season`); }
    if (a.manager && a.manager.clubId === userId) {
      state.career?.awards.push(`${label} ${name} Manager of the Season`);
      addMessage(state, { from: 'League Office', category: 'news', subject: 'You are Manager of the Season!', body: `You have been named the ${name} Manager of the Season for ${label}.` });
    }
  }
  return out;
}
