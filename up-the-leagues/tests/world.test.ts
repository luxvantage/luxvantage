import { describe, expect, it } from 'vitest';
import { CLUBS_PER_TIER, MIN_SQUAD, TIER_COUNT } from '../src/game/config';
import { computeOverall, ratingFor } from '../src/game/ratings';
import { generateAttributes } from '../src/game/playerGen';
import { Rng } from '../src/game/rng';
import { clubPlayers } from '../src/game/squad';
import { ALL_ATTRS } from '../src/game/types';
import { createWorld } from '../src/game/world';

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

describe('world generation', () => {
  const state = createWorld({ seed: 99 });

  it('creates 5 tiers of 20 clubs with unique names', () => {
    expect(state.clubs).toHaveLength(TIER_COUNT * CLUBS_PER_TIER);
    for (const l of state.leagues) expect(l.clubIds).toHaveLength(CLUBS_PER_TIER);
    expect(new Set(state.clubs.map((c) => c.name)).size).toBe(state.clubs.length);
    expect(new Set(state.clubs.map((c) => c.short)).size).toBe(state.clubs.length);
  });

  it('gives every club a manager, stadium, crest and a full squad', () => {
    for (const c of state.clubs) {
      expect(state.managers[c.managerId]?.clubId).toBe(c.id);
      expect(c.stadium.capacity).toBeGreaterThan(1000);
      expect(c.crest.initials.length).toBeGreaterThan(0);
      const squad = clubPlayers(state, c.id);
      expect(squad.length).toBeGreaterThanOrEqual(MIN_SQUAD);
      expect(squad.filter((p) => p.position === 'GK').length).toBeGreaterThanOrEqual(2);
    }
  });

  it('keeps every attribute within 1-100 and overall consistent', () => {
    for (const p of Object.values(state.players)) {
      for (const k of ALL_ATTRS) {
        expect(p.attrs[k]).toBeGreaterThanOrEqual(1);
        expect(p.attrs[k]).toBeLessThanOrEqual(100);
      }
      expect(p.ovr).toBe(computeOverall(p.attrs, p.position));
      expect(p.potential).toBeGreaterThanOrEqual(p.ovr);
    }
  });

  it('matches the rating ranges by tier', () => {
    const byTier = (t: number) => Object.values(state.players).filter((p) => p.clubId !== null && !p.youth && state.clubs[p.clubId].tier === t).map((p) => p.ovr);
    const top = byTier(0);
    const bottom = byTier(TIER_COUNT - 1);
    expect(median(top)).toBeGreaterThanOrEqual(68);
    expect(median(top)).toBeLessThanOrEqual(80);
    expect(median(bottom)).toBeGreaterThanOrEqual(38);
    expect(median(bottom)).toBeLessThanOrEqual(52);
    // mostly 35-55 in the bottom tier, mostly 65-85 at the top
    expect(bottom.filter((r) => r >= 33 && r <= 57).length / bottom.length).toBeGreaterThan(0.75);
    expect(top.filter((r) => r >= 63 && r <= 87).length / top.length).toBeGreaterThan(0.75);
    for (let t = 1; t < TIER_COUNT; t++) expect(median(byTier(t))).toBeLessThan(median(byTier(t - 1)));
  });
});

describe('position-weighted overall', () => {
  it('weights finishing and pace for strikers, defending for centre-backs', () => {
    const rng = Rng.fromSeed(5);
    const a = generateAttributes(rng, 'ST', 70, 25);
    const sharper = { ...a, finishing: Math.min(99, a.finishing + 20) };
    expect(ratingFor(sharper, 'ST') - ratingFor(a, 'ST')).toBeGreaterThan(ratingFor(sharper, 'CB') - ratingFor(a, 'CB'));
    const tougher = { ...a, tackling: Math.min(99, a.tackling + 20), marking: Math.min(99, a.marking + 20) };
    expect(ratingFor(tougher, 'CB') - ratingFor(a, 'CB')).toBeGreaterThan(ratingFor(tougher, 'ST') - ratingFor(a, 'ST'));
  });

  it('generates attributes that hit the requested overall', () => {
    const rng = Rng.fromSeed(7);
    for (const pos of ['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'W', 'ST'] as const) {
      for (const target of [40, 60, 80]) {
        const ovr = computeOverall(generateAttributes(rng, pos, target, 26), pos);
        expect(Math.abs(ovr - target)).toBeLessThanOrEqual(2);
      }
    }
  });
});
