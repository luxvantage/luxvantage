import { touchRoster } from './roster';
import { TIERS } from './config';
import { playerValue, wageFor } from './economy';
import { personName } from './names';
import { POSITION_WEIGHTS, computeOverall, ratingFor } from './ratings';
import { clamp, type Rng } from './rng';
import { ROLE_OF } from './types';
import {
  ALL_ATTRS, GK_ATTRS, MENTAL_ATTRS, PHYSICAL_ATTRS,
  type AttrKey, type Attributes, type GameState, type Personality, type Player, type Position, type SeasonStats,
} from './types';

const RELATED: Record<Position, Position[]> = {
  GK: [],
  CB: ['CDM', 'LB', 'RB'],
  LB: ['RB', 'LM', 'CB'],
  RB: ['LB', 'RM', 'CB'],
  CDM: ['CM', 'CB'],
  CM: ['CDM', 'CAM'],
  LM: ['LW', 'RM', 'LB', 'CM'],
  RM: ['RW', 'LM', 'RB', 'CM'],
  CAM: ['CM', 'CF', 'LW', 'RW'],
  LW: ['LM', 'RW', 'CAM', 'ST'],
  RW: ['RM', 'LW', 'CAM', 'ST'],
  CF: ['ST', 'CAM'],
  ST: ['CF', 'LW', 'RW'],
};

const GK_USEFUL_OUTFIELD: AttrKey[] = ['positioning', 'decisions', 'composure', 'agility', 'leadership', 'strength'];

export const emptyStats = (): SeasonStats => ({
  apps: 0, subApps: 0, goals: 0, assists: 0, ratingSum: 0, rated: 0, motm: 0, yellows: 0, reds: 0, cleanSheets: 0, leagueGoals: 0,
});

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Generate attributes for a position that produce (approximately) the target overall. */
export function generateAttributes(rng: Rng, pos: Position, target: number, age: number): Attributes {
  const w = POSITION_WEIGHTS[pos];
  const a = {} as Attributes;
  for (const k of ALL_ATTRS) {
    const weight = w[k] ?? 0;
    let v: number;
    if (pos !== 'GK' && (GK_ATTRS as readonly string[]).includes(k)) {
      v = rng.int(4, 18);
    } else if (pos === 'GK' && !(GK_ATTRS as readonly string[]).includes(k) && !GK_USEFUL_OUTFIELD.includes(k)) {
      v = target * 0.5 + rng.normal(0, 7);
    } else if (weight > 0) {
      v = target + weight * 1.1 - 2 + rng.normal(0, 6);
    } else {
      v = target - 9 + rng.normal(0, 9);
    }
    if (k === 'leadership') v = 30 + (age - 17) * 1.6 + rng.normal(target * 0.25, 12);
    a[k] = v;
  }
  // age profile
  if (age <= 20) for (const k of MENTAL_ATTRS) a[k] -= (21 - age) * 1.5;
  if (age >= 30) {
    for (const k of PHYSICAL_ATTRS) a[k] -= (age - 29) * 2;
    for (const k of MENTAL_ATTRS) a[k] += 3;
  }
  // correct towards target
  for (let i = 0; i < 6; i++) {
    const delta = target - ratingFor(a, pos);
    if (Math.abs(delta) < 0.3) break;
    for (const k in w) a[k as AttrKey] = clamp(a[k as AttrKey] + delta, 1, 99);
  }
  for (const k of ALL_ATTRS) a[k] = round2(clamp(a[k], 1, 99));
  return a;
}

export interface PlayerGenOptions {
  position: Position;
  ovr: number;
  age: number;
  clubId: number | null;
  tier: number;
  season: number;
  potential?: number;
  youth?: boolean;
}

export function randomPersonality(rng: Rng): Personality {
  return rng.weighted<Personality>(['professional', 'lazy', 'ambitious', 'loyal'], [3, 2, 3, 2]);
}

export function generatePotential(rng: Rng, ovr: number, age: number): number {
  let pot: number;
  if (age <= 23) pot = ovr + Math.max(0, rng.normal((24 - age) * 2.0, 6));
  else if (age <= 27) pot = ovr + Math.abs(rng.normal(0, 2.5));
  else pot = ovr;
  return Math.round(clamp(pot, ovr, 99));
}

export function generatePlayer(state: GameState, rng: Rng, o: PlayerGenOptions): Player {
  const target = clamp(o.ovr, 10, 97);
  const attrs = generateAttributes(rng, o.position, target, o.age);
  const ovr = computeOverall(attrs, o.position);
  const secondary: Position[] = [];
  for (const r of RELATED[o.position]) {
    if (secondary.length < 2 && rng.chance(0.35) && ratingFor(attrs, r) >= ovr - 10) secondary.push(r);
  }
  const { first, last } = personName(rng);
  const potential = o.potential !== undefined ? Math.max(ovr, Math.round(o.potential)) : generatePotential(rng, ovr, o.age);
  const id = state.nextIds.player++;
  const wage = wageFor(ovr, o.tier);
  const p: Player = {
    id,
    first,
    last,
    born: o.season - o.age,
    clubId: o.clubId,
    position: o.position,
    secondary,
    attrs,
    ovr,
    potential,
    personality: randomPersonality(rng),
    morale: rng.int(55, 75),
    fitness: 100,
    sharpness: rng.int(60, 85),
    injuryProneness: clamp(Math.round(rng.normal(40, 18)), 1, 100),
    injury: null,
    suspension: 0,
    yellowAccum: 0,
    contract: o.clubId === null ? null : {
      wage: o.youth ? Math.max(30, Math.round(wage * 0.3)) : wage,
      expires: o.season + (o.youth ? rng.int(1, 3) : rng.int(0, o.age >= 33 ? 1 : o.age >= 30 ? 2 : 4)),
      releaseClause: rng.chance(0.15) ? null : null,
      appBonus: Math.round(wage * 0.1),
      goalBonus: ['ST', 'AM', 'W'].includes(ROLE_OF[o.position]) ? Math.round(wage * 0.2) : 0,
    },
    squadNumber: 0,
    youth: !!o.youth,
    stats: emptyStats(),
    career: [],
    value: 0,
    form: [],
  };
  p.value = playerValue(p, o.season);
  state.players[id] = p;
  touchRoster();
  return p;
}

/** Overall to target for squad slot `rank` (0 = best at that position) of a club with given quality offset. */
export function squadTarget(rng: Rng, tier: number, quality: number, rank: number): number {
  const mean = TIERS[tier].ratingMean + quality;
  const rankOffset = [3, 0.5, -3.5, -6.5, -9][Math.min(rank, 4)];
  return mean + rankOffset + rng.normal(0, 3);
}
