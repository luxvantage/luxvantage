// Team selection and instructions: the human manager's saved tactics, the
// assistant's picks, availability checks, and the AI's choice of instructions.

import { FORMATIONS } from './formations';
import { familiarity, ratingAt } from './ratings';
import { autoSelect, clubPlayers, isAvailable, teamStrength, type Lineup } from './squad';
import type {
  DefLine, FormationId, GameState, Mentality, PassingStyle, Player, Position, Pressing, SetPieces, TeamInstructions, Tempo, UserTactics,
} from './types';

export const MENTALITIES: Mentality[] = ['defensive', 'cautious', 'balanced', 'positive', 'attacking'];
export const PRESSING: Pressing[] = ['low', 'medium', 'high'];
export const TEMPOS: Tempo[] = ['slow', 'normal', 'fast'];
export const PASSING: PassingStyle[] = ['short', 'mixed', 'direct'];
export const LINES: DefLine[] = ['deep', 'normal', 'high'];

export const DEFAULT_INSTRUCTIONS: TeamInstructions = { mentality: 'balanced', pressing: 'medium', tempo: 'normal', passing: 'mixed', line: 'normal' };

/** numeric levels used by the match engine: mentality -2..2, the rest -1..1 */
export function instructionLevels(i: TeamInstructions) {
  return {
    m: MENTALITIES.indexOf(i.mentality) - 2,
    press: PRESSING.indexOf(i.pressing) - 1,
    tempo: TEMPOS.indexOf(i.tempo) - 1,
    pass: PASSING.indexOf(i.passing) - 1,
    line: LINES.indexOf(i.line) - 1,
  };
}

export const BENCH_SIZE = 7;
export const MAX_SUBS = 5;

// ---- set pieces ------------------------------------------------------------

const score = {
  captain: (p: Player) => p.attrs.leadership * 1.4 + p.attrs.decisions * 0.4 + p.attrs.composure * 0.3 + Math.min(10, (p.stats.apps + p.career.length * 10)) * 0.5,
  penalties: (p: Player) => p.attrs.finishing * 0.6 + p.attrs.composure * 0.8,
  freeKicks: (p: Player) => p.attrs.longShots * 0.5 + p.attrs.passing * 0.3 + p.attrs.vision * 0.2 + p.attrs.composure * 0.3,
  corners: (p: Player) => p.attrs.crossing * 0.8 + p.attrs.passing * 0.3 + p.attrs.vision * 0.2,
};

export function bestSetPieces(players: Player[]): SetPieces {
  const outfield = players.filter((p) => p.position !== 'GK');
  const pool = outfield.length ? outfield : players;
  const best = (f: (p: Player) => number, from = pool) => from.reduce<Player | null>((b, p) => (!b || f(p) > f(b) ? p : b), null)?.id ?? null;
  return { captain: best(score.captain, players), penalties: best(score.penalties), freeKicks: best(score.freeKicks), corners: best(score.corners) };
}

/** Keep the chosen takers if they're in the XI, otherwise pick the best available. */
export function resolveSetPieces(players: Player[], chosen: SetPieces): SetPieces {
  const auto = bestSetPieces(players);
  const ids = new Set(players.map((p) => p.id));
  const keep = (k: keyof SetPieces) => (chosen[k] !== null && ids.has(chosen[k]!) ? chosen[k] : auto[k]);
  return { captain: keep('captain'), penalties: keep('penalties'), freeKicks: keep('freeKicks'), corners: keep('corners') };
}

// ---- user tactics ----------------------------------------------------------

/** The assistant's best XI and bench for a formation. */
export function assistantPick(state: GameState, formation: FormationId, keep?: UserTactics): UserTactics {
  const lu = autoSelect(state, state.userClubId, formation, BENCH_SIZE);
  const xi = lu.starters.map((id) => state.players[id]).filter(Boolean);
  return {
    formation,
    instructions: keep?.instructions ?? { ...DEFAULT_INSTRUCTIONS },
    starters: lu.starters,
    bench: lu.bench,
    setPieces: keep ? resolveSetPieces(xi, keep.setPieces) : bestSetPieces(xi),
  };
}

/** Make sure the user has tactics, dropping players who have left the club. */
export function ensureUserTactics(state: GameState): UserTactics {
  const m = state.managers[state.userManagerId];
  let t = state.userTactics;
  if (!t || !FORMATIONS[t.formation] || t.starters.length !== FORMATIONS[t.formation].length) {
    t = assistantPick(state, m?.formation ?? '4-4-2');
    state.userTactics = t;
  }
  const mine = (id: number) => id >= 0 && state.players[id]?.clubId === state.userClubId;
  t.starters = t.starters.map((id) => (mine(id) ? id : -1));
  t.bench = t.bench.filter((id) => mine(id) && !t!.starters.includes(id));
  if (m) m.formation = t.formation;
  return t;
}

export type SlotIssue = 'empty' | 'injured' | 'suspended' | 'unfamiliar' | 'partly' | 'tired' | 'gk';

/** Warnings for a player in a slot (empty list = all good). */
export function slotIssues(p: Player | undefined, pos: Position): SlotIssue[] {
  if (!p) return ['empty'];
  const out: SlotIssue[] = [];
  if (p.injury) out.push('injured');
  if (p.suspension > 0) out.push('suspended');
  if ((pos === 'GK') !== (p.position === 'GK')) out.push('gk');
  else {
    const fam = familiarity(p, pos);
    if (fam === 'unfamiliar') out.push('unfamiliar');
    else if (fam === 'comfortable') out.push('partly');
  }
  if (p.fitness < 75) out.push('tired');
  return out;
}

export const ISSUE_LABEL: Record<SlotIssue, string> = {
  empty: 'No player picked',
  injured: 'Injured',
  suspended: 'Suspended',
  unfamiliar: 'Out of position',
  partly: 'Not his best position',
  tired: 'Tired',
  gk: 'Goalkeeper out of goal (or outfielder in goal)',
};

/** Problems that stop the XI being picked as-is (the assistant fixes these at kick-off). */
export function blockingIssues(state: GameState, t: UserTactics): { slot: number; issue: SlotIssue }[] {
  const slots = FORMATIONS[t.formation];
  const out: { slot: number; issue: SlotIssue }[] = [];
  t.starters.forEach((id, i) => {
    const p = id >= 0 ? state.players[id] : undefined;
    const iss = slotIssues(p, slots[i].pos).filter((x) => x === 'empty' || x === 'injured' || x === 'suspended');
    for (const issue of iss) out.push({ slot: i, issue });
  });
  return out;
}

/**
 * The line-up that actually takes the field: the user's XI with any unavailable
 * players replaced by the best available bench/squad player for that slot.
 */
export function userLineup(state: GameState): Lineup & { setPieces: SetPieces; instructions: TeamInstructions } {
  const t = ensureUserTactics(state);
  const slots = FORMATIONS[t.formation];
  const used = new Set<number>();
  const starters = t.starters.map((id) => {
    const p = id >= 0 ? state.players[id] : undefined;
    if (p && isAvailable(p) && !used.has(id)) { used.add(id); return id; }
    return -1;
  });
  const pool = clubPlayers(state, state.userClubId).filter((p) => isAvailable(p) && !used.has(p.id));
  // prefer the named bench, then the rest of the squad
  pool.sort((a, b) => Number(t.bench.includes(b.id)) - Number(t.bench.includes(a.id)));
  starters.forEach((id, i) => {
    if (id >= 0) return;
    let best: Player | null = null;
    for (const p of pool) {
      if (used.has(p.id)) continue;
      const bonus = t.bench.includes(p.id) ? 3 : 0;
      if (!best || ratingAt(p, slots[i].pos) + bonus > ratingAt(best, slots[i].pos) + (t.bench.includes(best.id) ? 3 : 0)) best = p;
    }
    if (best) { starters[i] = best.id; used.add(best.id); }
  });
  const bench = t.bench.filter((id) => !used.has(id) && state.players[id] && isAvailable(state.players[id])).slice(0, BENCH_SIZE);
  if (bench.length < BENCH_SIZE) {
    const extra = pool.filter((p) => !used.has(p.id) && !bench.includes(p.id)).sort((a, b) => b.ovr - a.ovr);
    // keep a goalkeeper on the bench if possible
    const gk = extra.find((p) => p.position === 'GK');
    if (gk && !bench.some((id) => state.players[id].position === 'GK')) bench.push(gk.id);
    for (const p of extra) { if (bench.length >= BENCH_SIZE) break; if (!bench.includes(p.id)) bench.push(p.id); }
  }
  const xi = starters.map((id) => state.players[id]).filter(Boolean);
  return { formation: t.formation, starters, bench, setPieces: resolveSetPieces(xi, t.setPieces), instructions: t.instructions };
}

/** Fit a set of players into a formation's slots (best fit first). */
export function fitToFormation(players: Player[], formation: FormationId): number[] {
  const slots = FORMATIONS[formation];
  const order: Position[] = ['GK', 'CB', 'ST', 'LB', 'RB', 'CDM', 'LW', 'RW', 'LM', 'RM', 'CF', 'CAM', 'CM'];
  const idx = slots.map((s, i) => ({ s, i })).sort((a, b) => order.indexOf(a.s.pos) - order.indexOf(b.s.pos));
  const out = new Array(slots.length).fill(-1);
  const used = new Set<number>();
  for (const { s, i } of idx) {
    let best: Player | null = null;
    for (const p of players) if (!used.has(p.id) && (!best || ratingAt(p, s.pos) > ratingAt(best, s.pos))) best = p;
    if (best) { out[i] = best.id; used.add(best.id); }
  }
  return out;
}

/** Switch formation keeping the same XI, re-slotted sensibly. */
export function changeFormation(state: GameState, t: UserTactics, formation: FormationId) {
  const xi = t.starters.filter((id) => id >= 0).map((id) => state.players[id]).filter(Boolean);
  t.formation = formation;
  t.starters = fitToFormation(xi, formation);
  while (t.starters.length < FORMATIONS[formation].length) t.starters.push(-1);
  const m = state.managers[state.userManagerId];
  if (m) m.formation = formation;
}

// ---- AI ----------------------------------------------------------------------

/** AI instructions: favourites take the game on, underdogs sit deep. */
export function aiInstructions(state: GameState, clubId: number, own: Lineup, opp: Lineup, home: boolean): TeamInstructions {
  const a = teamStrength(state, own).avg;
  const b = teamStrength(state, opp).avg;
  const diff = a - b + (home ? 2 : -1);
  const mentality: Mentality = diff > 10 ? 'attacking' : diff > 4 ? 'positive' : diff > -4 ? 'balanced' : diff > -10 ? 'cautious' : 'defensive';
  // a little personality per club so not everyone plays the same
  const flavour = (clubId * 2654435761) >>> 0;
  return {
    mentality,
    pressing: PRESSING[flavour % 3],
    tempo: TEMPOS[(flavour >>> 3) % 3],
    passing: PASSING[(flavour >>> 6) % 3],
    line: diff < -5 ? 'deep' : LINES[(flavour >>> 9) % 3],
  };
}

// ---- editing the selection ----------------------------------------------------

/** A place in the selection: an XI slot, a bench spot, or a reserve (not in the squad) */
export type SelKey = { kind: 'slot'; i: number } | { kind: 'bench'; i: number } | { kind: 'reserve'; id: number };

function idAt(t: UserTactics, k: SelKey): number {
  if (k.kind === 'slot') return t.starters[k.i] ?? -1;
  if (k.kind === 'bench') return t.bench[k.i] ?? -1;
  return k.id;
}

function put(t: UserTactics, k: SelKey, id: number) {
  if (k.kind === 'slot') t.starters[k.i] = id;
  else if (k.kind === 'bench') {
    if (id < 0) t.bench.splice(k.i, 1);
    else if (k.i >= t.bench.length) t.bench.push(id);
    else t.bench[k.i] = id;
  }
}

/** Swap two places (XI <-> bench <-> reserves). Returns false if nothing changed. */
export function swapSelection(t: UserTactics, a: SelKey, b: SelKey): boolean {
  if (a.kind === 'reserve' && b.kind === 'reserve') return false;
  if (a.kind === 'reserve') return swapSelection(t, b, a);
  const ida = idAt(t, a);
  const idb = idAt(t, b);
  if (ida === idb) return false;
  if (b.kind === 'reserve') {
    // reserve comes in; the player at `a` drops out of the squad
    if (a.kind === 'bench' && a.i >= t.bench.length) {
      if (t.bench.length >= BENCH_SIZE) return false;
      t.bench.push(idb);
      return true;
    }
    put(t, a, idb);
    return true;
  }
  // bench slot past the end = empty bench place
  if (a.kind === 'bench' && a.i >= t.bench.length) { if (idb < 0) return false; put(t, b, -1); t.bench.push(idb); return true; }
  if (b.kind === 'bench' && b.i >= t.bench.length) { if (ida < 0) return false; put(t, a, -1); t.bench.push(ida); return true; }
  if (a.kind === 'slot' && b.kind === 'slot') { t.starters[a.i] = idb; t.starters[b.i] = ida; return true; }
  // slot <-> bench
  const slot = a.kind === 'slot' ? a : b;
  const bench = a.kind === 'slot' ? b : a;
  const sid = idAt(t, slot);
  const bid = idAt(t, bench);
  t.starters[slot.i] = bid;
  if (sid >= 0) t.bench[bench.i] = sid; else t.bench.splice(bench.i, 1);
  return true;
}

/** Take a player out of the XI/bench entirely. */
export function dropFromSelection(t: UserTactics, k: SelKey) {
  if (k.kind === 'slot') t.starters[k.i] = -1;
  else if (k.kind === 'bench') t.bench.splice(k.i, 1);
}
