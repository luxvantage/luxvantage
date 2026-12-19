import { describe, expect, it } from 'vitest';
import { simulateQuick } from '../src/game/quicksim';
import { Rng } from '../src/game/rng';
import { getLineup } from '../src/game/season';
import { createWorld } from '../src/game/world';
import type { Fixture } from '../src/game/types';

describe('quick match simulation', () => {
  const state = createWorld({ seed: 11 });
  const rng = new Rng(state);
  const strong = state.leagues[0].clubIds[0];
  const weak = state.leagues[4].clubIds[19];
  const midA = state.leagues[2].clubIds[8];
  const midB = state.leagues[2].clubIds[9];
  const fx = (home: number, away: number, neutral = false): Fixture => ({ id: 0, comp: 'league', tier: 0, round: 1, day: 0, home, away, neutral });

  const run = (home: number, away: number, n: number, neutral = false) => {
    let hw = 0, d = 0, aw = 0, goals = 0;
    for (let i = 0; i < n; i++) {
      const { result } = simulateQuick(state, rng, fx(home, away, neutral), getLineup(state, home), getLineup(state, away), false);
      goals += result.hg + result.ag;
      if (result.hg > result.ag) hw++; else if (result.hg < result.ag) aw++; else d++;
      expect(result.goals).toHaveLength(result.hg + result.ag);
    }
    return { hw: hw / n, d: d / n, aw: aw / n, goals: goals / n };
  };

  it('lets a top-flight giant beat a bottom-tier side almost always', () => {
    const r = run(weak, strong, 200);
    expect(r.aw).toBeGreaterThan(0.9);
  });

  it('produces realistic scorelines between similar teams', () => {
    const r = run(midA, midB, 600);
    expect(r.goals).toBeGreaterThan(2.1);
    expect(r.goals).toBeLessThan(3.3);
    expect(r.d).toBeGreaterThan(0.15);
    expect(r.d).toBeLessThan(0.38);
  });

  it('gives the home side an advantage', () => {
    const home = run(midA, midB, 600);
    const neutral = run(midA, midB, 600, true);
    expect(home.hw).toBeGreaterThan(neutral.hw);
  });

  it('settles knockout ties with extra time or penalties', () => {
    for (let i = 0; i < 100; i++) {
      const { result } = simulateQuick(state, rng, fx(midA, midB), getLineup(state, midA), getLineup(state, midB), true);
      if (result.hg === result.ag) expect(result.pens).toBeDefined();
      if (result.pens) expect(result.pens.h).not.toBe(result.pens.a);
    }
  });
});
