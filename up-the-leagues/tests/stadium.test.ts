import { describe, expect, it } from 'vitest';
import {
  advanceBuilds, complianceIssues, grassrootsStadium, lockReason, openingHappiness, stadiumEffects, startBuild, upgradeOption,
} from '../src/game/stadium';

describe('stadium', () => {
  it('starts as a grassroots ground of about 300', () => {
    const s = grassrootsStadium('Wrenbrook FC');
    const e = stadiumEffects(s);
    expect(e.capacity).toBeGreaterThan(250);
    expect(e.capacity).toBeLessThan(350);
    expect(e.seated).toBe(0);
    expect(e.injuryMod).toBeGreaterThan(1); // muddy pitch
    expect(e.eveningGames).toBe(false);
    expect(s.name).toBe('Wrenbrook Recreation Ground');
  });

  it('builds take money and time, then add capacity', () => {
    const s = grassrootsStadium('Test FC');
    const before = stadiumEffects(s).capacity;
    const r = startBuild(s, 'south', 4, 100_000);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cost).toBe(6_000);
    // under construction: part of that side is closed
    expect(stadiumEffects(s).capacity).toBeLessThan(before);
    expect(advanceBuilds(s, 5)).toHaveLength(0);
    const done = advanceBuilds(s, 10);
    expect(done.map((b) => b.part)).toEqual(['south']);
    expect(s.levels.south).toBe(1);
    expect(stadiumEffects(s).capacity).toBeGreaterThan(before + 300);
    expect(s.log).toHaveLength(1);
  });

  it('refuses builds without money, beyond the job limit, or twice', () => {
    const s = grassrootsStadium('Test FC');
    expect(startBuild(s, 'pitch', 4, 1_000).ok).toBe(false);
    expect(startBuild(s, 'pitch', 4, 1e9).ok).toBe(true);
    expect(startBuild(s, 'pitch', 4, 1e9).ok).toBe(false);
    expect(startBuild(s, 'north', 4, 1e9).ok).toBe(true);
    expect(startBuild(s, 'east', 4, 1e9).ok).toBe(true);
    expect(startBuild(s, 'west', 4, 1e9).ok).toBe(false); // 3 at once max
  });

  it('corners need both neighbouring sides built up', () => {
    const s = grassrootsStadium('Test FC');
    expect(lockReason(s, 'corner_ne', 4)).toMatch(/first/);
    s.levels.north = 3;
    s.levels.east = 3;
    expect(lockReason(s, 'corner_ne', 4)).toBeNull();
    const cap = stadiumEffects(s).capacity;
    startBuild(s, 'corner_ne', 4, 1e9);
    advanceBuilds(s, 999);
    expect(stadiumEffects(s).capacity).toBeGreaterThan(cap);
  });

  it('big upgrades are only allowed in higher leagues', () => {
    const s = grassrootsStadium('Test FC');
    s.levels.north = 4;
    expect(lockReason(s, 'north', 4)).toMatch(/Division Two/);
    expect(lockReason(s, 'north', 2)).toBeNull();
  });

  it('top divisions demand all-seater stands and floodlights', () => {
    const s = grassrootsStadium('Test FC');
    expect(complianceIssues(s, 4)).toHaveLength(0);
    expect(complianceIssues(s, 0).join(' ')).toMatch(/All-seater/);
    for (const side of ['north', 'east', 'south', 'west'] as const) s.levels[side] = 4;
    s.levels.floodlights = 2;
    s.levels.pitch = 2;
    s.levels.changing = 1;
    expect(complianceIssues(s, 0)).toHaveLength(0);
  });

  it('upkeep grows with the ground', () => {
    const s = grassrootsStadium('Test FC');
    const small = stadiumEffects(s).upkeepWeekly;
    s.levels.north = 5;
    s.levels.floodlights = 2;
    expect(stadiumEffects(s).upkeepWeekly).toBeGreaterThan(small * 10);
  });

  it('upgrade options report gains; fans sour on big price rises', () => {
    const s = grassrootsStadium('Test FC');
    const o = upgradeOption(s, 'north', 4);
    expect(o.capacityGain).toBeGreaterThan(300);
    expect(o.incomeGain).toBeGreaterThan(0);
    expect(openingHappiness('north', 2, 0)).toBeGreaterThan(0);
    expect(openingHappiness('north', 2, 40)).toBeLessThan(0);
  });
});
