// The match currently being watched. Lives outside React so leaving the screen
// (or a re-render) doesn't lose it.
import { createMatchEngine } from '../../game/engine/setup';
import { processDay, userFixtureToday } from '../../game/season';
import { ensureUserTactics } from '../../game/tactics';
import type { Fixture } from '../../game/types';
import { store } from '../store';
import { Playback } from './playback';

export interface LiveMatch {
  fixture: Fixture;
  day: number;
  playback: Playback;
  userTeam: 0 | 1;
}

let live: LiveMatch | null = null;

export function getLiveMatch(): LiveMatch | null {
  const s = store.state;
  if (!live || !s) return null;
  if (s.day !== live.day || live.fixture.result) { live = null; return null; }
  return live;
}

export function startLiveMatch(): LiveMatch | null {
  const s = store.state!;
  const existing = getLiveMatch();
  if (existing) return existing;
  const f = userFixtureToday(s);
  if (!f) return null;
  ensureUserTactics(s);
  const engine = createMatchEngine(s, f);
  live = { fixture: f, day: s.day, playback: new Playback(engine), userTeam: f.home === s.userClubId ? 0 : 1 };
  return live;
}

/** Store the watched result, play the rest of the day's games and autosave. Returns the day played. */
export async function finishLiveMatch(): Promise<number> {
  const s = store.state!;
  const m = getLiveMatch();
  const day = s.day;
  if (m) {
    if (!m.playback.engine.finished) m.playback.skipToEnd();
    processDay(s, { userResult: m.playback.engine.result() });
  } else processDay(s);
  live = null;
  store.bump();
  await store.save();
  return day;
}

/** Quick result: simulate the user's match with the event engine and no viewer. */
export async function quickResult(): Promise<number> {
  const m = startLiveMatch();
  if (m) m.playback.skipToEnd();
  return finishLiveMatch();
}
