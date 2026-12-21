import { clamp } from './rng';
import { ROLE_OF, type AttrKey, type Attributes, type Player, type Position } from './types';

// Relative attribute weights per position. Overall = weighted mean of attributes.
const FULLBACK = { tackling: 4, pace: 4, marking: 3, positioning: 3, acceleration: 3, stamina: 3, crossing: 3, workRate: 2, passing: 1, dribbling: 1, decisions: 1, agility: 1 };
const WIDE_MID = { crossing: 5, stamina: 4, workRate: 3, passing: 3, pace: 3, dribbling: 3, acceleration: 2, firstTouch: 2, tackling: 1, decisions: 1, vision: 1, positioning: 1 };
const WINGER = { dribbling: 5, pace: 4, acceleration: 4, crossing: 4, firstTouch: 3, agility: 3, passing: 2, vision: 2, finishing: 2, stamina: 2, longShots: 1, workRate: 1, decisions: 1, composure: 1 };
export const POSITION_WEIGHTS: Record<Position, Partial<Record<AttrKey, number>>> = {
  GK: { reflexes: 5, handling: 4, diving: 4, oneOnOnes: 3, positioning: 3, kicking: 2, decisions: 2, composure: 2, agility: 2 },
  CB: { tackling: 5, marking: 5, positioning: 5, heading: 4, strength: 4, decisions: 2, composure: 2, pace: 2, passing: 1, leadership: 1, acceleration: 1 },
  LB: FULLBACK, RB: FULLBACK,
  CDM: { tackling: 5, positioning: 5, marking: 3, decisions: 3, passing: 3, workRate: 3, strength: 3, stamina: 2, composure: 2, heading: 1, firstTouch: 1 },
  CM: { passing: 5, decisions: 4, vision: 3, firstTouch: 3, stamina: 3, workRate: 3, tackling: 2, positioning: 2, composure: 2, longShots: 1, dribbling: 1, strength: 1 },
  LM: WIDE_MID, RM: WIDE_MID,
  CAM: { vision: 5, passing: 4, firstTouch: 4, dribbling: 4, decisions: 3, composure: 3, longShots: 3, finishing: 2, agility: 2, acceleration: 1 },
  LW: WINGER, RW: WINGER,
  CF: { firstTouch: 5, finishing: 4, passing: 4, vision: 4, composure: 3, dribbling: 3, decisions: 3, strength: 2, agility: 2, longShots: 2, acceleration: 1, pace: 1 },
  ST: { finishing: 5, pace: 4, acceleration: 4, composure: 3, firstTouch: 3, positioning: 3, dribbling: 2, heading: 2, strength: 2, decisions: 2, longShots: 1, agility: 1, passing: 1, vision: 1 },
};

const WEIGHT_TOTALS = Object.fromEntries(
  Object.entries(POSITION_WEIGHTS).map(([pos, w]) => [pos, Object.values(w).reduce((a, b) => a + (b ?? 0), 0)]),
) as Record<Position, number>;

/** Raw positional rating from attributes only (no familiarity penalty). */
export function ratingFor(attrs: Attributes, pos: Position): number {
  const w = POSITION_WEIGHTS[pos];
  let sum = 0;
  for (const k in w) sum += attrs[k as AttrKey] * (w[k as AttrKey] ?? 0);
  return sum / WEIGHT_TOTALS[pos];
}

export function computeOverall(attrs: Attributes, pos: Position): number {
  return clamp(Math.round(ratingFor(attrs, pos)), 1, 100);
}

export type Familiarity = 'natural' | 'comfortable' | 'unfamiliar';

export function familiarity(p: Player, pos: Position): Familiarity {
  if (p.position === pos) return 'natural';
  if (p.secondary.includes(pos)) return 'comfortable';
  if (ROLE_OF[p.position] === ROLE_OF[pos]) return 'comfortable'; // same role: other flank, other striker role
  return 'unfamiliar';
}

/** Effective rating of a player in a given position, including familiarity penalty. */
export function ratingAt(p: Player, pos: Position): number {
  const base = ratingFor(p.attrs, pos);
  const fam = familiarity(p, pos);
  if (fam === 'natural') return base;
  if (fam === 'comfortable') return base - 2;
  if (pos === 'GK' || p.position === 'GK') return base - 25;
  return base - 8;
}

export function attrBand(v: number): 'red' | 'orange' | 'yellow' | 'green' | 'gold' {
  if (v >= 90) return 'gold';
  if (v >= 75) return 'green';
  if (v >= 60) return 'yellow';
  if (v >= 40) return 'orange';
  return 'red';
}

export const ATTR_LABELS: Record<AttrKey, string> = {
  finishing: 'Finishing', longShots: 'Long shots', passing: 'Passing', crossing: 'Crossing',
  dribbling: 'Dribbling', firstTouch: 'First touch', tackling: 'Tackling', marking: 'Marking',
  heading: 'Heading', positioning: 'Positioning', pace: 'Pace', acceleration: 'Acceleration',
  stamina: 'Stamina', strength: 'Strength', agility: 'Agility', vision: 'Vision',
  composure: 'Composure', decisions: 'Decisions', workRate: 'Work rate', leadership: 'Leadership',
  reflexes: 'Reflexes', handling: 'Handling', diving: 'Diving', kicking: 'Kicking', oneOnOnes: 'One-on-ones',
};

export const ATTR_GROUPS: { name: string; attrs: AttrKey[] }[] = [
  { name: 'Attacking', attrs: ['finishing', 'longShots', 'dribbling', 'firstTouch', 'crossing', 'passing'] },
  { name: 'Defending', attrs: ['tackling', 'marking', 'heading', 'positioning'] },
  { name: 'Physical', attrs: ['pace', 'acceleration', 'stamina', 'strength', 'agility'] },
  { name: 'Mental', attrs: ['vision', 'composure', 'decisions', 'workRate', 'leadership'] },
];
export const GK_GROUP = { name: 'Goalkeeping', attrs: ['reflexes', 'handling', 'diving', 'kicking', 'oneOnOnes'] as AttrKey[] };
