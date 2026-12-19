import type { GameState, Player } from './types';

/** Weekly wage a player of a given overall would expect, at a club in this tier. */
export function wageFor(ovr: number, tier: number): number {
  const base = 25 * Math.exp(0.13 * (ovr - 30));
  const tierMult = [1.25, 1.0, 0.85, 0.75, 0.7][tier] ?? 1;
  return roundMoney(base * tierMult);
}

export function ageValueFactor(age: number): number {
  if (age <= 18) return 1.25;
  if (age <= 21) return 1.35;
  if (age <= 24) return 1.25;
  if (age <= 27) return 1.1;
  if (age <= 29) return 0.9;
  if (age <= 31) return 0.65;
  if (age <= 33) return 0.4;
  return 0.2;
}

export function playerValue(p: Player, season: number): number {
  const age = season - p.born;
  // young players are valued partly on (perceived) potential
  const effective = age <= 23 ? p.ovr + (Math.max(0, p.potential - p.ovr) * (24 - age)) / 14 : p.ovr;
  let v = 1200 * Math.exp(0.17 * (effective - 30)) * ageValueFactor(age);
  if (p.contract) {
    const yrs = p.contract.expires - season;
    if (yrs <= 0) v *= 0.5;
    else if (yrs === 1) v *= 0.8;
  }
  if (p.injury && p.injury.days > 60) v *= 0.8;
  return roundMoney(v);
}

export function roundMoney(v: number): number {
  if (v < 1000) return Math.round(v / 5) * 5;
  if (v < 100_000) return Math.round(v / 100) * 100;
  if (v < 1_000_000) return Math.round(v / 1000) * 1000;
  return Math.round(v / 10_000) * 10_000;
}

export function formatMoney(v: number): string {
  const neg = v < 0;
  const a = Math.abs(v);
  let s: string;
  if (a >= 1_000_000_000) s = `£${(a / 1_000_000_000).toFixed(2)}bn`;
  else if (a >= 1_000_000) s = `£${(a / 1_000_000).toFixed(a >= 10_000_000 ? 1 : 2)}m`;
  else if (a >= 1000) s = `£${(a / 1000).toFixed(a >= 100_000 ? 0 : 1)}k`;
  else s = `£${Math.round(a)}`;
  return neg ? `-${s}` : s;
}

export function refreshValues(state: GameState) {
  for (const id in state.players) {
    const p = state.players[id];
    p.value = playerValue(p, state.season);
  }
}
