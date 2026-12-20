import { describe, expect, it } from 'vitest';
import { boardMonthly, ensureBoard, newBoardSeason, takeJob } from '../src/game/board';
import { careerSummary, ensureCareer, hallOfFameEntry } from '../src/game/career';
import { formatMoney } from '../src/game/economy';
import { addMessage } from '../src/game/inbox';
import { finishPress, pendingPress, pressQuestions, skipPress, bigGameReason } from '../src/game/press';
import { advance, processDay } from '../src/game/season';
import { clubPlayers } from '../src/game/squad';
import { makeGame, playToSeasonEnd } from './helpers';

describe('board and bankruptcy', () => {
  it('sets three season goals with a confidence meter', () => {
    const s = makeGame();
    const b = ensureBoard(s);
    expect(b.goals.map((g) => g.kind)).toEqual(['league', 'finance', 'cup']);
    expect(b.confidence).toBeGreaterThan(30);
  });

  it('debt at the end of a month gives a final warning; a second month ends the career', () => {
    const s = makeGame();
    const club = s.clubs[s.userClubId];
    club.balance = -500_000;
    boardMonthly(s);
    expect(s.careerOver).toBeUndefined();
    expect(s.inbox.some((m) => m.subject.startsWith('FINAL WARNING'))).toBe(true);
    boardMonthly(s);
    expect(s.careerOver?.reason).toBe('bankrupt');
    expect(advance(s)).toBe('halt');
    // nothing more lands in the inbox once the career is over
    const n = s.inbox.length;
    addMessage(s, { from: 'x', category: 'news', subject: 'y', body: 'z' });
    expect(s.inbox.length).toBe(n);
  });

  it('getting out of debt resets the count', () => {
    const s = makeGame();
    const club = s.clubs[s.userClubId];
    club.balance = -1;
    boardMonthly(s);
    club.balance = 10_000;
    boardMonthly(s);
    club.balance = -1;
    boardMonthly(s);
    expect(s.careerOver).toBeUndefined();
  });

  it('a sacked manager gets offers and can take a new job', () => {
    const s = makeGame();
    const old = s.userClubId;
    const b = ensureBoard(s);
    b.confidence = 5; b.warned = 'ultimatum';
    // play a few league games so the board is allowed to act
    for (let i = 0; i < 400 && !s.jobHunt; i++) {
      ensureBoard(s).confidence = 1;
      if (advance(s, 5) === 'match') processDay(s);
    }
    expect(s.jobHunt).toBeDefined();
    expect(s.jobHunt!.offers.length).toBeGreaterThan(0);
    expect(s.clubs[old].managerId).not.toBe(s.userManagerId);
    const target = s.jobHunt!.offers[0].clubId;
    takeJob(s, target);
    expect(s.jobHunt).toBeUndefined();
    expect(s.userClubId).toBe(target);
    expect(s.clubs[target].managerId).toBe(s.userManagerId);
    expect(ensureCareer(s).clubs.map((c) => c.clubId)).toContain(target);
    newBoardSeason(s, 60);
  });
});

describe('press, awards and career summary', () => {
  it('press conferences change morale or fan mood', () => {
    const s = makeGame();
    // find a fixture that counts as a big game (cup ties always do)
    const f = s.fixtures.find((x) => (x.home === s.userClubId || x.away === s.userClubId) && bigGameReason(s, x));
    expect(f).toBeDefined();
    s.day = f!.day - 1;
    expect(pendingPress(s, f!)).toBe(f);
    const qs = pressQuestions(s, f!);
    expect(qs.length).toBe(3);
    const fans = s.clubs[s.userClubId].fanHappiness;
    const morale = clubPlayers(s, s.userClubId).reduce((a, p) => a + p.morale, 0);
    finishPress(s, f!, [0, 0, 0]);
    expect(pendingPress(s, f!)).toBeNull();
    const morale2 = clubPlayers(s, s.userClubId).reduce((a, p) => a + p.morale, 0);
    expect(s.clubs[s.userClubId].fanHappiness !== fans || morale2 !== morale).toBe(true);
    expect(s.press?.bold).toBe(qs[0].answers[0].tone === 'bold' || qs.some((q) => q.answers[0].tone === 'bold'));
    skipPress(s, f!);
  });

  it('awards are given in every division and the career summary has a title', () => {
    const s = makeGame();
    playToSeasonEnd(s);
    const h = s.history[s.history.length - 1];
    expect(h.awards?.length).toBe(5);
    for (const a of h.awards!) { expect(a.player).toBeDefined(); expect(a.boot).toBeDefined(); expect(a.team?.length).toBe(11); }
    const sum = careerSummary(s, formatMoney);
    expect(sum.seasonsInCharge).toBe(1);
    expect(sum.title.length).toBeGreaterThan(3);
    expect(sum.totals.find((t) => t.label === 'Games')!.value).not.toBe('0');
    const e = hallOfFameEntry(sum);
    expect(e.best.length).toBeGreaterThan(0);
  });
});

describe('promotion support', () => {
  it('pays a promotion bonus and the board covers debt the season after', async () => {
    const { seasonEndFinance, fin, PROMOTION_BONUS } = await import('../src/game/finance');
    const s = makeGame();
    const club = s.clubs[s.userClubId];
    const tables = s.leagues.map((l) => l.clubIds.map((clubId) => ({ clubId })));
    const before = club.balance;
    seasonEndFinance(s, tables, new Set([club.id]));
    const bonus = PROMOTION_BONUS[club.tier - 1];
    expect(club.balance).toBeGreaterThanOrEqual(before + bonus);
    expect(s.inbox.some((m) => m.subject.startsWith('Promotion bonus'))).toBe(true);
    // next season: debt at a month end is covered, no warning, no administration
    s.season++;
    club.balance = -50_000;
    boardMonthly(s);
    expect(club.balance).toBeGreaterThanOrEqual(0);
    club.balance = -50_000;
    boardMonthly(s);
    expect(s.careerOver).toBeUndefined();
    expect(s.inbox.some((m) => m.subject.startsWith('FINAL WARNING'))).toBe(false);
    expect(fin(s, club.id).promotionCover!.left).toBeLessThan(bonus);
    // the season after that, the normal rules apply again
    s.season++;
    club.balance = -50_000;
    boardMonthly(s);
    expect(s.inbox.some((m) => m.subject.startsWith('FINAL WARNING'))).toBe(true);
  });

  it('the wage budget is never more than the club can afford', async () => {
    const { expectedSeasonIncome } = await import('../src/game/finance');
    const { setBudget, wageBill } = await import('../src/game/transfers');
    const s = makeGame();
    const club = s.clubs[s.userClubId];
    club.tier = 3; // as if just promoted
    club.balance = 20_000; // no money in the bank for extra room
    setBudget(s, club);
    expect(club.wageBudget!).toBeLessThanOrEqual(Math.max(wageBill(s, club.id), (expectedSeasonIncome(s, club) * 0.65) / 52) + 100); // budgets round to £100
  });

  it('relegation clauses cut wages by a quarter', async () => {
    const { seasonEndFinance } = await import('../src/game/finance');
    const { newGame } = await import('../src/game/world');
    const s = newGame({ seed: 1234, managerName: 'Test Manager', clubId: 30 });
    const club = s.clubs[s.userClubId];
    expect(club.tier).toBeLessThan(s.leagues.length - 1);
    const tier = club.tier;
    const p = Object.values(s.players).find((x) => x.clubId === club.id && x.contract && !x.loan)!;
    const before = p.contract!.wage;
    const tables = s.leagues.map((l) => l.clubIds.filter((id) => id !== club.id).map((clubId) => ({ clubId })));
    tables[tier].push({ clubId: club.id }); // bottom of the table
    seasonEndFinance(s, tables, new Set());
    expect(p.contract!.wage).toBeLessThan(before);
    expect(s.inbox.some((m) => m.subject === 'Relegation clauses triggered')).toBe(true);
  });
});
