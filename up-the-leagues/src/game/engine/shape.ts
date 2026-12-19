// Where each player wants to be, given his formation slot and where the ball is.
// Shared by the match engine (to pick pass targets and defenders) and the 2D
// viewer (to move the dots), so what you see is what was simulated.

import type { FormationSlot } from '../formations';

export const PITCH_L = 105;
export const PITCH_W = 68;

export interface Vec { x: number; y: number }

export interface ShapeOpts {
  inPossession: boolean;
  /** -2..2 */
  mentality: number;
  /** -1..1 */
  line: number;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** progress of the ball for a team: 0 = own goal line, 105 = opponent's */
export const progress = (team: 0 | 1, x: number) => (team === 0 ? x : PITCH_L - x);
export const fromProgress = (team: 0 | 1, p: number) => (team === 0 ? p : PITCH_L - p);
export const goalOf = (attacking: 0 | 1): Vec => ({ x: attacking === 0 ? PITCH_L : 0, y: PITCH_W / 2 });

/** Target position of a slot (team 0 attacks towards x = 105). */
export function slotTarget(slot: FormationSlot, team: 0 | 1, ball: Vec, o: ShapeOpts): Vec {
  const prog = progress(team, ball.x);
  let depth: number;
  if (slot.pos === 'GK') {
    depth = clamp(5 + (prog - 35) * 0.1, 2.5, 17);
  } else {
    const base = o.inPossession ? 10 + slot.y * 0.66 : 7 + slot.y * 0.5;
    const follow = o.inPossession ? 0.5 : 0.45;
    depth = base + (prog - 52) * follow + o.mentality * (o.inPossession ? 2.2 : 1) + (o.inPossession ? 0 : o.line * 4.5);
    // defending: the back line drops to protect the goal when the ball gets close
    if (!o.inPossession) depth = Math.min(depth, Math.max(prog - 2, 9 + slot.y * 0.12));
    depth = clamp(depth, 4, 100);
  }
  // team 1 is mirrored so its left side plays on its own left
  const sx = (team === 0 ? slot.x : 100 - slot.x) / 100 * PITCH_W;
  const width = o.inPossession ? 1.06 : 0.78;
  let y = PITCH_W / 2 + (sx - PITCH_W / 2) * width;
  y += (ball.y - PITCH_W / 2) * (o.inPossession ? 0.16 : 0.34);
  if (slot.pos === 'GK') y = PITCH_W / 2 + (ball.y - PITCH_W / 2) * 0.12;
  return { x: team === 0 ? depth : PITCH_L - depth, y: clamp(y, 2, PITCH_W - 2) };
}

export const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);
