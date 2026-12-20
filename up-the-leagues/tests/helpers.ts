import { advance, processDay } from '../src/game/season';
import type { GameState } from '../src/game/types';
import { newGame } from '../src/game/world';
import { takeJob } from '../src/game/board';

/** If the manager was sacked, take the first offer so the simulation can go on. */
export function resolveHalt(state: GameState) {
  if (state.careerOver) throw new Error(`career over: ${state.careerOver.text}`);
  if (state.jobHunt) {
    const o = state.jobHunt.offers[0];
    if (!o) throw new Error('sacked with no offers');
    takeJob(state, o.clubId);
  }
}

export function makeGame(seed = 1234): GameState {
  return newGame({ seed, managerName: 'Test Manager' });
}

/** Play until the season-end event has been processed. */
export function playToSeasonEnd(state: GameState) {
  for (let i = 0; i < 500; i++) {
    const r = advance(state);
    if (r === 'halt') { resolveHalt(state); continue; }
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
    if (r === 'halt') resolveHalt(state);
  }
}
