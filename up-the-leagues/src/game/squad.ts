import { playersOf } from './roster';
import { FORMATIONS } from './formations';
import { ratingAt } from './ratings';
import { ROLE_OF, type RoleGroup } from './types';
import type { FormationId, GameState, Player, Position } from './types';

export interface Lineup {
  formation: FormationId;
  /** player id per formation slot (same order as FORMATIONS[formation]) */
  starters: number[];
  bench: number[];
}

export const clubPlayers = (state: GameState, clubId: number, includeYouth = false): Player[] => playersOf(state, clubId, includeYouth);

export const isAvailable = (p: Player) => !p.injury && p.suspension <= 0;

/** Selection score: positional rating adjusted for match fitness. */
export function selectionScore(p: Player, pos: Position): number {
  const fit = p.fitness < 70 ? (70 - p.fitness) * 0.35 : 0;
  return ratingAt(p, pos) - fit;
}

// Fill the scarcest/most specialised positions first
const FILL_ORDER: Position[] = ['GK', 'CB', 'ST', 'LB', 'RB', 'CDM', 'LW', 'RW', 'LM', 'RM', 'CF', 'CAM', 'CM'];

/** Pick the best available XI and bench for a formation (used by AI and "auto pick"). */
export function autoSelect(state: GameState, clubId: number, formation: FormationId, benchSize = 7): Lineup {
  const pool = clubPlayers(state, clubId).filter(isAvailable);
  // fall back to youth players if very short
  if (pool.length < 14) pool.push(...clubPlayers(state, clubId, true).filter((p) => p.youth && isAvailable(p)));
  const slots = FORMATIONS[formation];
  const starters: number[] = new Array(slots.length).fill(-1);
  const used = new Set<number>();
  const order = slots.map((s, i) => ({ s, i })).sort((a, b) => FILL_ORDER.indexOf(a.s.pos) - FILL_ORDER.indexOf(b.s.pos));
  for (const { s, i } of order) {
    let best: Player | null = null;
    let bestScore = -Infinity;
    for (const p of pool) {
      if (used.has(p.id)) continue;
      const sc = selectionScore(p, s.pos);
      if (sc > bestScore) { bestScore = sc; best = p; }
    }
    if (best) { starters[i] = best.id; used.add(best.id); }
  }
  // bench: a GK first if available, then best remaining by overall
  const rest = pool.filter((p) => !used.has(p.id)).sort((a, b) => b.ovr - a.ovr);
  const bench: number[] = [];
  const gk = rest.find((p) => p.position === 'GK');
  if (gk) bench.push(gk.id);
  for (const p of rest) {
    if (bench.length >= benchSize) break;
    if (!bench.includes(p.id)) bench.push(p.id);
  }
  return { formation, starters: starters.filter((id) => id !== -1).length === slots.length ? starters : starters, bench };
}

export interface TeamStrength {
  att: number;
  mid: number;
  def: number;
  avg: number;
}

const ATT_W: Record<RoleGroup, number> = { GK: 0, CB: 0.1, FB: 0.3, DM: 0.2, CM: 0.5, AM: 0.9, W: 0.8, ST: 1 };
const MID_W: Record<RoleGroup, number> = { GK: 0, CB: 0.1, FB: 0.3, DM: 0.8, CM: 1, AM: 0.8, W: 0.5, ST: 0.2 };
const DEF_W: Record<RoleGroup, number> = { GK: 1.4, CB: 1, FB: 0.8, DM: 0.8, CM: 0.4, AM: 0.15, W: 0.2, ST: 0.1 };

/** Effective rating of a player on the day (fitness, sharpness, morale). */
export function matchRating(p: Player, pos: Position): number {
  const r = ratingAt(p, pos);
  const fitness = 0.86 + 0.14 * (p.fitness / 100);
  const sharp = 0.95 + 0.05 * (p.sharpness / 100);
  const morale = 0.97 + 0.06 * (p.morale / 100);
  return r * fitness * sharp * morale;
}

export function teamStrength(state: GameState, lineup: Lineup): TeamStrength {
  const slots = FORMATIONS[lineup.formation];
  let a = 0, aw = 0, m = 0, mw = 0, d = 0, dw = 0, sum = 0, n = 0;
  slots.forEach((s, i) => {
    const id = lineup.starters[i];
    const p = id >= 0 ? state.players[id] : undefined;
    const r = p ? matchRating(p, s.pos) : 15; // empty slot is a disaster
    const g = ROLE_OF[s.pos];
    a += r * ATT_W[g]; aw += ATT_W[g];
    m += r * MID_W[g]; mw += MID_W[g];
    d += r * DEF_W[g]; dw += DEF_W[g];
    sum += r; n++;
  });
  return { att: a / aw, mid: m / mw, def: d / dw, avg: sum / n };
}
