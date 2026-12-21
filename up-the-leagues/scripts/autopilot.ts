/**
 * A "strong human" autopilot for the user's club, used by the balance report to
 * check that a good manager can climb from the bottom to the top in 6-10 seasons.
 * It only uses the same actions the UI offers (bids, contracts, staff, buildings).
 */
import { TIERS } from '../src/game/config';
import { FACILITY_KEYS, MAX_FACILITY, maxLoan, takeLoan, baseDemand, expectedSeasonIncome, forecast, weeklyBills, buildGroundPart, canUpgradeFacility, facilityCost, upgradeFacility } from '../src/game/finance';
import { takeJob } from '../src/game/board';
import { clubPlayers } from '../src/game/squad';
import { ALL_PARTS, complianceIssues, stadiumEffects, upgradeOption } from '../src/game/stadium';
import { STAFF_ROLES, STAFF_SLOTS, clubStaff, freeSlots, hireStaff, releaseStaff, releaseStaffCost, staffPool, willJoin } from '../src/game/staff';
import { askingPrice, ensureTransfers, makeBid, offerContract, playerDemands, respondToOffer, setListed, shiftBudget, wageBill, windowStatus } from '../src/game/transfers';
import { promoteYouth, releaseYouth, youthOf } from '../src/game/youth';
import type { GameState, Player, Position } from '../src/game/types';

const NEED: Record<Position, number> = { GK: 2, LB: 2, CB: 4, RB: 2, CDM: 2, CM: 3, LM: 1, RM: 1, CAM: 1, LW: 1, RW: 1, CF: 1, ST: 2 };
const age = (s: GameState, p: Player) => s.season - p.born;

export interface BotStats { signings: number; spent: number; sales: number; earned: number; staffHired: number; builds: number; promotedYouth: number; sackings: number; loans: number }
export const botStats: BotStats = { signings: 0, spent: 0, sales: 0, earned: 0, staffHired: 0, builds: 0, promotedYouth: 0, sackings: 0, loans: 0 };

/** Value of a player to us: ability now, a bit of potential for the young. */
const worth = (s: GameState, p: Player) => p.ovr + (age(s, p) <= 23 ? Math.max(0, p.potential - p.ovr) * 0.25 : 0) - (age(s, p) >= 31 ? (age(s, p) - 30) * 1.5 : 0);

function positionDepth(s: GameState, squad: Player[]) {
  const by: Record<string, Player[]> = {};
  for (const p of squad) (by[p.position] ??= []).push(p);
  for (const k in by) by[k].sort((a, b) => worth(s, b) - worth(s, a));
  return by as Record<Position, Player[] | undefined>;
}

/** The weakest "first choice" slot: the player we most want to replace. */
function weakestSlots(s: GameState, squad: Player[]): { pos: Position; level: number }[] {
  const by = positionDepth(s, squad);
  const out: { pos: Position; level: number }[] = [];
  for (const pos of Object.keys(NEED) as Position[]) {
    const list = by[pos] ?? [];
    const starters = Math.max(1, Math.ceil(NEED[pos] / 2));
    out.push({ pos, level: list.length >= starters ? worth(s, list[starters - 1]) : 0 });
  }
  return out.sort((a, b) => a.level - b.level);
}

function tryBuy(s: GameState): boolean {
  const user = s.clubs[s.userClubId];
  const squad = clubPlayers(s, user.id);
  if (squad.length >= 30) return false;
  const needs = weakestSlots(s, squad).slice(0, 3);
  const budget = user.transferBudget ?? 0;
  const wageRoom = (user.wageBudget ?? 0) - wageBill(s, user.id);
  const t = ensureTransfers(s);
  const cands: { p: Player; fee: number; gain: number }[] = [];
  for (const id in s.players) {
    const p = s.players[id];
    const need = needs.find((n) => n.pos === p.position);
    if (!need || p.youth || p.clubId === user.id || p.loan || p.injury) continue;
    if (age(s, p) > 31) continue;
    const gain = worth(s, p) - need.level;
    if (gain < 3) continue;
    const fee = p.clubId === null ? 0 : askingPrice(s, p);
    if (fee > budget) continue;
    const d = playerDemands(s, p, user.id, p.clubId === null ? 'free' : 'transfer');
    if (!d.interested || d.wage > wageRoom) continue;
    if (t.bids.some((b) => b.playerId === p.id && b.buyerId === user.id && b.status !== 'pending' && b.made > (s.season * 400 + s.day) - 30)) continue;
    cands.push({ p, fee, gain });
  }
  // best improvement per pound, with a floor so we do not only buy cheap fillers
  cands.sort((a, b) => b.gain / Math.sqrt(1 + b.fee / 1000) - a.gain / Math.sqrt(1 + a.fee / 1000));
  for (const c of cands.slice(0, 4)) {
    const p = c.p;
    const kind = p.clubId === null ? 'free' : 'transfer';
    if (kind === 'transfer') {
      const r = makeBid(s, p.id, c.fee, 'transfer');
      if (r.result !== 'accepted') continue;
    }
    const d = playerDemands(s, p, user.id, kind);
    const years = Math.min(d.maxYears, Math.max(d.minYears, age(s, p) <= 26 ? 4 : 2));
    const r = offerContract(s, p.id, { wage: d.wage, years, releaseClause: null }, kind);
    if (r.result === 'signed') {
      botStats.signings++; botStats.spent += c.fee;
      return true;
    }
  }
  return false;
}

/** Sell or release dead weight so wages go to better players. */
function trim(s: GameState) {
  const user = s.clubs[s.userClubId];
  const squad = clubPlayers(s, user.id).filter((p) => !p.loan);
  const by = positionDepth(s, squad);
  for (const pos of Object.keys(NEED) as Position[]) {
    const list = by[pos] ?? [];
    for (const p of list.slice(NEED[pos])) if (!p.listed) setListed(s, p.id, 'transfer');
  }
  if (spare(s) < 0) {
    const top11 = new Set(squad.sort((a, c) => worth(s, c) - worth(s, a)).slice(0, 11).map((p) => p.id));
    for (const p of squad) if (!top11.has(p.id) && !p.listed && (p.contract?.wage ?? 0) > 0) setListed(s, p.id, 'transfer');
  }
  // answer offers: sell anyone listed; sell stars only for big money
  const t = ensureTransfers(s);
  for (const b of t.bids.filter((x) => x.sellerId === user.id && x.status === 'pending')) {
    const p = s.players[b.playerId];
    const listed = p.listed === 'transfer';
    const regular = clubPlayers(s, user.id).sort((a, c) => worth(s, c) - worth(s, a)).slice(0, 14).includes(p);
    const broke = spare(s) < 0 && !clubPlayers(s, user.id).sort((a, c) => worth(s, c) - worth(s, a)).slice(0, 11).includes(p);
    const accept = b.kind === 'transfer' && (broke || (listed && !regular) || (b.fee >= p.value * 2.5 && b.fee >= (user.transferBudget ?? 0) * 0.5));
    respondToOffer(s, b.id, accept ? 'accept' : 'reject');
    if (accept) { botStats.sales++; botStats.earned += b.fee; }
  }
}

function renewals(s: GameState) {
  const user = s.clubs[s.userClubId];
  const squad = clubPlayers(s, user.id).filter((p) => !p.loan && p.contract && p.contract.expires <= s.season);
  const by = positionDepth(s, clubPlayers(s, user.id));
  for (const p of squad) {
    const rank = (by[p.position] ?? []).indexOf(p);
    if (rank < 0 || rank >= NEED[p.position] || age(s, p) >= 33) continue;
    const d = playerDemands(s, p, user.id, 'renew');
    if (!d.interested) continue;
    const raise = d.wage - (p.contract?.wage ?? 0);
    if (raise > 0 && wageBill(s, user.id) + raise > (expectedSeasonIncome(s, user) * 0.65) / 52) continue;
    offerContract(s, p.id, { wage: d.wage, years: Math.min(d.maxYears, 3), releaseClause: null }, 'renew');
  }
}

function staff(s: GameState) {
  const user = s.clubs[s.userClubId];
  for (const role of STAFF_ROLES) {
    const pool = staffPool(s, role).filter((x) => willJoin(s, x, user.id).ok).sort((a, b) => b.rating - a.rating);
    for (const cand of pool) {
      if (cand.wage * 52 > Math.max(0, spare(s)) * 0.3) continue;
      if (freeSlots(s, user.id, role) > 0) { if (!hireStaff(s, cand.id)) botStats.staffHired++; continue; }
      const mine = clubStaff(s, user.id).filter((x) => x.role === role).sort((a, b) => a.rating - b.rating);
      const worst = mine[0];
      if (worst && cand.rating >= worst.rating + 10 && releaseStaffCost(s, worst) < user.balance * 0.05 && mine.length >= STAFF_SLOTS[role]) {
        releaseStaff(s, worst.id, (amt) => { user.balance -= amt; });
        if (!hireStaff(s, cand.id)) botStats.staffHired++;
      }
      break;
    }
  }
}

/** Money we can spend on one-off things and still finish the season comfortably in credit. */
function spare(s: GameState): number {
  const user = s.clubs[s.userClubId];
  let end: number;
  if (s.offseason) {
    // summer: next season's bills against next season's income
    const b = weeklyBills(s, user);
    end = user.balance + expectedSeasonIncome(s, user) - 52 * (b.wages + b.staff + b.upkeep + b.interest + b.loan);
    end = Math.min(user.balance, end);
  } else end = Math.min(user.balance, forecast(s).endBalance);
  return end - expectedSeasonIncome(s, user) * 0.2;
}

function build(s: GameState) {
  const user = s.clubs[s.userClubId];
  const money = spare(s);
  // facilities: training first, then academy / recruitment, medical
  for (const k of ['training', 'youthRecruitment', 'academy', 'medical'] as const) {
    const next = user.facilities[k] + 1;
    if (money <= 0) break;
    if (next > MAX_FACILITY || canUpgradeFacility(s, user.id, k)) continue;
    if (money > facilityCost(next) * 3) { if (!upgradeFacility(s, user.id, k)) botStats.builds++; break; }
  }
  // the ground: compliance first, then capacity when it is getting full
  const g = user.ground;
  if (!g) return;
  const cap = stadiumEffects(g).capacity;
  const demand = baseDemand(s, user, null);
  const issues = complianceIssues(g, user.tier).length > 0;
  if (!issues && demand < cap * 0.9) return;
  const opts = ALL_PARTS.map((part) => upgradeOption(g, part, user.tier)).filter((o) => o.to && !o.locked && (o.capacityGain > 0 || issues));
  opts.sort((a, b) => (b.capacityGain + b.incomeGain * 0.02) / Math.max(1, b.to!.cost) - (a.capacityGain + a.incomeGain * 0.02) / Math.max(1, a.to!.cost));
  let started = 0;
  for (const o of opts) {
    if (started >= 3) break;
    if (o.to!.cost > Math.max(money * (issues ? 1 : 0.5), user.balance * 0.35)) continue;
    if (!buildGroundPart(s, o.part)) { botStats.builds++; started++; }
  }
}

function youth(s: GameState) {
  const user = s.clubs[s.userClubId];
  const squad = clubPlayers(s, user.id);
  const median = [...squad].map((p) => p.ovr).sort((a, b) => a - b)[Math.floor(squad.length / 2)] ?? 0;
  for (const p of youthOf(s, user.id)) {
    if (squad.length >= 28) break;
    if (p.ovr >= median - 4 || (p.potential >= TIERS[Math.max(0, user.tier - 2)].ratingMean + 5 && age(s, p) >= 17)) {
      if (!promoteYouth(s, p.id)) botStats.promotedYouth++;
    }
  }
  // keep the youth squad lean
  const ys = youthOf(s, user.id).sort((a, b) => a.potential - b.potential);
  for (const p of ys.slice(0, Math.max(0, ys.length - 16))) releaseYouth(s, p.id);
}

/** Call once a day before advancing the game. */
export function autopilot(s: GameState) {
  if (s.careerOver) return;
  if (s.jobHunt) {
    botStats.sackings++;
    const best = [...s.jobHunt.offers].sort((a, b) => s.clubs[a.clubId].tier - s.clubs[b.clubId].tier || s.clubs[b.clubId].reputation - s.clubs[a.clubId].reputation)[0];
    if (best) takeJob(s, best.clubId);
    return;
  }
  const user = s.clubs[s.userClubId];
  if (s.press && !s.press.done) s.press.skipped = true;
  const w = windowStatus(s);
  // budget: put spare transfer money into wages if the wage budget is the bottleneck
  if (w.open && s.day % 3 === 0) {
    const wageRoom = (user.wageBudget ?? 0) - wageBill(s, user.id);
    // ...but never let wages run past about 70% of what the club earns
    const wageCap = (expectedSeasonIncome(s, user) * 0.6) / 52;
    if (wageRoom < 300 && (user.transferBudget ?? 0) > 50_000 && wageBill(s, user.id) + 300 < wageCap && spare(s) > 300 * 52) shiftBudget(s, 300);
    trim(s);
    for (let i = 0; i < 2; i++) if (!tryBuy(s)) break;
  } else if (s.day % 7 === 0) {
    // outside the window: free agents still sign, offers still arrive
    trim(s);
    tryBuy(s);
  }
  // in the red: a human would answer the board's final warning with a bank loan
  if (user.balance < 0 && !user.finance?.loan) {
    const amount = Math.min(maxLoan(s, user.id), Math.round((-user.balance + 100_000) / 10_000) * 10_000);
    if (!takeLoan(s, amount)) botStats.loans++;
  }
  if (s.day % 30 === 5) { staff(s); renewals(s); }
  if (s.day % 10 === 3) build(s);
  if (s.day % 30 === 20) youth(s);
}

export const _internal = { FACILITY_KEYS };
