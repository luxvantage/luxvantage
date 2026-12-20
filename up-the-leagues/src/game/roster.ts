// Fast "players of a club" lookups. Any code that changes a player's club, youth flag,
// or adds/removes a player must call touchRoster() so the index is rebuilt.
import type { GameState, Player } from './types';

let epoch = 0;
export const touchRoster = () => { epoch++; };

const cache = new WeakMap<GameState, { epoch: number; count: number; map: Map<number, Player[]> }>();

/** All players (first team and youth) of every club. */
export function rosterIndex(state: GameState): Map<number, Player[]> {
  let c = cache.get(state);
  if (c && c.epoch === epoch) return c.map;
  const map = new Map<number, Player[]>();
  let count = 0;
  for (const id in state.players) {
    const p = state.players[id];
    count++;
    if (p.clubId === null) continue;
    (map.get(p.clubId) ?? map.set(p.clubId, []).get(p.clubId)!).push(p);
  }
  c = { epoch, count, map };
  cache.set(state, c);
  return map;
}

export function playersOf(state: GameState, clubId: number, includeYouth: boolean): Player[] {
  const all = rosterIndex(state).get(clubId) ?? [];
  // defensive: drop anyone who moved without touchRoster()
  return all.filter((p) => p.clubId === clubId && (includeYouth || !p.youth));
}

export function youthPlayersOf(state: GameState, clubId: number): Player[] {
  return (rosterIndex(state).get(clubId) ?? []).filter((p) => p.clubId === clubId && p.youth);
}
