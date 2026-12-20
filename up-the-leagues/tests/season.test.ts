import { describe, expect, it } from 'vitest';
import { CLUBS_PER_TIER, MATCHDAYS, TIER_COUNT } from '../src/game/config';
import { doubleRoundRobin } from '../src/game/fixtures';
import { Rng } from '../src/game/rng';
import { buildTable } from '../src/game/table';
import type { Fixture } from '../src/game/types';
import { makeGame, playFullSeason, playToSeasonEnd } from './helpers';

describe('fixtures', () => {
  it('builds a double round robin with 38 rounds', () => {
    const ids = Array.from({ length: 20 }, (_, i) => i);
    const rounds = doubleRoundRobin(Rng.fromSeed(3), ids);
    expect(rounds).toHaveLength(MATCHDAYS);
    for (const r of rounds) {
      expect(r).toHaveLength(10);
      expect(new Set(r.flat()).size).toBe(20); // nobody plays twice in a round
    }
    const pairs = new Map<string, number>();
    const home = new Map<number, number>();
    for (const [h, a] of rounds.flat()) {
      pairs.set(`${h}-${a}`, (pairs.get(`${h}-${a}`) ?? 0) + 1);
      home.set(h, (home.get(h) ?? 0) + 1);
    }
    expect(pairs.size).toBe(380); // every ordered pair exactly once
    for (const id of ids) expect(home.get(id)).toBe(19);
  });
});

describe('league table', () => {
  it('sorts by points, goal difference then goals scored', () => {
    const f = (id: number, home: number, away: number, hg: number, ag: number): Fixture => ({
      id, comp: 'league', tier: 0, round: 1, day: 1, home, away,
      result: { hg, ag, goals: [], cards: [], injuries: [] },
    });
    const rows = buildTable([1, 2, 3], [f(1, 1, 2, 3, 0), f(2, 2, 3, 1, 1), f(3, 3, 1, 2, 2)], (id) => `C${id}`);
    expect(rows.map((r) => r.clubId)).toEqual([1, 3, 2]);
    expect(rows[0]).toMatchObject({ p: 2, w: 1, d: 1, pts: 4, gf: 5, ga: 2 });
  });
});

describe('a full season', () => {
  const state = makeGame(2024);
  const season = state.season;
  playToSeasonEnd(state);
  const summary = state.history[0];

  it('plays every league match', () => {
    const league = state.fixtures.filter((f) => f.comp === 'league');
    expect(league).toHaveLength(TIER_COUNT * 380);
    expect(league.every((f) => f.result)).toBe(true);
    for (const t of summary.tables) for (const r of t.rows) expect(r.p).toBe(MATCHDAYS);
  });

  it('promotes 3 and relegates 3 between every pair of tiers', () => {
    for (let tier = 1; tier < TIER_COUNT; tier++) {
      const up = summary.promoted.find((p) => p.tier === tier)!;
      expect(up.clubIds).toHaveLength(3);
      const table = summary.tables[tier].rows.map((r) => r.clubId);
      expect(up.clubIds.slice(0, 2)).toEqual(table.slice(0, 2));
      // play-off winner came from 3rd-6th
      expect(table.slice(2, 6)).toContain(up.clubIds[2]);
      for (const id of up.clubIds) expect(state.clubs[id].tier).toBe(tier - 1);
    }
    for (let tier = 0; tier < TIER_COUNT - 1; tier++) {
      const down = summary.relegated.find((p) => p.tier === tier)!;
      expect(down.clubIds).toEqual(summary.tables[tier].rows.slice(-3).map((r) => r.clubId));
      for (const id of down.clubIds) expect(state.clubs[id].tier).toBe(tier + 1);
    }
    for (const l of state.leagues) expect(l.clubIds).toHaveLength(CLUBS_PER_TIER);
  });

  it('completes the cup with one winner', () => {
    expect(state.cup.winner).not.toBeNull();
    const final = state.fixtures.filter((f) => f.comp === 'cup' && f.round === 6);
    expect(final).toHaveLength(1);
    expect(state.fixtures.filter((f) => f.comp === 'cup' && f.round === 0)).toHaveLength(36);
    expect(state.fixtures.filter((f) => f.comp === 'cup' && f.round === 1)).toHaveLength(32);
  });

  it('records history for every club and rolls over to a new season', () => {
    for (const c of state.clubs) expect(c.history).toHaveLength(1);
    playFullSeason(state);
    expect(state.season).toBe(season + 1);
    expect(state.day).toBe(0);
    expect(state.fixtures.filter((f) => f.comp === 'league')).toHaveLength(TIER_COUNT * 380);
    expect(state.fixtures.every((f) => !f.result)).toBe(true);
  });

  it('survives a structured clone (what IndexedDB stores)', () => {
    const copy = structuredClone(state);
    expect(copy.clubs.length).toBe(state.clubs.length);
    expect(Object.keys(copy.players).length).toBe(Object.keys(state.players).length);
    expect(JSON.parse(JSON.stringify(state)).season).toBe(state.season);
  });
});

describe('determinism', () => {
  it('gives identical results from the same seed', { timeout: 20000 }, () => {
    const a = makeGame(77);
    const b = makeGame(77);
    playToSeasonEnd(a);
    playToSeasonEnd(b);
    expect(a.history[0].tables[0].rows.map((r) => r.pts)).toEqual(b.history[0].tables[0].rows.map((r) => r.pts));
  });
});
