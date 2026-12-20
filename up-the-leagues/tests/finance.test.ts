import { describe, expect, it } from 'vitest';
import {
  CUP_PRIZE, PRIZE_POT, REF_PRICE, TV_MONEY, addMoney, buildGroundPart, chooseSponsor, estimateCrowd, facilityCost, fin, forecast,
  ledgerTotal, loanWeekly, matchdayFinance, maxLoan, priceEffect, repayLoan, seasonTicketSales, setTicketPrice, startExpansion,
  takeLoan, upgradeFacility, weeklyBills,
} from '../src/game/finance';
import { advance, processDay } from '../src/game/season';
import { Rng } from '../src/game/rng';
import { stadiumEffects } from '../src/game/stadium';
import { makeGame, playToSeasonEnd } from './helpers';

const runDays = (s: ReturnType<typeof makeGame>, n: number) => {
  for (let i = 0; i < n; i++) { if (advance(s, 1) === 'match') processDay(s); }
};

describe('crowds and tickets', () => {
  it('never puts more fans in than the ground holds', () => {
    const s = makeGame();
    for (const c of s.clubs) {
      const e = estimateCrowd(s, c, null, 'league', 1);
      expect(e.attendance).toBeLessThanOrEqual(c.ground ? stadiumEffects(c.ground).capacity : c.stadium.capacity);
    }
  });

  it('dearer tickets mean smaller crowds', () => {
    const s = makeGame();
    const club = s.clubs.find((c) => c.tier === 2)!;
    const cheap = estimateCrowd(s, club, null, 'league', 5).attendance;
    const fair = estimateCrowd(s, club, null, 'league', REF_PRICE[2]).attendance;
    const dear = estimateCrowd(s, club, null, 'league', REF_PRICE[2] * 3).attendance;
    expect(cheap).toBeGreaterThanOrEqual(fair);
    expect(dear).toBeLessThan(fair);
    expect(priceEffect(REF_PRICE[2] * 2, 2)).toBeLessThan(0.5);
  });

  it('season tickets: cheaper sells more, capped by the ground', () => {
    const s = makeGame();
    const club = s.clubs.find((c) => c.tier === 1)!;
    expect(seasonTicketSales(s, club, 50)).toBeGreaterThan(seasonTicketSales(s, club, 2000));
    expect(seasonTicketSales(s, club, 1)).toBeLessThanOrEqual(club.stadium.capacity * 0.6);
  });

  it('a home game pays the gate to the home club and records the crowd', () => {
    const s = makeGame();
    const f = s.fixtures.find((x) => x.comp === 'league' && x.home === s.userClubId)!;
    f.result = { hg: 1, ag: 0, goals: [], cards: [], injuries: [] };
    const before = s.clubs[s.userClubId].balance;
    setTicketPrice(s, 10);
    matchdayFinance(s, new Rng(s), f);
    expect(f.result.attendance).toBeGreaterThan(0);
    expect(f.result.gate).toBeGreaterThan(0);
    expect(s.clubs[s.userClubId].balance).toBeGreaterThan(before);
    expect(fin(s, s.userClubId).homeGames).toHaveLength(1);
  });
});

describe('money flow over time', () => {
  it('pays wages weekly and TV monthly, and keeps the ledger in step with the balance', () => {
    const s = makeGame();
    const club = s.clubs[s.userClubId];
    const start = club.balance;
    runDays(s, 70); // into September
    const f = fin(s, club.id);
    expect(f.season.out.wages).toBeGreaterThan(weeklyBills(s, club).wages * 8);
    expect(f.season.in.tv).toBe(Math.round(TV_MONEY[club.tier] / 10));
    expect(f.season.in.seasonTickets).toBeGreaterThan(0);
    expect(club.balance - start).toBe(ledgerTotal(f.season, 'in') - ledgerTotal(f.season, 'out'));
    expect(f.balanceLog!.length).toBeGreaterThan(8);
  });

  it('pays league prize money by position at the season end', () => {
    const s = makeGame(77);
    playToSeasonEnd(s);
    const champs = s.history[0].champions;
    for (const ch of champs) {
      const prize = s.clubs[ch.clubId].finance!.season.in.prize ?? 0;
      expect(prize).toBeGreaterThanOrEqual(Math.round(PRIZE_POT[ch.tier] * 20 / 210));
    }
    const winner = s.cup.winner!;
    expect(s.clubs[winner].finance!.season.in.cup).toBeGreaterThanOrEqual(CUP_PRIZE[6]);
  });

  it('the user picks a sponsor, who pays monthly', () => {
    const s = makeGame();
    const f = fin(s, s.userClubId);
    expect(f.sponsorOffers).toHaveLength(3);
    const pick = f.sponsorOffers![1];
    chooseSponsor(s, 1);
    expect(f.sponsor?.name).toBe(pick.name);
    runDays(s, 65);
    expect(f.season.in.sponsor).toBe(Math.round(pick.perSeason / 10));
  });
});

describe('facilities, stadium and loans', () => {
  it('a facility upgrade costs money and completes after its build time', () => {
    const s = makeGame();
    const club = s.clubs[s.userClubId];
    club.balance = 10_000_000;
    const lvl = club.facilities.training;
    expect(upgradeFacility(s, club.id, 'training')).toBeNull();
    expect(club.balance).toBe(10_000_000 - facilityCost(lvl + 1));
    expect(upgradeFacility(s, club.id, 'training')).toMatch(/under way/);
    runDays(s, 400);
    expect(club.facilities.training).toBe(lvl + 1);
  }, 20000);

  it('building on the grassroots ground raises capacity when finished', () => {
    const s = makeGame();
    const club = s.clubs[s.userClubId];
    const cap = club.stadium.capacity;
    expect(buildGroundPart(s, 'north')).toBeNull();
    runDays(s, 30);
    expect(club.stadium.capacity).toBeGreaterThan(cap);
    expect(fin(s, club.id).ceremonies).toContain('north');
  });

  it('clubs without a builder ground can add seats', () => {
    const s = makeGame();
    const ai = s.clubs.find((c) => c.id !== s.userClubId && !c.ground)!;
    ai.balance = 50_000_000;
    const cap = ai.stadium.capacity;
    expect(startExpansion(s, ai.id, 0)).toBeNull();
    runDays(s, 160);
    expect(ai.stadium.capacity).toBeGreaterThan(cap);
  });

  it('bank loans pay out, repay weekly and can be cleared early', () => {
    const s = makeGame();
    const club = s.clubs[s.userClubId];
    const amount = Math.round(maxLoan(s, club.id) / 2);
    const b0 = club.balance;
    expect(takeLoan(s, amount)).toBeNull();
    expect(club.balance).toBe(b0 + amount);
    expect(takeLoan(s, 1000)).toMatch(/Pay off/);
    expect(loanWeekly(amount)).toBeGreaterThan(amount / 156);
    runDays(s, 21);
    const f = fin(s, club.id);
    expect(f.loan!.principal).toBeLessThan(amount);
    expect(f.season.out.interest).toBeGreaterThan(0);
    club.balance += 10_000_000;
    expect(repayLoan(s)).toBeNull();
    expect(f.loan).toBeNull();
  });

  it('transfer fees go through the ledgers', () => {
    const s = makeGame();
    addMoney(s, 0, 'in', 'transfers', 1000);
    expect(fin(s, 0).season.in.transfers).toBe(1000);
  });

  it('forecasts an end-of-season balance', () => {
    const s = makeGame();
    const fc = forecast(s);
    expect(fc.weeks).toBeGreaterThan(30);
    expect(fc.costs).toBeGreaterThan(0);
    expect(Number.isFinite(fc.endBalance)).toBe(true);
  });
});
