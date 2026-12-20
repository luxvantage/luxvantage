import { describe, expect, it } from 'vitest';
import { developPlayer } from '../src/game/development';
import { Rng } from '../src/game/rng';
import { clubStaff, hireStaff, staffEffects, staffPool, staffWageBill, willJoin } from '../src/game/staff';
import { weeklyBills } from '../src/game/finance';
import { intakeDay, makeYouth, promoteYouth, runIntake, youthOf, youthTable } from '../src/game/youth';
import { advance, processDay } from '../src/game/season';
import { makeGame, playToSeasonEnd } from './helpers';

const runTo = (s: ReturnType<typeof makeGame>, day: number) => {
  while (s.day < day) { if (advance(s, day - s.day) === 'match') processDay(s); }
};

describe('staff', () => {
  it('every club has staff, better at bigger clubs, and pays them weekly', () => {
    const s = makeGame();
    const top = s.clubs.filter((c) => c.tier === 0), bottom = s.clubs.filter((c) => c.tier === 4);
    const avg = (cs: typeof top) => cs.reduce((a, c) => a + staffEffects(s, c.id).coaching, 0) / cs.length;
    expect(avg(top)).toBeGreaterThan(avg(bottom) + 30);
    for (const c of s.clubs) expect(clubStaff(s, c.id).length).toBeGreaterThanOrEqual(5);
    const club = s.clubs[s.userClubId];
    expect(weeklyBills(s, club).staff).toBe(staffWageBill(s, club.id));
  });

  it('hiring fills a slot; top staff turn down small clubs', () => {
    const s = makeGame();
    const scout = staffPool(s, 'scout').reverse().find((x) => willJoin(s, x, s.userClubId).ok)!;
    const before = staffEffects(s, s.userClubId).scouting;
    const own = clubStaff(s, s.userClubId).filter((x) => x.role === 'scout');
    own.forEach((x) => { x.clubId = null; });
    expect(hireStaff(s, scout.id)).toBeNull();
    s.day++; // effects are cached per day
    expect(staffEffects(s, s.userClubId).scouting).toBe(scout.rating);
    expect(before).toBeGreaterThan(0);
    const star = staffPool(s, 'coach')[0];
    star.rating = 97;
    expect(willJoin(s, star, s.userClubId).ok).toBe(false);
  });
});

describe('development', () => {
  it('good coaching and games make young players improve faster, capped at potential', () => {
    const s = makeGame();
    const base = Object.values(s.players).find((p) => s.season - p.born === 18 && p.potential - p.ovr > 15)!;
    const grow = (coaching: number, playing: number) => {
      const p = structuredClone(base);
      const rng = new Rng({ rng: 5 });
      for (let m = 0; m < 12; m++) developPlayer(p, 18, { training: 5, coaching, playingTime: playing }, rng);
      return p.ovr - base.ovr;
    };
    expect(grow(90, 1)).toBeGreaterThan(grow(15, 0.1));
    const p = structuredClone(base);
    const rng = new Rng({ rng: 3 });
    for (let m = 0; m < 200; m++) developPlayer(p, 19, { training: 10, coaching: 95, playingTime: 1 }, rng);
    expect(p.ovr).toBeLessThanOrEqual(p.potential + 0.01);
  });

  it('players decline from about 30, physical attributes first', () => {
    const s = makeGame();
    const p = structuredClone(Object.values(s.players).find((x) => x.position === 'ST')!);
    const before = { pace: p.attrs.pace, finishing: p.attrs.finishing };
    const rng = new Rng({ rng: 9 });
    for (let m = 0; m < 24; m++) developPlayer(p, 33, { training: 5, coaching: 50, playingTime: 1 }, rng);
    expect(before.pace - p.attrs.pace).toBeGreaterThan(before.finishing - p.attrs.finishing);
  });
});

describe('youth', () => {
  it('better academies produce better youngsters', () => {
    const s = makeGame();
    const club = s.clubs[s.userClubId];
    const rng = new Rng({ rng: 11 });
    const avg = (lvl: number) => {
      club.facilities.academy = lvl; club.facilities.youthRecruitment = lvl;
      const kids = Array.from({ length: 40 }, () => makeYouth(s, rng, club.id));
      return { ovr: kids.reduce((a, k) => a + k.ovr, 0) / 40, pot: kids.reduce((a, k) => a + k.potential, 0) / 40 };
    };
    const low = avg(1), high = avg(10);
    expect(high.ovr).toBeGreaterThan(low.ovr + 10);
    expect(high.pot).toBeGreaterThan(low.pot + 15);
  });

  it('spring intake brings 6-10 youngsters to every club', () => {
    const s = makeGame();
    const before = youthOf(s, s.userClubId).length;
    runIntake(s, new Rng({ rng: 4 }));
    const n = youthOf(s, s.userClubId).length - before;
    expect(n).toBeGreaterThanOrEqual(6);
    expect(n).toBeLessThanOrEqual(10);
    expect(s.inbox[0].category).toBe('youth');
  });

  it('the youth league plays on Sundays and intake happens on 15 March', () => {
    const s = makeGame();
    runTo(s, intakeDay(s.season) + 1);
    const table = youthTable(s);
    expect(table.length).toBe(20);
    expect(table[0].p).toBeGreaterThan(20);
    expect(s.inbox.some((m) => m.subject.startsWith('Youth intake'))).toBe(true);
  });

  it('promoting gives a professional contract and a squad number', () => {
    const s = makeGame();
    const kid = youthOf(s, s.userClubId)[0];
    expect(promoteYouth(s, kid.id)).toBeNull();
    expect(kid.youth).toBe(false);
    expect(kid.squadNumber).toBeGreaterThan(0);
    expect(kid.contract!.expires).toBe(s.season + 3);
  });

  it('a full season keeps squads and youth teams healthy', () => {
    const s = makeGame(31);
    playToSeasonEnd(s);
    for (const c of s.clubs) {
      expect(Object.values(s.players).filter((p) => p.clubId === c.id && !p.youth).length).toBeGreaterThanOrEqual(22);
    }
    const youth = s.clubs.filter((c) => c.id !== s.userClubId).map((c) => youthOf(s, c.id).length);
    expect(Math.max(...youth)).toBeLessThanOrEqual(14);
  }, 20000);
});
