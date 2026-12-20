import { touchRoster } from '../src/game/roster';
import { describe, expect, it } from 'vitest';
import { advance, processDay } from '../src/game/season';
import {
  askingPrice, ensureTransfers, importance, loanTerms, makeBid, offerContract, respondToOffer, seasonEndContracts,
  signingQueue, squadOf, windowStatus, playerDemands, wageBill, releasePlayer,
} from '../src/game/transfers';
import { Rng } from '../src/game/rng';
import type { GameState, Player } from '../src/game/types';
import { newGame } from '../src/game/world';
import { playToSeasonEnd } from './helpers';

const fresh = (seed = 99) => {
  const s = newGame({ seed, managerName: 'Test' });
  const user = s.clubs[s.userClubId];
  user.balance = 5_000_000;
  user.transferBudget = 2_000_000;
  user.wageBudget = 1_000_000;
  return s;
};

/** A decent, willing player at another club in our division. */
function target(s: GameState): Player {
  const user = s.clubs[s.userClubId];
  const rival = s.leagues[user.tier].clubIds.find((id) => id !== user.id)!;
  const p = squadOf(s, rival).sort((a, b) => b.ovr - a.ovr)[3];
  p.personality = 'professional';
  p.contract!.releaseClause = null;
  p.contract!.expires = s.season + 2;
  return p;
}

describe('transfer windows', () => {
  it('opens in summer and January only', () => {
    const s = fresh();
    s.day = 0; expect(windowStatus(s).open).toBe(true);
    s.day = 61; expect(windowStatus(s)).toMatchObject({ open: true, deadlineDay: true });
    s.day = 62; expect(windowStatus(s).open).toBe(false);
    s.day = 194; expect(windowStatus(s).open).toBe(true); // mid-January
    s.day = 230; expect(windowStatus(s).open).toBe(false);
  });
});

describe('bids and asking prices', () => {
  it('values key players above squad fillers and honours release clauses', () => {
    const s = fresh();
    const club = s.leagues[2].clubIds[3];
    const squad = squadOf(s, club).sort((a, b) => b.ovr - a.ovr);
    const star = squad[0], filler = squad[squad.length - 1];
    expect(importance(s, star)).toBeGreaterThan(importance(s, filler));
    expect(askingPrice(s, star) / star.value).toBeGreaterThan(askingPrice(s, filler) / filler.value);
    star.contract!.releaseClause = 1000;
    expect(askingPrice(s, star)).toBe(1000);
  });

  it('rejects lowballs, counters close bids, accepts the asking price', () => {
    const s = fresh();
    const p = target(s);
    const ask = askingPrice(s, p);
    expect(makeBid(s, p.id, Math.round(ask * 0.3)).result).toBe('rejected');
    const c = makeBid(s, p.id, Math.round(ask * 0.8));
    expect(c.result).toBe('countered');
    expect(makeBid(s, p.id, ask).result).toBe('accepted');
  });

  it('breaks off talks after repeated low offers', () => {
    const s = fresh();
    const p = target(s);
    const ask = askingPrice(s, p);
    for (let i = 0; i < 3; i++) makeBid(s, p.id, Math.round(ask * 0.2));
    const r = makeBid(s, p.id, ask);
    expect(r.result).toBe('error');
    expect(r.text).toMatch(/won't talk/);
  });

  it('meeting a release clause forces acceptance', () => {
    const s = fresh();
    const p = target(s);
    p.contract!.releaseClause = 12_345;
    expect(makeBid(s, p.id, 12_345).result).toBe('accepted');
  });

  it('needs an open window for players at clubs', () => {
    const s = fresh();
    s.day = 100;
    const p = target(s);
    expect(makeBid(s, p.id, 1_000_000).result).toBe('error');
  });
});

describe('completing deals', () => {
  it('moves the player, the money and logs the deal after personal terms', () => {
    const s = fresh();
    const p = target(s);
    const seller = s.clubs[p.clubId!];
    const user = s.clubs[s.userClubId];
    const ask = askingPrice(s, p);
    const before = { u: user.balance, s: seller.balance, tb: user.transferBudget! };
    expect(makeBid(s, p.id, ask).result).toBe('accepted');
    const d = playerDemands(s, p, user.id, 'transfer');
    const low = offerContract(s, p.id, { wage: Math.round(d.wage * 0.6), years: 3, releaseClause: null }, 'transfer');
    expect(low.result).toBe('counter');
    signingQueue.length = 0;
    const ok = offerContract(s, p.id, { wage: d.wage, years: 3, releaseClause: null }, 'transfer');
    expect(ok.result).toBe('signed');
    expect(p.clubId).toBe(user.id);
    expect(user.balance).toBe(before.u - ask);
    expect(seller.balance).toBe(before.s + ask);
    expect(user.transferBudget).toBe(before.tb - ask);
    expect(p.contract!.wage).toBe(d.wage);
    expect(p.contract!.expires).toBe(s.season + 2);
    expect(ensureTransfers(s).log.at(-1)).toMatchObject({ playerId: p.id, to: user.id, fee: ask });
    expect(signingQueue).toHaveLength(1);
  });

  it('signs free agents outside the window', () => {
    const s = fresh();
    s.day = 120;
    const free = Object.values(s.players).find((x) => x.clubId === null && !x.youth)
      ?? (() => { const p = target(s); p.clubId = null; p.contract = null; touchRoster(); return p; })();
    free.personality = 'professional';
    free.ovr = Math.min(free.ovr, 50);
    const d = playerDemands(s, free, s.userClubId, 'free');
    const r = offerContract(s, free.id, { wage: d.wage, years: Math.max(d.minYears, 1), releaseClause: null }, 'free');
    expect(r.result).toBe('signed');
    expect(free.clubId).toBe(s.userClubId);
  });

  it('respects the wage budget', () => {
    const s = fresh();
    const p = target(s);
    s.clubs[s.userClubId].wageBudget = wageBill(s, s.userClubId) + 10;
    makeBid(s, p.id, askingPrice(s, p));
    const r = offerContract(s, p.id, { wage: 5000, years: 2, releaseClause: null }, 'transfer');
    expect(r.result).toBe('error');
    expect(r.text).toMatch(/wage budget/);
  });
});

describe('loans and contracts', () => {
  it('loans a fringe player from a bigger club and sends him back at season end', () => {
    const s = fresh();
    const user = s.clubs[s.userClubId];
    const parent = s.leagues[user.tier - 1].clubIds[0];
    const p = squadOf(s, parent).sort((a, b) => a.ovr - b.ovr)[0];
    const terms = loanTerms(s, p, user.id);
    expect(terms.ok).toBe(true);
    expect(makeBid(s, p.id, 0, 'loan', terms.wageShare).result).toBe('accepted');
    expect(offerContract(s, p.id, { wage: 0, years: 1, releaseClause: null }, 'loan').result).toBe('signed');
    expect(p.clubId).toBe(user.id);
    expect(p.loan?.parentClubId).toBe(parent);
    seasonEndContracts(s, new Rng(s));
    expect(p.clubId).toBe(parent);
    expect(p.loan).toBeUndefined();
  });

  it('lets our expiring players walk unless renewed', () => {
    const s = fresh();
    const mine = squadOf(s, s.userClubId).filter((p) => !p.youth);
    const [a, b] = mine;
    a.contract!.expires = s.season; b.contract!.expires = s.season;
    a.morale = 80; a.personality = 'professional';
    const d = playerDemands(s, a, s.userClubId, 'renew');
    expect(offerContract(s, a.id, { wage: d.wage, years: 2, releaseClause: null }, 'renew').result).toBe('signed');
    seasonEndContracts(s, new Rng(s));
    expect(a.clubId).toBe(s.userClubId);
    expect(b.clubId).toBeNull();
  });

  it('accepting an AI offer sells the player', () => {
    const s = fresh();
    const t = ensureTransfers(s);
    const p = squadOf(s, s.userClubId)[0];
    const buyer = s.clubs.find((c) => c.id !== s.userClubId && c.tier === s.clubs[s.userClubId].tier)!;
    const bal = s.clubs[s.userClubId].balance;
    t.bids.push({ id: 999, playerId: p.id, buyerId: buyer.id, sellerId: s.userClubId, kind: 'transfer', fee: 50_000, wageShare: 1, status: 'pending', made: 0, expires: s.season * 400 + 10 });
    respondToOffer(s, 999, 'accept');
    expect(p.clubId).toBe(buyer.id);
    expect(s.clubs[s.userClubId].balance).toBe(bal + 50_000);
  });

  it('releasing a player pays up part of his contract', () => {
    const s = fresh();
    const p = squadOf(s, s.userClubId).find((x) => x.contract && x.contract.expires > s.season)!;
    const bal = s.clubs[s.userClubId].balance;
    expect(releasePlayer(s, p.id)).toBeNull();
    expect(p.clubId).toBeNull();
    expect(s.clubs[s.userClubId].balance).toBeLessThan(bal);
  });
});

describe('AI transfer market', () => {
  it('does business in the summer window and keeps squads valid', () => {
    const s = newGame({ seed: 4, managerName: 'Test' });
    for (let i = 0; i < 70; i++) { if (advance(s, 1) === 'match') processDay(s); }
    const t = ensureTransfers(s);
    const paid = t.log.filter((e) => e.fee > 0);
    expect(paid.length).toBeGreaterThan(20);
    for (const c of s.clubs) {
      const n = squadOf(s, c.id).length;
      expect(n).toBeLessThanOrEqual(30);
      expect(n).toBeGreaterThanOrEqual(16);
      expect(c.transferBudget!).toBeGreaterThanOrEqual(0);
    }
  });

  it('survives a full season with transfers', () => {
    const s = newGame({ seed: 8, managerName: 'Test' });
    playToSeasonEnd(s);
    expect(s.history).toHaveLength(1);
    expect(Object.values(s.players).every((p) => !p.loan)).toBe(true);
  });
});
