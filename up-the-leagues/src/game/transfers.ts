import { ratingAt } from './ratings';
import { playersOf, touchRoster } from './roster';
// Transfers: windows, budgets, scouting knowledge, bids between clubs, contract
// talks with players, loans, listings, AI-to-AI business and contract renewals.
// Every user action answers straight away; AI clubs act a little each day.

import { staffEffects } from './staff';
import { careerTransfer } from './career';
import { fanEvent } from './board';
import { MAX_SQUAD, MIN_SQUAD, SQUAD_TEMPLATE, TIER_NAMES, TIERS } from './config';
import { playerValue, roundMoney, wageFor, formatMoney } from './economy';
import { dateToDay } from './fixtures';
import { addMoney, expectedSeasonIncome } from './finance';
import { addMessage } from './inbox';
import { Rng, clamp } from './rng';
import { ROLE_OF, SHIRT_NUMBERS, type RoleGroup } from './types';
import type { AttrKey, Bid, Club, Contract, GameState, Player, Position, ScoutAssignment, TransferState } from './types';

export const MAX_ACTIVE_SCOUTS = 3;
export const BID_LIFETIME = 5;
const DAY_KEY = (s: GameState) => s.season * 400 + s.day;

// ---------------------------------------------------------------- setup

export function ensureTransfers(state: GameState): TransferState {
  if (!state.transfers) {
    state.transfers = { bids: [], nextId: 1, knowledge: {}, scouts: [], shortlist: [], log: [], talks: {} };
  }
  for (const club of state.clubs) if (club.transferBudget === undefined || club.wageBudget === undefined) setBudget(state, club);
  return state.transfers;
}

export function wageBill(state: GameState, clubId: number): number {
  let sum = 0;
  for (const id in state.players) {
    const p = state.players[id];
    if (!p.contract) continue;
    if (p.clubId === clubId) sum += p.loan ? p.contract.wage * p.loan.wageShare : p.contract.wage;
    else if (p.loan?.parentClubId === clubId) sum += p.contract.wage * (1 - p.loan.wageShare);
  }
  return Math.round(sum);
}

/** Board budgets for a new season. */
export function setBudget(state: GameState, club: Club) {
  const share = club.id === state.userClubId ? 0.4 : 0.3;
  club.transferBudget = roundMoney(Math.max(0, club.balance * share));
  const bill = wageBill(state, club.id);
  const avg = wageFor(TIERS[club.tier].ratingMean, club.tier);
  // room for roughly three average signings on top of the current bill
  let wb = Math.max(bill * 1.08 + avg * 3, avg * 25);
  if (club.id !== state.userClubId) {
    // AI boards keep player wages to about 60% of what the club earns
    const affordable = (expectedSeasonIncome(state, club) * 0.6) / 52;
    wb = Math.min(wb, Math.max(affordable, club.balance > 0 ? bill * 0.98 : bill * 0.9));
  } else {
    // never more than the club can afford: about 65% of expected income on player wages (ground and staff need the rest)
    const affordable = (expectedSeasonIncome(state, club) * 0.65) / 52;
    // with money in the bank there is always room for a couple of signings
    const cushion = club.balance > avg * 4 * 52 * 1.5 ? bill + avg * 4 : bill;
    wb = Math.max(cushion, Math.min(wb, affordable));
  }
  club.wageBudget = roundMoney(wb);
}

/** Weeks of wages one pound of transfer budget buys when moving money between budgets. */
export const BUDGET_WEEKS = 52;

/**
 * Move money between the transfer budget and the weekly wage budget (like asking the board to
 * re-balance). Positive `weekly` raises the wage budget, paid for with a year's worth of transfer budget.
 * Returns an error message, or null on success.
 */
export function shiftBudget(state: GameState, weekly: number): string | null {
  const club = state.clubs[state.userClubId];
  const tb = club.transferBudget ?? 0, wb = club.wageBudget ?? 0;
  if (weekly > 0 && weekly * BUDGET_WEEKS > tb) return 'Not enough transfer budget for that.';
  if (weekly < 0 && wb + weekly < wageBill(state, club.id)) return 'The wage budget can\'t go below the current wage bill.';
  club.transferBudget = roundMoney(tb - weekly * BUDGET_WEEKS);
  club.wageBudget = roundMoney(wb + weekly);
  return null;
}

export function newSeasonBudgets(state: GameState) {
  ensureTransfers(state);
  for (const club of state.clubs) setBudget(state, club);
}

// ---------------------------------------------------------------- windows

export interface WindowStatus { open: boolean; name: string; daysLeft: number; opensIn: number; deadlineDay: boolean }

export function windowStatus(state: GameState): WindowStatus {
  const s = state.season;
  const summerEnd = dateToDay(s, new Date(Date.UTC(s, 8, 1))) - 1; // 31 Aug
  const janStart = dateToDay(s, new Date(Date.UTC(s + 1, 0, 1)));
  const janEnd = dateToDay(s, new Date(Date.UTC(s + 1, 1, 1))) - 1; // 31 Jan
  const d = state.day;
  if (d <= summerEnd) return { open: true, name: 'Summer window', daysLeft: summerEnd - d, opensIn: 0, deadlineDay: d === summerEnd };
  if (d >= janStart && d <= janEnd) return { open: true, name: 'January window', daysLeft: janEnd - d, opensIn: 0, deadlineDay: d === janEnd };
  if (d < janStart) return { open: false, name: 'January window', daysLeft: 0, opensIn: janStart - d, deadlineDay: false };
  return { open: false, name: 'Summer window', daysLeft: 0, opensIn: dateToDay(s, new Date(Date.UTC(s + 1, 6, 1))) - d, deadlineDay: false };
}

// ---------------------------------------------------------------- scouting knowledge

export function knowledgeOf(state: GameState, p: Player): number {
  if (p.clubId === state.userClubId || p.loan?.parentClubId === state.userClubId) return 100;
  const t = state.transfers;
  const k = t?.knowledge[p.id];
  if (k !== undefined) return k;
  const userTier = state.clubs[state.userClubId]?.tier ?? 4;
  const tier = p.clubId === null ? 4 : state.clubs[p.clubId].tier;
  // well-known stars and players in our own division are partly known
  return clamp((tier === userTier ? 30 : 12) + Math.max(0, p.ovr - 70) * 1.2, 0, 70);
}

const hash = (a: number, b: number) => {
  let h = Math.imul(a ^ 0x9e3779b9, 2654435761) ^ Math.imul(b + 7, 40503);
  h ^= h >>> 15;
  return ((h >>> 0) % 1000) / 1000;
};

/** Range shown for a value given how well the player is known (null = exact). */
export function fuzzy(v: number, k: number, seedA: number, seedB: number): [number, number] | null {
  if (k >= 90) return null;
  const w = (100 - k) * 0.32;
  const off = hash(seedA, seedB);
  const lo = clamp(Math.round(v - w * off), 1, 99);
  const hi = clamp(Math.round(v + w * (1 - off)), lo + 1, 100);
  return [lo, hi];
}

const ATTR_SEED: Record<string, number> = {};
export function attrRange(state: GameState, p: Player, key: AttrKey): [number, number] | null {
  ATTR_SEED[key] ??= Object.keys(ATTR_SEED).length + 11;
  return fuzzy(p.attrs[key], knowledgeOf(state, p), p.id, ATTR_SEED[key]);
}
export function ovrRange(state: GameState, p: Player): [number, number] | null {
  const r = fuzzy(p.ovr, knowledgeOf(state, p), p.id, 3);
  return r && [Math.round((r[0] + p.ovr) / 2), Math.round((r[1] + p.ovr) / 2)];
}
/** Potential estimate: hidden until scouted fairly well. */
export function potentialRange(state: GameState, p: Player): [number, number] | null | 'unknown' {
  const k = knowledgeOf(state, p);
  if (k < 45) return 'unknown';
  if (p.clubId === state.userClubId) return fuzzy(p.potential, 70, p.id, 5);
  return fuzzy(p.potential, k - 20, p.id, 5);
}

function learn(state: GameState, pid: number, amount: number) {
  const t = ensureTransfers(state);
  const p = state.players[pid];
  if (!p) return;
  t.knowledge[pid] = clamp(Math.max(knowledgeOf(state, p), (t.knowledge[pid] ?? 0)) + amount, 0, 100);
}

export function scoutPlayer(state: GameState, pid: number): string | null {
  const t = ensureTransfers(state);
  if (t.scouts.length >= MAX_ACTIVE_SCOUTS) return `Your scouts are busy (${MAX_ACTIVE_SCOUTS} assignments at once).`;
  if (t.scouts.some((s) => s.playerId === pid)) return 'Already being scouted.';
  const days = Math.round(11 - staffEffects(state, state.userClubId).scouting / 16);
  t.scouts.push({ id: t.nextId++, kind: 'player', playerId: pid, daysLeft: days, total: days });
  return null;
}

export function scoutSearch(state: GameState, filter: ScoutAssignment['filter']): string | null {
  const t = ensureTransfers(state);
  if (t.scouts.length >= MAX_ACTIVE_SCOUTS) return `Your scouts are busy (${MAX_ACTIVE_SCOUTS} assignments at once).`;
  const days = Math.round(20 - staffEffects(state, state.userClubId).scouting / 12);
  t.scouts.push({ id: t.nextId++, kind: 'search', filter, daysLeft: days, total: days });
  return null;
}

export function cancelScout(state: GameState, id: number) {
  const t = ensureTransfers(state);
  t.scouts = t.scouts.filter((s) => s.id !== id);
}

function age(state: GameState, p: Player) { return state.season - p.born; }

function finishScouting(state: GameState, a: ScoutAssignment) {
  if (a.kind === 'player' && a.playerId !== undefined) {
    const p = state.players[a.playerId];
    if (!p) return;
    learn(state, p.id, 30 + staffEffects(state, state.userClubId).scouting * 0.45);
    const r = ovrRange(state, p);
    const pot = potentialRange(state, p);
    addMessage(state, {
      from: 'Chief Scout', category: 'scout', subject: `Scout report: ${p.first} ${p.last}`,
      body: `${p.first} ${p.last} (${age(state, p)}, ${p.position}${p.clubId !== null ? `, ${state.clubs[p.clubId].name}` : ', free agent'}). Current ability around ${r ? `${r[0]}–${r[1]}` : p.ovr}. ${pot === 'unknown' ? '' : `Potential ${pot ? `${pot[0]}–${pot[1]}` : p.potential}. `}${verdict(state, p)}`,
    });
    return;
  }
  const f = a.filter ?? {};
  const userClub = state.clubs[state.userClubId];
  const candidates: Player[] = [];
  for (const id in state.players) {
    const p = state.players[id];
    if (p.clubId === state.userClubId || p.youth) continue;
    if (f.pos && p.position !== f.pos && !p.secondary.includes(f.pos)) continue;
    if (f.maxAge && age(state, p) > f.maxAge) continue;
    if (f.maxValue && p.value > f.maxValue) continue;
    if (f.tier !== undefined && (p.clubId === null ? 4 : state.clubs[p.clubId].tier) !== f.tier) continue;
    candidates.push(p);
  }
  const score = (p: Player) => p.ovr + Math.max(0, p.potential - p.ovr) * (age(state, p) < 23 ? 0.4 : 0.1) - (p.clubId !== null && state.clubs[p.clubId].tier < userClub.tier ? 3 : 0);
  candidates.sort((x, y) => score(y) - score(x));
  const found = candidates.slice(0, 6);
  for (const p of found) learn(state, p.id, 22 + staffEffects(state, state.userClubId).scouting * 0.4);
  addMessage(state, {
    from: 'Chief Scout', category: 'scout', subject: `Scouting search: ${found.length} players to look at`,
    body: found.length
      ? `We looked for ${f.pos ?? 'any position'}${f.maxAge ? `, aged ${f.maxAge} or under` : ''}${f.maxValue ? `, worth up to ${formatMoney(f.maxValue)}` : ''}. Best finds: ${found.map((p) => `${p.first} ${p.last} (${p.position}, ${age(state, p)}, ${p.clubId !== null ? state.clubs[p.clubId].short : 'free'})`).join('; ')}. They're now on your scouting list.`
      : 'We could not find anyone matching that brief. Try widening the search.',
  });
  const t = ensureTransfers(state);
  for (const p of found) if (!t.shortlist.includes(p.id)) t.shortlist.push(p.id);
}

function verdict(state: GameState, p: Player) {
  const user = state.clubs[state.userClubId];
  const ours = squadOf(state, user.id);
  const best = ours.filter((x) => x.position === p.position).sort((a, b) => b.ovr - a.ovr)[0];
  if (!best) return 'We have nobody in that position: he would walk into the team.';
  const d = p.ovr - best.ovr;
  if (d >= 4) return 'He would be an immediate upgrade on our first choice.';
  if (d >= -2) return 'He would compete for a starting place.';
  if (p.potential - p.ovr > 10 && age(state, p) < 22) return 'One for the future.';
  return 'Not good enough for our first team right now.';
}

// ---------------------------------------------------------------- helpers

export function squadOf(state: GameState, clubId: number): Player[] {
  return playersOf(state, clubId, false);
}

function talks(state: GameState, pid: number) {
  const t = ensureTransfers(state);
  return (t.talks[pid] ??= { club: 3, player: 3 });
}

export function talksBlocked(state: GameState, pid: number): number {
  const tk = ensureTransfers(state).talks[pid];
  if (!tk?.blockedUntil) return 0;
  return Math.max(0, tk.blockedUntil - DAY_KEY(state));
}

/** How important a player is to his club: 0 = surplus, 1 = key man. */
export function importance(state: GameState, p: Player): number {
  if (p.clubId === null) return 0;
  const squad = squadOf(state, p.clubId).sort((a, b) => b.ovr - a.ovr);
  const rank = squad.indexOf(p);
  // compare with everyone in the same role (left and right backs together, all wide players together...)
  const role = ROLE_OF[p.position];
  const samePos = squad.filter((x) => ROLE_OF[x.position] === role);
  const posRank = samePos.indexOf(p);
  const need = Object.entries(SQUAD_TEMPLATE).reduce((a, [pos, n]) => a + (ROLE_OF[pos as Position] === role ? n : 0), 0) || 2;
  let imp = rank < 0 ? 0 : clamp(1 - rank / 18, 0, 1);
  if (posRank === 0) imp = Math.max(imp, 0.8);
  else if (posRank >= need) imp *= 0.6;
  return imp;
}

/** What the selling club wants for a permanent transfer. */
export function askingPrice(state: GameState, p: Player): number {
  if (p.clubId === null) return 0;
  const imp = importance(state, p);
  let price = p.value * (0.9 + imp * 0.9);
  const yrs = p.contract ? p.contract.expires - state.season : 0;
  price *= yrs <= 0 ? 0.55 : yrs === 1 ? 0.85 : 1 + Math.min(3, yrs - 1) * 0.05;
  if (p.listed === 'transfer') price *= 0.75;
  if (p.loan) price *= 1; // loaned players can't be bought from the borrowing club (checked elsewhere)
  price = roundMoney(Math.max(price, 500));
  if (p.contract?.releaseClause) price = Math.min(price, p.contract.releaseClause);
  return price;
}

/** Can a club take this player on loan, and what share of his wage must the borrower pay? */
export function loanTerms(state: GameState, p: Player, buyerId: number): { ok: boolean; wageShare: number; reason?: string } {
  if (p.clubId === null) return { ok: false, wageShare: 0, reason: 'Free agents sign contracts, not loans.' };
  if (p.loan) return { ok: false, wageShare: 0, reason: 'He is already out on loan.' };
  const seller = state.clubs[p.clubId];
  const buyer = state.clubs[buyerId];
  const imp = importance(state, p);
  if (p.listed !== 'loan' && imp > 0.55) return { ok: false, wageShare: 0, reason: `${seller.name} see him as part of their first team.` };
  if (buyer.tier < seller.tier && p.listed !== 'loan') return { ok: false, wageShare: 0, reason: `${seller.name} only loan players to clubs in lower divisions.` };
  const wageShare = clamp(0.5 + imp * 0.5 + (buyer.tier === seller.tier ? 0.15 : 0) - (age(state, p) <= 21 ? 0.1 : 0), 0.3, 1);
  return { ok: true, wageShare: Math.round(wageShare * 20) / 20 };
}

// ---------------------------------------------------------------- bids by the user

export type BidOutcome =
  | { result: 'accepted'; bid: Bid; text: string }
  | { result: 'countered'; bid: Bid; counter: number; text: string }
  | { result: 'rejected'; text: string; bid?: Bid }
  | { result: 'error'; text: string };

export function canBuy(state: GameState, p: Player, kind: 'transfer' | 'loan'): string | null {
  const user = state.clubs[state.userClubId];
  if (p.clubId === state.userClubId) return 'He already plays for us.';
  if (p.youth) return 'Youth players are not for sale.';
  if (p.clubId !== null && !windowStatus(state).open) {
    const w = windowStatus(state);
    return `The transfer window is shut. The ${w.name.toLowerCase()} opens in ${w.opensIn} days.`;
  }
  if (p.loan && kind === 'transfer') return `He is on loan at ${state.clubs[p.clubId!].name}: wait until he goes back to ${state.clubs[p.loan.parentClubId].name}.`;
  if (squadOf(state, user.id).length >= MAX_SQUAD) return `Our squad is full (${MAX_SQUAD} players). Sell or release someone first.`;
  const blocked = talksBlocked(state, p.id);
  if (blocked) return `${p.clubId !== null ? state.clubs[p.clubId].name : 'He'} won't talk to us for another ${blocked} days.`;
  if (ensureTransfers(state).bids.some((b) => b.playerId === p.id && b.buyerId === user.id && b.status === 'accepted')) return 'We already have a deal agreed: finish the contract talks.';
  return null;
}

export function makeBid(state: GameState, pid: number, fee: number, kind: 'transfer' | 'loan' = 'transfer', wageShare = 1): BidOutcome {
  const t = ensureTransfers(state);
  const p = state.players[pid];
  if (!p || p.clubId === null) return { result: 'error', text: 'No club to negotiate with.' };
  const err = canBuy(state, p, kind);
  if (err) return { result: 'error', text: err };
  const user = state.clubs[state.userClubId];
  const seller = state.clubs[p.clubId];
  fee = Math.max(0, Math.round(fee));
  if (kind === 'transfer' && fee > (user.transferBudget ?? 0)) return { result: 'error', text: `That's more than our transfer budget (${formatMoney(user.transferBudget ?? 0)}).` };
  const now = DAY_KEY(state);
  const bid: Bid = { id: t.nextId++, playerId: pid, buyerId: user.id, sellerId: seller.id, kind, fee, wageShare, status: 'pending', made: now, expires: now + 14 };
  t.bids.push(bid);
  const tk = talks(state, pid);
  const failed = (text: string, counter?: number): BidOutcome => {
    tk.club--;
    if (tk.club <= 0) {
      tk.blockedUntil = now + 14;
      tk.club = 3;
      bid.status = 'rejected';
      return { result: 'rejected', bid, text: `${text} ${seller.name} have had enough and break off talks for two weeks.` };
    }
    if (counter !== undefined) { bid.status = 'countered'; bid.counter = counter; return { result: 'countered', bid, counter, text }; }
    bid.status = 'rejected';
    return { result: 'rejected', bid, text };
  };

  if (kind === 'loan') {
    const terms = loanTerms(state, p, user.id);
    if (!terms.ok) { bid.status = 'rejected'; return { result: 'rejected', bid, text: terms.reason! }; }
    if (wageShare + 1e-6 >= terms.wageShare) {
      bid.status = 'accepted';
      bid.wageShare = wageShare;
      return { result: 'accepted', bid, text: `${seller.name} agree to loan him to us until the end of the season, with us paying ${Math.round(wageShare * 100)}% of his wages. Now agree terms with the player.` };
    }
    return failed(`${seller.name} want us to cover at least ${Math.round(terms.wageShare * 100)}% of his wages.`, undefined);
  }

  if (p.contract?.releaseClause && fee >= p.contract.releaseClause) {
    bid.status = 'accepted';
    return { result: 'accepted', bid, text: `We've met his release clause, so ${seller.name} can't refuse. Now agree personal terms.` };
  }
  const ask = askingPrice(state, p);
  if (fee >= ask) {
    bid.status = 'accepted';
    return { result: 'accepted', bid, text: `${seller.name} accept our offer of ${formatMoney(fee)}. Now agree personal terms with ${p.last}.` };
  }
  if (fee >= ask * 0.7) return failed(`${seller.name} reject ${formatMoney(fee)} but say they'd do business at ${formatMoney(ask)}.`, ask);
  const hint = roundMoney(ask * (0.9 + (p.id % 5) * 0.05)); // a rough, not exact, steer
  return failed(`${seller.name} reject the offer out of hand: "Not even close. Players like him go for nearer ${formatMoney(hint)}."`);
}

/** Accept a counter-offer the selling club made. */
export function acceptCounter(state: GameState, bidId: number): BidOutcome {
  const b = ensureTransfers(state).bids.find((x) => x.id === bidId);
  if (!b || b.status !== 'countered' || b.counter === undefined) return { result: 'error', text: 'That offer is no longer on the table.' };
  return makeBid(state, b.playerId, b.counter, b.kind, b.wageShare);
}

// ---------------------------------------------------------------- personal terms

export interface Demands {
  interested: boolean;
  reason: string;
  wage: number;
  minYears: number;
  maxYears: number;
}

/** What a player wants to join (or stay at) a club. */
export function playerDemands(state: GameState, p: Player, clubId: number, kind: 'transfer' | 'loan' | 'free' | 'renew'): Demands {
  const club = state.clubs[clubId];
  const a = age(state, p);
  const current = p.clubId !== null ? state.clubs[p.clubId] : null;
  const curWage = p.contract?.wage ?? 0;
  let wage = wageFor(p.ovr, club.tier) * (kind === 'free' ? 1.1 : 1.15);
  if (kind === 'renew') wage = Math.max(curWage * 1.08, wageFor(p.ovr, club.tier) * (p.morale > 70 ? 0.95 : 1.1));
  else if (current && current.tier < club.tier) wage = Math.max(wage, curWage * 1.2); // stepping down wants more money
  else if (current) wage = Math.max(wage, curWage * 1.05);
  if (p.personality === 'ambitious') wage *= 1.1;
  if (p.personality === 'loyal' && kind === 'renew') wage *= 0.9;
  wage = roundMoney(Math.max(wage, 40));
  const minYears = a >= 32 ? 1 : a <= 22 ? 2 : 1;
  const maxYears = a >= 33 ? 1 : a >= 30 ? 2 : 5;

  let interested = true;
  let reason = '';
  if (kind === 'renew') {
    if (p.morale < 25) { interested = false; reason = `${p.last} is unhappy and wants to leave.`; }
    else if (p.personality === 'ambitious' && p.ovr > TIERS[club.tier].ratingMean + 9 && club.tier > 0) { interested = false; reason = `${p.last} feels he is too good for the ${TIER_NAMES[club.tier]}.`; }
  } else if (kind !== 'loan' && current) {
    const tierDrop = club.tier - current.tier;
    const repGap = current.reputation - club.reputation;
    const loyalStay = p.personality === 'loyal' && p.morale > 65 && importance(state, p) > 0.5;
    if (loyalStay) { interested = false; reason = `${p.last} is happy at ${current.name} and doesn't want to leave.`; }
    else if (tierDrop >= 2 && a < 31) { interested = false; reason = `${p.last} won't drop down to the ${TIER_NAMES[club.tier]}.`; }
    else if (tierDrop === 1 && (p.personality === 'ambitious' || repGap > 12) && a < 30) { interested = false; reason = `${p.last} doesn't fancy a move down a division.`; }
  } else if (kind === 'free') {
    if (p.ovr > TIERS[club.tier].ratingMean + 14 && club.tier > 0 && a < 31) { interested = false; reason = `${p.last} is waiting for an offer from a bigger club.`; }
  }
  return { interested, reason, wage, minYears, maxYears };
}

export type ContractOutcome =
  | { result: 'signed'; text: string }
  | { result: 'counter'; text: string; demands: Demands }
  | { result: 'refused'; text: string }
  | { result: 'error'; text: string };

export interface ContractOffer { wage: number; years: number; releaseClause: number | null }

/** Offer personal terms. kind: 'transfer'/'loan' need an accepted bid; 'free' for free agents; 'renew' for our own players. */
export function offerContract(state: GameState, pid: number, offer: ContractOffer, kind: 'transfer' | 'loan' | 'free' | 'renew'): ContractOutcome {
  const t = ensureTransfers(state);
  const p = state.players[pid];
  if (!p) return { result: 'error', text: 'Player not found.' };
  const user = state.clubs[state.userClubId];
  const bid = t.bids.find((b) => b.playerId === pid && b.buyerId === user.id && b.status === 'accepted' && b.kind === kind);
  if ((kind === 'transfer' || kind === 'loan') && !bid) return { result: 'error', text: 'Agree a fee with his club first.' };
  if (kind === 'free' && p.clubId !== null) return { result: 'error', text: 'He is not a free agent.' };
  if (kind === 'renew' && p.clubId !== user.id) return { result: 'error', text: 'He is not our player.' };
  if (kind === 'free' && squadOf(state, user.id).length >= MAX_SQUAD) return { result: 'error', text: `Our squad is full (${MAX_SQUAD}).` };

  const d = playerDemands(state, p, user.id, kind);
  if (!d.interested) {
    if (bid) bid.status = 'collapsed';
    return { result: 'refused', text: d.reason };
  }
  // wage budget
  const extra = kind === 'loan' ? offer.wage * (bid?.wageShare ?? 1) : kind === 'renew' ? offer.wage - (p.contract?.wage ?? 0) : offer.wage;
  if (wageBill(state, user.id) + extra > (user.wageBudget ?? 0)) {
    return { result: 'error', text: `That would take us over the wage budget (${formatMoney(wageBill(state, user.id))} of ${formatMoney(user.wageBudget ?? 0)} a week used). You can move transfer budget into wages from the Transfers screen.` };
  }
  const years = kind === 'loan' ? d.minYears : offer.years;
  let need = d.wage;
  if (kind !== 'loan' && (years < d.minYears || years > d.maxYears)) {
    return countered(state, pid, d, `${p.last} wants a ${d.minYears === d.maxYears ? `${d.minYears}-year` : `${d.minYears} to ${d.maxYears} year`} contract.`);
  }
  if (offer.releaseClause !== null && offer.releaseClause > 0) need *= offer.releaseClause < p.value * 1.5 ? 0.97 : 1.02; // a low clause is a sweetener for him
  if (kind === 'loan') need = p.contract?.wage ?? need; // loans keep his current wage
  if (kind === 'loan' || offer.wage >= need * 0.97) return completeUserSigning(state, p, kind, offer, bid);
  return countered(state, pid, d, `${p.last}'s agent says he wants ${formatMoney(d.wage)} a week.`);
}

function countered(state: GameState, pid: number, d: Demands, text: string): ContractOutcome {
  const tk = talks(state, pid);
  tk.player--;
  if (tk.player <= 0) {
    tk.player = 3;
    tk.blockedUntil = DAY_KEY(state) + 14;
    const b = ensureTransfers(state).bids.find((x) => x.playerId === pid && x.buyerId === state.userClubId && x.status === 'accepted');
    if (b) b.status = 'collapsed';
    return { result: 'refused', text: `${text} Talks have broken down: his agent won't take our calls for two weeks.` };
  }
  return { result: 'counter', text: `${text} (${tk.player} more chance${tk.player === 1 ? '' : 's'} before he walks away.)`, demands: d };
}

function freeNumber(state: GameState, clubId: number, pos: Position): number {
  const used = new Set(squadOf(state, clubId).map((p) => p.squadNumber));
  const prefs = SHIRT_NUMBERS;
  for (const n of prefs[pos]) if (!used.has(n)) return n;
  let n = 24; while (used.has(n)) n++;
  return n;
}

/** Last season covered by an N-year deal signed today. */
export function contractEnd(state: GameState, years: number) {
  return state.season + Math.max(1, years) - (state.offseason ? 0 : 1);
}

function makeContract(p: Player, wage: number, expires: number, releaseClause: number | null): Contract {
  return {
    wage, expires, releaseClause,
    appBonus: roundMoney(wage * 0.1),
    goalBonus: ['ST', 'AM', 'W'].includes(ROLE_OF[p.position]) ? roundMoney(wage * 0.2) : 0,
  };
}

/** Move a player between clubs (or from free agency). Handles money, contract, number and the log. */
export function movePlayer(state: GameState, p: Player, toId: number, o: { fee: number; kind: 'transfer' | 'loan' | 'free'; wage?: number; years?: number; releaseClause?: number | null; wageShare?: number }) {
  const t = ensureTransfers(state);
  const fromId = p.clubId;
  const buyer = state.clubs[toId];
  if (o.kind === 'transfer' && fromId !== null) {
    const seller = state.clubs[fromId];
    addMoney(state, seller.id, 'in', 'transfers', o.fee);
    seller.transferBudget = (seller.transferBudget ?? 0) + Math.round(o.fee * 0.5);
    addMoney(state, buyer.id, 'out', 'transfers', o.fee);
    buyer.transferBudget = Math.max(0, (buyer.transferBudget ?? 0) - o.fee);
  }
  if (o.kind === 'loan') {
    p.loan = { parentClubId: fromId!, wageShare: o.wageShare ?? 1 };
  } else {
    p.loan = undefined;
    p.contract = makeContract(p, o.wage ?? wageFor(p.ovr, buyer.tier), contractEnd(state, o.years ?? 2), o.releaseClause ?? null);
  }
  careerTransfer(state, p, fromId, toId, o.fee, o.kind);
  if (fromId === state.userClubId && o.kind === 'transfer' && fromId !== null && squadOf(state, fromId).every((x) => x.ovr <= p.ovr)) fanEvent(state, fromId, -6, `Sold our best player, ${p.last}`);
  if (toId === state.userClubId && o.kind !== 'loan' && p.ovr >= TIERS[buyer.tier].ratingMean + 7) fanEvent(state, toId, 3, `Signed ${p.last}`);
  p.clubId = toId;
  touchRoster();
  p.listed = undefined;
  p.youth = false;
  p.squadNumber = freeNumber(state, toId, p.position);
  p.morale = clamp(p.morale + 10, 0, 100);
  t.log.push({ season: state.season, day: state.day, playerId: p.id, name: `${p.first} ${p.last}`, from: fromId, to: toId, fee: o.kind === 'transfer' ? o.fee : 0, loan: o.kind === 'loan' || undefined });
  if (t.log.length > 600) t.log.splice(0, t.log.length - 600);
  for (const b of t.bids) if (b.playerId === p.id && (b.status === 'pending' || b.status === 'countered' || b.status === 'accepted')) b.status = 'withdrawn';
  delete t.talks[p.id];
  p.value = playerValue(p, state.season);
}

/** Pending signing celebration for the UI (set when the user signs someone). */
export interface SigningNotice { playerId: number; kind: 'transfer' | 'loan' | 'free'; fee: number; years: number; wageShare: number }
export const signingQueue: SigningNotice[] = [];

function completeUserSigning(state: GameState, p: Player, kind: 'transfer' | 'loan' | 'free' | 'renew', offer: ContractOffer, bid?: Bid): ContractOutcome {
  const user = state.clubs[state.userClubId];
  if (kind === 'renew') {
    p.contract = makeContract(p, offer.wage, contractEnd(state, offer.years), offer.releaseClause);
    p.morale = clamp(p.morale + 8, 0, 100);
    delete ensureTransfers(state).talks[p.id];
    addMessage(state, { from: 'Club Secretary', category: 'transfer', subject: `${p.first} ${p.last} signs a new contract`, body: `${p.first} ${p.last} has agreed a new ${offer.years}-year deal worth ${formatMoney(offer.wage)} a week.` });
    return { result: 'signed', text: `${p.last} signs a new ${offer.years}-year contract.` };
  }
  if (kind !== 'free' && !windowStatus(state).open) return { result: 'error', text: 'The transfer window has closed.' };
  const fee = kind === 'transfer' ? bid!.fee : 0;
  if (fee > user.balance + 0 && fee > (user.transferBudget ?? 0)) return { result: 'error', text: "We can't afford the fee any more." };
  const from = p.clubId !== null ? state.clubs[p.clubId].name : null;
  const share = kind === 'loan' ? bid!.wageShare : 1;
  movePlayer(state, p, user.id, { fee, kind, wage: offer.wage, years: offer.years, releaseClause: offer.releaseClause, wageShare: share });
  if (bid) bid.status = 'completed';
  signingQueue.push({ playerId: p.id, kind, fee, years: offer.years, wageShare: share });
  const what = kind === 'loan' ? `on loan from ${from} until the end of the season` : kind === 'free' ? 'on a free transfer' : `from ${from} for ${formatMoney(fee)}`;
  addMessage(state, { from: 'Club Secretary', category: 'transfer', subject: `${p.first} ${p.last} signs!`, body: `${p.first} ${p.last} joins us ${what}.${kind !== 'loan' ? ` He has signed a ${offer.years}-year contract worth ${formatMoney(offer.wage)} a week.` : ''}` });
  return { result: 'signed', text: `${p.first} ${p.last} joins us ${what}!` };
}

// ---------------------------------------------------------------- the user's own players

export function setListed(state: GameState, pid: number, mode: 'transfer' | 'loan' | undefined) {
  const p = state.players[pid];
  if (p && p.clubId === state.userClubId && !p.loan) p.listed = mode;
}

/** Cost of paying up the rest of a contract to release a player. */
export function releaseCost(state: GameState, p: Player): number {
  if (!p.contract) return 0;
  const weeksLeft = Math.max(0, (p.contract.expires + 1 - state.season) * 52 - state.day / 7);
  return roundMoney(p.contract.wage * weeksLeft * 0.5);
}

export function releasePlayer(state: GameState, pid: number): string | null {
  const p = state.players[pid];
  if (!p || p.clubId !== state.userClubId) return 'Not our player.';
  if (p.loan) return 'He is on loan here: send him back instead.';
  if (squadOf(state, state.userClubId).length <= 16) return 'We need to keep at least 16 players.';
  const cost = releaseCost(state, p);
  const club = state.clubs[state.userClubId];
  addMoney(state, club.id, 'out', 'wages', cost);
  const t = ensureTransfers(state);
  t.log.push({ season: state.season, day: state.day, playerId: p.id, name: `${p.first} ${p.last}`, from: club.id, to: null, fee: 0 });
  p.clubId = null;
  touchRoster();
  p.contract = null;
  p.listed = undefined;
  p.squadNumber = 0;
  addMessage(state, { from: 'Club Secretary', category: 'transfer', subject: `${p.first} ${p.last} released`, body: `${p.first} ${p.last} has left the club by mutual consent. Paying up his contract cost ${formatMoney(cost)}.` });
  return null;
}

/** End a loan early (player goes back to his parent club). */
export function endLoan(state: GameState, pid: number) {
  const p = state.players[pid];
  if (!p?.loan) return;
  const t = ensureTransfers(state);
  t.log.push({ season: state.season, day: state.day, playerId: p.id, name: `${p.first} ${p.last}`, from: p.clubId, to: p.loan.parentClubId, fee: 0, loan: true, loanReturn: true });
  p.clubId = p.loan.parentClubId;
  touchRoster();
  p.loan = undefined;
  p.squadNumber = freeNumber(state, p.clubId, p.position);
}

/** Respond to an AI club's offer for one of our players. */
export function respondToOffer(state: GameState, bidId: number, action: 'accept' | 'reject' | 'counter', counterFee?: number): string {
  const t = ensureTransfers(state);
  const b = t.bids.find((x) => x.id === bidId);
  if (!b || b.status !== 'pending' || b.sellerId !== state.userClubId) return 'That offer is no longer available.';
  const p = state.players[b.playerId];
  const buyer = state.clubs[b.buyerId];
  if (!p || p.clubId !== state.userClubId) { b.status = 'withdrawn'; return 'He is no longer our player.'; }
  if (action === 'reject') { b.status = 'rejected'; return `We turn down ${buyer.name}'s offer.`; }
  if (action === 'counter') {
    const fee = Math.round(counterFee ?? b.fee * 1.2);
    const max = Math.min((buyer.transferBudget ?? 0), p.value * 1.6);
    if (fee <= max) { b.fee = fee; action = 'accept'; }
    else { b.status = 'rejected'; return `${buyer.name} won't go as high as ${formatMoney(fee)} and walk away.`; }
  }
  if (!windowStatus(state).open && b.kind === 'transfer') { b.status = 'expired'; return 'The window has closed.'; }
  if (b.kind === 'loan') {
    movePlayer(state, p, buyer.id, { fee: 0, kind: 'loan', wageShare: b.wageShare });
    b.status = 'completed';
    return `${p.first} ${p.last} joins ${buyer.name} on loan until the end of the season.`;
  }
  const d = playerDemands(state, p, buyer.id, 'transfer');
  movePlayer(state, p, buyer.id, { fee: b.fee, kind: 'transfer', wage: d.wage, years: Math.min(d.maxYears, 3) });
  b.status = 'completed';
  addMessage(state, { from: 'Club Secretary', category: 'transfer', subject: `${p.first} ${p.last} sold to ${buyer.name}`, body: `${p.first} ${p.last} has joined ${buyer.name} for ${formatMoney(b.fee)}.` });
  return `${p.first} ${p.last} joins ${buyer.name} for ${formatMoney(b.fee)}.`;
}

// ---------------------------------------------------------------- AI behaviour (daily)

function bestAt(squad: Player[], pos: Position, n: number): Player[] {
  return squad.filter((p) => p.position === pos && !p.injury).sort((a, b) => b.ovr - a.ovr).slice(0, n);
}

/** Position where a club most needs strengthening, and the level of its current starter there. */
function weakestNeed(club: Club, squad: Player[]): { pos: Position; level: number } | null {
  const mean = TIERS[club.tier].ratingMean;
  let worst: { pos: Position; level: number; gap: number } | null = null;
  for (const [pos, n] of Object.entries(SQUAD_TEMPLATE) as [Position, number][]) {
    const have = bestAt(squad, pos, Math.max(1, Math.ceil(n / 2)));
    const level = have.length ? have[have.length - 1].ovr : 0;
    const gap = mean - level + (have.length < Math.ceil(n / 2) ? 15 : 0);
    if (!worst || gap > worst.gap) worst = { pos, level, gap };
  }
  return worst && worst.gap > -4 ? worst : null;
}

interface Pools { byPos: Map<RoleGroup, Player[]>; free: Player[] }

function buildPools(state: GameState): Pools {
  const byPos = new Map<RoleGroup, Player[]>();
  const free: Player[] = [];
  for (const id in state.players) {
    const p = state.players[id];
    if (p.youth || p.loan) continue;
    if (p.clubId === null) { free.push(p); continue; }
    if (p.clubId === state.userClubId) continue; // AI clubs approach the user separately
    const g = ROLE_OF[p.position];
    (byPos.get(g) ?? byPos.set(g, []).get(g)!).push(p);
  }
  return { byPos, free };
}

function aiBuy(state: GameState, rng: Rng, club: Club, pools: Pools): boolean {
  const squad = squadOf(state, club.id);
  if (squad.length >= MAX_SQUAD - 1) return false;
  const need = weakestNeed(club, squad);
  if (!need) return false;
  const budget = club.transferBudget ?? 0;
  const wageRoom = (club.wageBudget ?? 0) - wageBill(state, club.id);
  const minOvr = need.level + 2;
  // free agents first
  const freeCands = pools.free.filter((p) => (p.position === need.pos || p.secondary.includes(need.pos)) && ratingAt(p, need.pos) >= minOvr && age(state, p) <= 33);
  for (const p of rng.shuffle([...freeCands]).slice(0, 6)) {
    const d = playerDemands(state, p, club.id, 'free');
    if (d.interested && d.wage <= wageRoom) {
      movePlayer(state, p, club.id, { fee: 0, kind: 'free', wage: d.wage, years: rng.int(d.minYears, Math.min(3, d.maxYears)) });
      pools.free.splice(pools.free.indexOf(p), 1);
      return true;
    }
  }
  const cands = (pools.byPos.get(ROLE_OF[need.pos]) ?? []).filter((p) => {
    if (p.clubId === club.id || p.clubId === null) return false;
    if (p.position !== need.pos && !p.secondary.includes(need.pos)) return false;
    const st = state.clubs[p.clubId].tier;
    return ratingAt(p, need.pos) >= minOvr && st >= club.tier && st <= club.tier + 1 && p.value <= budget * 1.2 && age(state, p) <= 32;
  });
  for (const p of rng.shuffle(cands).slice(0, 8)) {
    const price = askingPrice(state, p);
    if (price > budget) continue;
    const d = playerDemands(state, p, club.id, 'transfer');
    if (!d.interested || d.wage > wageRoom) continue;
    const seller = state.clubs[p.clubId!];
    if (squadOf(state, seller.id).length <= MIN_SQUAD - 2) continue;
    movePlayer(state, p, club.id, { fee: price, kind: 'transfer', wage: d.wage, years: rng.int(d.minYears, Math.min(4, d.maxYears)) });
    const list = pools.byPos.get(ROLE_OF[p.position])!;
    list.splice(list.indexOf(p), 1);
    if (seller.id === state.userClubId) continue;
    return true;
  }
  return false;
}

function aiTrim(state: GameState, club: Club) {
  const squad = squadOf(state, club.id).sort((a, b) => a.ovr - b.ovr);
  while (squad.length > MAX_SQUAD - 1) {
    const p = squad.shift()!;
    if (p.loan) { endLoan(state, p.id); continue; }
    const t = ensureTransfers(state);
    t.log.push({ season: state.season, day: state.day, playerId: p.id, name: `${p.first} ${p.last}`, from: club.id, to: null, fee: 0 });
    p.clubId = null; p.contract = null; p.squadNumber = 0; p.listed = undefined;
    touchRoster();
  }
}

/** AI clubs bid for the user's players (more often for listed players). */
function aiOffersForUser(state: GameState, rng: Rng) {
  const t = ensureTransfers(state);
  const user = state.clubs[state.userClubId];
  const mine = squadOf(state, user.id).filter((p) => !p.loan);
  const now = DAY_KEY(state);
  for (const p of mine) {
    if (t.bids.some((b) => b.playerId === p.id && b.sellerId === user.id && b.status === 'pending')) continue;
    const good = p.ovr - TIERS[user.tier].ratingMean;
    const chance = p.listed === 'transfer' ? 0.12 : p.listed === 'loan' ? 0.1 : good > 6 ? 0.01 + good * 0.002 : 0;
    if (!rng.chance(chance)) continue;
    const loan = p.listed === 'loan';
    // a suitable club: similar or higher tier for sales, lower for loans
    const tiers = loan ? [user.tier + 1, user.tier] : [user.tier - 1, user.tier, user.tier + 1];
    const clubs = state.clubs.filter((c) => c.id !== user.id && tiers.includes(c.tier) && (c.transferBudget ?? 0) >= p.value * 0.6);
    if (!clubs.length) continue;
    const buyer = rng.pick(clubs);
    const fee = loan ? 0 : roundMoney(Math.min(buyer.transferBudget ?? 0, p.value * rng.range(p.listed ? 0.65 : 0.85, p.listed ? 1.0 : 1.25)));
    const bid: Bid = { id: t.nextId++, playerId: p.id, buyerId: buyer.id, sellerId: user.id, kind: loan ? 'loan' : 'transfer', fee, wageShare: loan ? 0.5 + rng.int(0, 5) * 0.1 : 1, status: 'pending', made: now, expires: now + BID_LIFETIME };
    t.bids.push(bid);
    addMessage(state, {
      from: 'Club Secretary', category: 'transfer', subject: loan ? `Loan offer for ${p.last}` : `${buyer.name} bid ${formatMoney(fee)} for ${p.last}`,
      body: loan
        ? `${buyer.name} would like ${p.first} ${p.last} on loan until the end of the season, paying ${Math.round(bid.wageShare * 100)}% of his wages. Reply in the Transfers tab within ${BID_LIFETIME} days.`
        : `${buyer.name} have offered ${formatMoney(fee)} for ${p.first} ${p.last} (valued at ${formatMoney(p.value)}). Accept, reject or counter in the Transfers tab within ${BID_LIFETIME} days.`,
    });
  }
}

/** Daily transfer business: scouting progress, AI deals, offers for the user, expiries. */
export function transferDaily(state: GameState, rng: Rng) {
  const t = ensureTransfers(state);
  // scouting
  for (const a of [...t.scouts]) {
    a.daysLeft--;
    if (a.daysLeft <= 0) { t.scouts.splice(t.scouts.indexOf(a), 1); finishScouting(state, a); }
  }
  const now = DAY_KEY(state);
  for (const b of t.bids) if ((b.status === 'pending' || b.status === 'countered' || b.status === 'accepted') && b.expires < now) b.status = 'expired';
  if (t.bids.length > 300) t.bids = t.bids.filter((b, i) => i > t.bids.length - 200 || b.status === 'pending' || b.status === 'accepted');

  const w = windowStatus(state);
  if (state.day === 0) addMessage(state, { from: 'Club Secretary', category: 'transfer', subject: 'The summer transfer window is open', body: `The window runs until 31 August. Our transfer budget is ${formatMoney(state.clubs[state.userClubId].transferBudget ?? 0)}. Use the Transfers tab to scout, bid and list players.` });
  if (w.open && w.daysLeft === 0) addMessage(state, { from: 'Club Secretary', category: 'transfer', subject: 'Deadline day!', body: 'The transfer window shuts tonight. Any deals need to be finished today.' });
  if (!w.open) {
    if (w.name === 'January window' && w.opensIn === 0) { /* unreachable */ }
    return;
  }
  if (w.name === 'January window' && w.daysLeft === 30) addMessage(state, { from: 'Club Secretary', category: 'transfer', subject: 'The January transfer window is open', body: 'The window runs until 31 January.' });

  const pools = buildPools(state);
  const rate = (w.name === 'Summer window' ? 0.045 : 0.022) * (w.deadlineDay ? 2 : 1);
  for (const club of state.clubs) {
    if (club.id === state.userClubId) continue;
    if (squadOf(state, club.id).length > MAX_SQUAD - 1) aiTrim(state, club);
    if (rng.chance(rate)) aiBuy(state, rng, club, pools);
  }
  aiOffersForUser(state, rng);
}

// ---------------------------------------------------------------- season end

/** End of season: loans return, contracts expire or are renewed, reminders for the user. */
export function seasonEndContracts(state: GameState, rng: Rng) {
  const t = ensureTransfers(state);
  for (const id in state.players) {
    const p = state.players[id];
    if (p.loan) {
      t.log.push({ season: state.season, day: state.day, playerId: p.id, name: `${p.first} ${p.last}`, from: p.clubId, to: p.loan.parentClubId, fee: 0, loan: true, loanReturn: true });
      p.clubId = p.loan.parentClubId;
      touchRoster();
      p.loan = undefined;
      if (p.loanYouth && state.season + 1 - p.born < 20) { p.youth = true; p.squadNumber = 0; touchRoster(); }
      p.loanYouth = undefined;
    }
  }
  const leaving: string[] = [];
  for (const id in state.players) {
    const p = state.players[id];
    if (p.clubId === null || !p.contract || p.contract.expires > state.season) continue;
    const club = state.clubs[p.clubId];
    if (p.clubId === state.userClubId) {
      if (p.youth) { p.contract.expires = state.season + 1; continue; }
      leaving.push(`${p.first} ${p.last}`);
      t.log.push({ season: state.season, day: state.day, playerId: p.id, name: `${p.first} ${p.last}`, from: p.clubId, to: null, fee: 0 });
      p.clubId = null; p.contract = null; p.squadNumber = 0; p.listed = undefined;
      touchRoster();
      continue;
    }
    // clubs over their wage budget (or in debt) let more players go
    const stretched = club.balance < 0 || wageBill(state, club.id) > (club.wageBudget ?? Infinity);
    const keep = p.youth || (importance(state, p) > (stretched ? 0.4 : 0.25) && age(state, p) < 34 && rng.chance(0.85)) || rng.chance(stretched ? 0.1 : 0.35);
    if (keep) {
      p.contract.expires = state.season + rng.int(1, 3);
      // new deals are at the going rate for the club's division (lower after a relegation)
      const going = wageFor(p.ovr, club.tier);
      p.contract.wage = stretched ? going : Math.max(Math.min(p.contract.wage, going * 1.3), going);
    } else {
      p.clubId = null; p.contract = null; p.squadNumber = 0;
      touchRoster();
    }
  }
  if (leaving.length) addMessage(state, { from: 'Club Secretary', category: 'transfer', subject: `${leaving.length} player${leaving.length > 1 ? 's' : ''} leave on free transfers`, body: `Their contracts have run out: ${leaving.join(', ')}.` });
}

/** Reminders about our expiring contracts (called on the 1st of each month). */
export function contractReminders(state: GameState) {
  const d = new Date(Date.UTC(state.season, 6, 1 + state.day));
  const m = d.getUTCMonth();
  if (m !== 0 && m !== 2 && m !== 4) return;
  const expiring = squadOf(state, state.userClubId).filter((p) => !p.loan && p.contract && p.contract.expires <= state.season);
  if (!expiring.length) return;
  addMessage(state, {
    from: 'Assistant Manager', category: 'transfer', subject: `${expiring.length} contract${expiring.length > 1 ? 's' : ''} expiring this summer`,
    body: `These players will leave for free in the summer unless we offer new deals: ${expiring.map((p) => `${p.first} ${p.last} (${p.position}, ${age(state, p)})`).join(', ')}. Open a player's profile to offer a new contract.`,
  });
}
