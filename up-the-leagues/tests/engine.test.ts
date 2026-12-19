import { describe, expect, it } from 'vitest';
import { createMatchEngine } from '../src/game/engine/setup';
import { MatchEngine } from '../src/game/engine/engine';
import { advance, getLineup, processDay, userFixtureToday } from '../src/game/season';
import { MAX_SUBS, ensureUserTactics, DEFAULT_INSTRUCTIONS, bestSetPieces } from '../src/game/tactics';
import type { Fixture, GameState } from '../src/game/types';
import { newGame } from '../src/game/world';

const fx = (id: number, home: number, away: number, comp: Fixture['comp'] = 'league'): Fixture => ({ id, comp, tier: 0, round: 1, day: 0, home, away });

function engineFor(state: GameState, home: number, away: number, seed: number, knockout = false, instr = DEFAULT_INSTRUCTIONS) {
  const setup = (clubId: number) => {
    const lineup = getLineup(state, clubId);
    return { clubId, name: state.clubs[clubId].name, lineup, instructions: instr, setPieces: bestSetPieces(lineup.starters.map((id) => state.players[id])) };
  };
  return new MatchEngine(state, { home: setup(home), away: setup(away), knockout, seed });
}

describe('event match engine', () => {
  const state = newGame({ seed: 21, managerName: 'Test' });
  const strong = state.leagues[0].clubIds[0];
  const weak = state.leagues[4].clubIds[19];
  const midA = state.leagues[2].clubIds[5];
  const midB = state.leagues[2].clubIds[6];

  it('produces realistic averages', () => {
    let goals = 0, shots = 0, hw = 0;
    const n = 120;
    for (let i = 0; i < n; i++) {
      const e = engineFor(state, i % 2 ? midA : midB, i % 2 ? midB : midA, 1000 + i);
      e.simulateToEnd();
      const r = e.result().result;
      goals += r.hg + r.ag;
      shots += r.stats!.h.shots + r.stats!.a.shots;
      if (r.hg > r.ag) hw++;
      expect(r.goals).toHaveLength(r.hg + r.ag);
      expect(r.stats!.h.possession + r.stats!.a.possession).toBeGreaterThanOrEqual(99);
    }
    expect(goals / n).toBeGreaterThan(1.8);
    expect(goals / n).toBeLessThan(3.6);
    expect(shots / n).toBeGreaterThan(16);
    expect(shots / n).toBeLessThan(34);
    expect(hw / n).toBeGreaterThan(0.3);
  });

  it('lets a giant beat a bottom-tier side almost always', () => {
    let wins = 0;
    for (let i = 0; i < 40; i++) {
      const e = engineFor(state, weak, strong, 50 + i);
      e.simulateToEnd();
      const r = e.result().result;
      if (r.ag > r.hg) wins++;
    }
    expect(wins).toBeGreaterThan(34);
  });

  it('is deterministic for a seed', () => {
    const a = engineFor(state, midA, midB, 7); a.simulateToEnd();
    const b = engineFor(state, midA, midB, 7); b.simulateToEnd();
    expect(a.result().result).toEqual(b.result().result);
    expect(a.events.map((e) => e.text)).toEqual(b.events.map((e) => e.text));
  });

  it('chains have increasing time and full time ends the match', () => {
    const e = engineFor(state, midA, midB, 99);
    let last = -1;
    let c;
    while ((c = e.step())) {
      for (const a of c.actions) {
        expect(Number.isFinite(a.t)).toBe(true);
        expect(a.t).toBeGreaterThanOrEqual(last - 0.001);
        last = a.t;
      }
    }
    expect(e.finished).toBe(true);
    expect(e.clockSec).toBeGreaterThan(90 * 60);
    expect(e.step()).toBeNull();
  });

  it('settles knockout draws with extra time or penalties', () => {
    let decided = 0;
    for (let i = 0; i < 30; i++) {
      const e = engineFor(state, midA, midB, 300 + i, true);
      e.simulateToEnd();
      const r = e.result().result;
      if (r.hg !== r.ag || (r.pens && r.pens.h !== r.pens.a)) decided++;
    }
    expect(decided).toBe(30);
  });

  it('limits substitutions to five', () => {
    const e = engineFor(state, midA, midB, 5);
    e.step();
    const T = e.teams[0];
    let made = 0;
    for (let i = 0; i < 7; i++) {
      const off = T.onPitch[1 + i];
      const on = T.bench[0];
      if (off && on !== undefined && e.substitute(0, off.pid, on)) made++;
    }
    expect(made).toBe(MAX_SUBS);
    expect(e.canSub(0)).toBe(false);
    e.simulateToEnd();
    expect(e.result().result.subs!.filter((s) => s.clubId === midA)).toHaveLength(MAX_SUBS);
  });

  it('attacking mentality creates more shots than defensive', () => {
    let att = 0, def = 0;
    for (let i = 0; i < 40; i++) {
      const a = engineFor(state, midA, midB, 600 + i, false, { ...DEFAULT_INSTRUCTIONS, mentality: 'attacking' }); a.simulateToEnd();
      const d = engineFor(state, midA, midB, 600 + i, false, { ...DEFAULT_INSTRUCTIONS, mentality: 'defensive' }); d.simulateToEnd();
      att += a.result().result.stats!.h.shots;
      def += d.result().result.stats!.h.shots;
    }
    expect(att).toBeGreaterThan(def);
  });

  it('formation changes keep eleven players in valid slots', () => {
    const e = engineFor(state, midA, midB, 8);
    e.step();
    e.setFormation(0, '3-5-2');
    expect(e.teams[0].onPitch).toHaveLength(11);
    expect(new Set(e.teams[0].onPitch.map((o) => o.slotIndex)).size).toBe(11);
    expect(e.teams[0].onPitch.filter((o) => o.slot.pos === 'GK')).toHaveLength(1);
    e.simulateToEnd();
    expect(e.finished).toBe(true);
  });

  it('feeds a watched result into processDay', () => {
    const s = newGame({ seed: 5, managerName: 'Test' });
    ensureUserTactics(s);
    let f: Fixture | undefined;
    for (let i = 0; i < 60 && !f; i++) { advance(s); f = userFixtureToday(s); }
    expect(f).toBeDefined();
    const e = createMatchEngine(s, f!);
    e.simulateToEnd();
    const out = e.result();
    processDay(s, { userResult: out });
    const stored = s.fixtures.find((x) => x.id === f!.id)!.result!;
    expect(stored.hg).toBe(out.result.hg);
    expect(stored.engine).toBe(true);
    const anyStarter = out.participants.find((p) => p.started)!;
    expect(s.players[anyStarter.playerId].stats.apps).toBeGreaterThan(0);
  });
});
void fx;
