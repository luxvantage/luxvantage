import { staffEffects } from './staff';
import { POSITION_WEIGHTS, computeOverall } from './ratings';
import { clamp, type Rng } from './rng';
import { ALL_ATTRS, GK_ATTRS, MENTAL_ATTRS, PHYSICAL_ATTRS, type AttrKey, type GameState, type Player } from './types';

const PERSONALITY_GROWTH = { professional: 1.2, ambitious: 1.12, loyal: 1.0, lazy: 0.72 };
const PERSONALITY_DECLINE = { professional: 0.8, ambitious: 0.95, loyal: 1.0, lazy: 1.2 };

/** Yearly overall gain for a young player with plenty of headroom. */
export function yearlyGrowth(age: number): number {
  if (age <= 18) return 5;
  if (age <= 20) return 4.2;
  if (age <= 22) return 3.1;
  if (age <= 24) return 1.9;
  if (age <= 26) return 1.0;
  if (age <= 28) return 0.4;
  return 0;
}

/** Yearly overall loss for an ageing player. */
export function yearlyDecline(age: number, isGK: boolean): number {
  const a = isGK ? age - 2 : age;
  if (a < 30) return 0;
  if (a <= 31) return 1.7;
  if (a <= 33) return 2.8;
  if (a <= 35) return 4;
  return 6;
}

export interface DevContext {
  /** 1-10 training facility level */
  training: number;
  /** 1-100 coaching quality (stage 5 staff) */
  coaching: number;
  /** 0-1 share of the club's matches the player has featured in */
  playingTime: number;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Apply `months` worth of development/decline. Returns the overall change. */
export function developPlayer(p: Player, age: number, ctx: DevContext, rng: Rng, months = 1): number {
  const before = p.ovr;
  const isGK = p.position === 'GK';
  const gap = p.potential - p.ovr;
  const grow = yearlyGrowth(age);
  if (grow > 0 && gap > 0) {
    const facility = 0.8 + ctx.training * 0.04; // 0.84 .. 1.2
    const coaching = 0.85 + ctx.coaching / 333; // 0.85 .. 1.15
    const playing = 0.65 + 0.6 * clamp(ctx.playingTime, 0, 1); // 0.65 .. 1.25
    const gapFactor = clamp(gap / 10, 0.25, 1.3);
    const d = (grow / 12) * months * facility * coaching * playing * gapFactor * PERSONALITY_GROWTH[p.personality] * (0.6 + rng.next() * 0.8);
    const w = POSITION_WEIGHTS[p.position];
    for (const k of ALL_ATTRS) {
      const weight = w[k] ?? 0;
      if (!isGK && (GK_ATTRS as readonly string[]).includes(k)) continue;
      let inc = weight > 0 ? d * (0.6 + rng.next() * 0.8) : d * 0.35 * rng.next();
      if (MENTAL_ATTRS.includes(k)) inc += d * 0.2;
      p.attrs[k] = round2(clamp(p.attrs[k] + inc, 1, 99));
    }
    p.ovr = computeOverall(p.attrs, p.position);
    if (p.ovr > p.potential) {
      const over = p.ovr - p.potential;
      for (const k in w) p.attrs[k as AttrKey] = round2(clamp(p.attrs[k as AttrKey] - over, 1, 99));
      p.ovr = computeOverall(p.attrs, p.position);
    }
  }
  const dec = yearlyDecline(age, isGK);
  if (dec > 0) {
    const d = (dec / 12) * months * PERSONALITY_DECLINE[p.personality] * (0.6 + rng.next() * 0.8);
    for (const k of ALL_ATTRS) {
      if (!isGK && (GK_ATTRS as readonly string[]).includes(k)) continue;
      let dd: number;
      if (PHYSICAL_ATTRS.includes(k)) dd = -d * 2.3;
      else if (MENTAL_ATTRS.includes(k)) dd = d * 0.15;
      else dd = -d * 0.55;
      p.attrs[k] = round2(clamp(p.attrs[k] + dd * (0.7 + rng.next() * 0.6), 1, 99));
    }
    p.ovr = computeOverall(p.attrs, p.position);
    p.potential = Math.min(p.potential, Math.max(p.ovr, p.potential - 1));
  }
  return p.ovr - before;
}

/** Monthly development for every player in the world. */
export function monthlyDevelopment(state: GameState, rng: Rng, leagueMatchesPlayed: number) {
  const monthFrac = state.day / 365;
  for (const id in state.players) {
    const p = state.players[id];
    const age = state.season - p.born + monthFrac;
    const club = p.clubId !== null ? state.clubs[p.clubId] : null;
    const featured = p.stats.apps + p.stats.subApps * 0.4;
    const playingTime = p.youth
      ? (p.ystats && leagueMatchesPlayed >= 3 ? 0.35 + 0.45 * Math.min(1, p.ystats.apps / leagueMatchesPlayed) : 0.6)
      : leagueMatchesPlayed > 0 ? featured / leagueMatchesPlayed : 0.6;
    developPlayer(p, age, {
      training: club ? club.facilities.training : 2,
      coaching: club ? staffEffects(state, club.id).coaching : 30,
      playingTime: leagueMatchesPlayed < 3 && !p.youth ? 0.6 : playingTime,
    }, rng);
  }
}
