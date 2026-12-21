import { describe, expect, it } from 'vitest';
import { FORMATIONS } from '../src/game/formations';
import { migrateState } from '../src/game/migrate';
import { familiarity } from '../src/game/ratings';
import { POSITIONS, type Position } from '../src/game/types';
import { makeGame } from './helpers';

describe('13 positions', () => {
  it('every club has players across the detailed positions', () => {
    const s = makeGame();
    const squad = Object.values(s.players).filter((p) => p.clubId === s.userClubId && !p.youth);
    const have = new Set(squad.map((p) => p.position));
    for (const pos of POSITIONS) expect(have.has(pos), pos).toBe(true);
  });

  it('formations only use valid positions', () => {
    for (const slots of Object.values(FORMATIONS)) for (const sl of slots) expect(POSITIONS).toContain(sl.pos);
  });

  it('the other flank counts as comfortable', () => {
    const s = makeGame();
    const lb = Object.values(s.players).find((p) => p.position === 'LB')!;
    expect(familiarity(lb, 'RB')).not.toBe('unfamiliar');
    expect(familiarity(lb, 'ST')).toBe('unfamiliar');
  });

  it('old saves with broad roles are converted', () => {
    const s = makeGame();
    const ps = Object.values(s.players).slice(0, 40);
    const old = ['FB', 'DM', 'AM', 'W', 'ST'];
    ps.forEach((p, i) => { (p as { position: string }).position = old[i % old.length]; (p as { secondary: string[] }).secondary = ['W', 'FB']; });
    migrateState(s);
    for (const p of ps) {
      expect(POSITIONS).toContain(p.position);
      for (const x of p.secondary) expect(POSITIONS).toContain(x as Position);
    }
  });
});
