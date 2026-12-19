import { advance, processDay, userFixtureToday } from '../game/season';
import type { Screen } from './nav';
import { store } from './store';

type Push = (s: Screen) => void;

const tick = () => new Promise((r) => setTimeout(r, 0));

/** Move on to the next thing that needs the manager's attention. */
export async function continueGame(push: Push) {
  const s = store.state!;
  const r = advance(s);
  store.bump();
  if (r === 'seasonEnd') {
    push({ type: 'seasonReview', season: s.history[s.history.length - 1].season });
    await store.save();
  } else if (r === 'newSeason') {
    await store.save();
  }
}

/** Play today's matches (the user's match is quick-simulated) and show the results. Autosaves. */
export async function playMatchday(push: Push) {
  const s = store.state!;
  const day = s.day;
  processDay(s);
  store.bump();
  push({ type: 'results', day });
  await store.save();
}

/** Simulate until the end of the season with no input. */
export async function holiday(push: Push, onProgress?: (label: string) => void) {
  const s = store.state!;
  for (let i = 0; i < 200; i++) {
    if (userFixtureToday(s)) processDay(s);
    const r = advance(s);
    onProgress?.(`${s.day}`);
    if (r === 'seasonEnd') {
      store.bump();
      push({ type: 'seasonReview', season: s.history[s.history.length - 1].season });
      await store.save();
      return;
    }
    if (r === 'newSeason') break;
    if (i % 2 === 0) { store.bump(); await tick(); }
  }
  store.bump();
  await store.save();
}
