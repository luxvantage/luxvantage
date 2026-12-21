// Bring older saves up to date with the current data model.
import { computeOverall } from './ratings';
import { POSITIONS, type GameState, type Player, type Position } from './types';

const VALID = new Set<string>(POSITIONS);

/**
 * Saves made before the 13-position system used broad roles (FB, DM, AM, W).
 * Each player gets a detailed position from their attributes; the side comes from their id.
 */
function migratePlayer(p: Player) {
  const old = p.position as string;
  if (VALID.has(old) && p.secondary.every((x) => VALID.has(x))) return;
  const left = p.id % 2 === 0;
  const side = (l: Position, r: Position): Position => (left ? l : r);
  const map = (pos: string, natural: boolean): Position => {
    switch (pos) {
      case 'FB': return side('LB', 'RB');
      case 'DM': return 'CDM';
      case 'AM': return 'CAM';
      case 'W': {
        if (!natural) return side('LW', 'RW');
        const wide = computeOverall(p.attrs, 'LM'), wing = computeOverall(p.attrs, 'LW');
        return wide > wing ? side('LM', 'RM') : side('LW', 'RW');
      }
      case 'ST': return natural && computeOverall(p.attrs, 'CF') > computeOverall(p.attrs, 'ST') + 2 ? 'CF' : 'ST';
      default: return VALID.has(pos) ? (pos as Position) : 'CM';
    }
  };
  if (!VALID.has(old)) {
    p.position = map(old, true);
    p.ovr = computeOverall(p.attrs, p.position);
  }
  p.secondary = [...new Set(p.secondary.map((x) => map(x as string, false)))].filter((x) => x !== p.position);
}

export function migrateState(state: GameState): GameState {
  for (const id in state.players) migratePlayer(state.players[id]);
  for (const a of state.transfers?.scouts ?? []) if (a.filter?.pos && !VALID.has(a.filter.pos)) a.filter.pos = undefined;
  return state;
}
