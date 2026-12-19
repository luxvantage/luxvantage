import { advance, processDay } from '../src/game/season';
import type { GameState } from '../src/game/types';
import { newGame } from '../src/game/world';

export function makeGame(seed = 1234): GameState {
  return newGame({ seed, managerName: 'Test Manager' });
}

/** Play until the season-end event has been processed. */
export function playToSeasonEnd(state: GameState) {
  for (let i = 0; i < 500; i++) {
    const r = advance(state);
    if (r === 'match') { processDay(state); continue; }
    if (r === 'seasonEnd') return;
  }
  throw new Error('season did not end');
}

/** Play a whole season through to the July rollover. */
export function playFullSeason(state: GameState) {
  const start = state.season;
  for (let i = 0; i < 500 && state.season === start; i++) {
    const r = advance(state);
    if (r === 'match') processDay(state);
  }
}
