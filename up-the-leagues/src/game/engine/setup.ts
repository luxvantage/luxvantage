import { getLineup } from '../season';
import { autoSelect, clubPlayers } from '../squad';
import { aiInstructions, bestSetPieces, userLineup } from '../tactics';
import type { Fixture, GameState } from '../types';
import { MatchEngine, type TeamSetup } from './engine';

function teamSetup(state: GameState, clubId: number, oppId: number, home: boolean): TeamSetup {
  const club = state.clubs[clubId];
  if (clubId === state.userClubId && state.userTactics) {
    const lu = userLineup(state);
    return { clubId, name: club.name, lineup: lu, instructions: lu.instructions, setPieces: lu.setPieces, user: true };
  }
  const lineup = getLineup(state, clubId);
  const opp = oppId === state.userClubId && state.userTactics ? userLineup(state) : getLineup(state, oppId);
  const xi = lineup.starters.map((id) => state.players[id]).filter(Boolean);
  return {
    clubId, name: club.name, lineup,
    instructions: aiInstructions(state, clubId, lineup, opp, home),
    setPieces: bestSetPieces(xi),
    user: clubId === state.userClubId,
  };
}

/** Build the event engine for a fixture. Does not touch state.rng. */
export function createMatchEngine(state: GameState, f: Fixture, seedSalt = 0): MatchEngine {
  return new MatchEngine(state, {
    home: teamSetup(state, f.home, f.away, !f.neutral),
    away: teamSetup(state, f.away, f.home, false),
    knockout: f.comp !== 'league',
    neutral: f.neutral,
    seed: ((state.rng >>> 0) ^ Math.imul(f.id + 1, 2654435761) ^ seedSalt) >>> 0,
  });
}

export { autoSelect, clubPlayers };
