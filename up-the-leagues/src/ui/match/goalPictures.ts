// Goal-popup pictures of every player in today's match, made before kick-off so a goal
// never has to wait on 3D rendering (which stalls the match on phones).
import { appearanceFromSeed } from '../../game/appearance';
import type { Club, GameState, Player } from '../../game/types';
import { portraits, type CharacterSpec } from '../../three/stage';
import { GOAL_PICTURE_SIZE, goalPictureSpec } from '../fx/Characters';

export const scorerSpec = (p: Player, club: Club): CharacterSpec => ({
  appearance: appearanceFromSeed(p.id),
  outfit: { kind: 'kit', primary: club.colors.primary, secondary: club.colors.secondary, number: p.squadNumber, name: p.last },
});

/** Renders the pictures one at a time with gaps between them. Returns a function that stops early. */
export function prepareGoalPictures(state: GameState, teams: { clubId: number; ids: number[] }[]): () => void {
  const jobs = teams.flatMap(({ clubId, ids }) => ids.map((id) => [id, clubId] as const));
  let i = 0, timer = 0, stopped = false;
  const next = () => {
    if (stopped || i >= jobs.length) return;
    const [pid, clubId] = jobs[i++];
    const p = state.players[pid], club = state.clubs[clubId];
    const done = () => { if (!stopped) timer = window.setTimeout(next, 60); };
    if (p && club) portraits.get(goalPictureSpec(scorerSpec(p, club)), 'bust', GOAL_PICTURE_SIZE).then(done, done); else done();
  };
  timer = window.setTimeout(next, 250);
  return () => { stopped = true; clearTimeout(timer); };
}
