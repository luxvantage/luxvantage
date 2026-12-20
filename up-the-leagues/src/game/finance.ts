import { staffWageBill } from './staff';
// Club finances: match-day income, season tickets, TV, sponsors, merchandise, prize money,
// weekly bills, bank loans, facility upgrades and stadium expansion.
//
// Every money movement goes through addMoney() so it lands in the club's ledgers
// (current period, month and season) as well as the balance.

import { RELEGATION, TIER_NAMES, TIERS } from './config';
import { formatMoney, roundMoney } from './economy';
import { dayToDate } from './fixtures';
import { addMessage } from './inbox';
import { clamp, Rng } from './rng';
import { advanceBuilds, levelInfo, openingHappiness, partName, stadiumEffects, startBuild, type PartId } from './stadium';
import type { Club, Facilities, Fixture, GameState } from './types';

// ---------------------------------------------------------------- types

export type IncomeCat = 'gate' | 'seasonTickets' | 'tv' | 'prize' | 'promotion' | 'cup' | 'sponsor' | 'merch' | 'transfers' | 'loan' | 'other';
export type ExpenseCat = 'wages' | 'staff' | 'transfers' | 'facilities' | 'upkeep' | 'interest' | 'loanRepay' | 'other';

export const INCOME_LABELS: Record<IncomeCat, string> = {
  gate: 'Match-day tickets', seasonTickets: 'Season tickets', tv: 'TV money', prize: 'League prize money', promotion: 'Promotion bonus & board support', cup: 'Cup money',
  sponsor: 'Sponsorship', merch: 'Merchandise', transfers: 'Player sales', loan: 'Bank loans', other: 'Other',
};
export const EXPENSE_LABELS: Record<ExpenseCat, string> = {
  wages: 'Player wages', staff: 'Staff wages', transfers: 'Transfer fees', facilities: 'Building work', upkeep: 'Ground & facility upkeep',
  interest: 'Interest', loanRepay: 'Loan repayments', other: 'Other',
};

export interface Ledger { in: Partial<Record<IncomeCat, number>>; out: Partial<Record<ExpenseCat, number>> }

export interface SponsorDeal {
  name: string;
  /** paid per season, in ten monthly instalments (August to May) */
  perSeason: number;
  /** seasons left including the current one */
  years: number;
  bonus?: { amount: number; condition: 'promotion' | 'topSix' };
  kind: 'steady' | 'long' | 'bonus';
}

export interface Loan { principal: number; weekly: number; rate: number; weeksLeft: number; taken: number }

export interface FacilityBuild { facility: keyof Facilities; level: number; days: number; daysLeft: number; cost: number }
export interface Expansion { seats: number; days: number; daysLeft: number; cost: number }

export interface HomeGameRecord { day: number; fixtureId: number; opp: number; comp: Fixture['comp']; attendance: number; capacity: number; gate: number; spend: number }

export interface ClubFinance {
  ticketPrice: number;
  seasonTicketPrice: number;
  /** season-ticket holders this season (sold on 1 August) */
  seasonTickets: number;
  /** ticket price at the start of the season, to measure rises */
  priceAtStart: number;
  sponsor: SponsorDeal | null;
  /** offers waiting for the user to choose (summer) */
  sponsorOffers?: SponsorDeal[];
  season: Ledger;
  lastSeason?: Ledger;
  month: Ledger;
  lastMonth?: Ledger;
  /** money since the last league matchday */
  period: Ledger;
  /** closed periods, newest last (user club only) */
  periods?: { day: number; label: string; ledger: Ledger }[];
  /** weekly balance points (user club only) */
  balanceLog?: { season: number; day: number; balance: number }[];
  homeGames?: HomeGameRecord[];
  loan: Loan | null;
  builds: FacilityBuild[];
  expansion: Expansion | null;
  /** exponential average of points per game (drives crowds and fan mood) */
  form: number;
  attSum: number;
  attGames: number;
  /** last season's average league crowd */
  lastAvgCrowd?: number;
  /** after a promotion: the board covers shortfalls this season, up to `left` */
  promotionCover?: { season: number; left: number };
  /** stadium upgrades that finished, waiting for their opening ceremony (user) */
  ceremonies?: PartId[];
}

const emptyLedger = (): Ledger => ({ in: {}, out: {} });

// ---------------------------------------------------------------- tunables

/** reference adult match-day ticket price by tier */
export const REF_PRICE = [30, 20, 14, 10, 8];
const TIER_CROWD = [1.15, 1.1, 1.2, 1.0, 1.0];
/** TV money per season */
export const TV_MONEY = [8_000_000, 1_000_000, 320_000, 150_000, 70_000];
/** league prize pot, shared by finishing position */
export const PRIZE_POT = [12_000_000, 1_200_000, 250_000, 60_000, 15_000];
const SPONSOR_BASE = [4_000_000, 800_000, 250_000, 70_000, 25_000];
const MERCH_PER_FAN = [40, 12, 6, 4, 3];
/** ground upkeep per seat per week, for clubs without a stadium-builder ground */
const UPKEEP_PER_SEAT = [0.5, 0.35, 0.25, 0.2, 0.15];
const SPEND_PER_FAN = [5, 3.5, 2.5, 1.8, 1.2];
/** cost per new seat in a stadium expansion */
const SEAT_COST = [2500, 1200, 700, 400, 250];
/** cup prize for winning each round (index = round won); final runner-up gets RUNNER_UP */
export const CUP_PRIZE = [2_000, 5_000, 10_000, 25_000, 60_000, 150_000, 500_000];
const CUP_RUNNER_UP = 200_000;
const PLAYOFF_FINAL_PURSE = [0, 2_000_000, 500_000, 120_000, 40_000];
export const LOAN_RATE = 0.07;
/** One-off payment for winning promotion INTO this tier (index = new tier). */
export const PROMOTION_BONUS = [12_000_000, 2_500_000, 600_000, 200_000, 0];
const LOAN_WEEKS = 156;
const OVERDRAFT_RATE = 0.12;

// ---------------------------------------------------------------- setup

export function defaultSeasonTicketPrice(tier: number) { return roundMoney(REF_PRICE[tier] * 19 * 0.75); }

export function newClubFinance(club: Club): ClubFinance {
  return {
    ticketPrice: REF_PRICE[club.tier],
    seasonTicketPrice: defaultSeasonTicketPrice(club.tier),
    seasonTickets: 0,
    priceAtStart: REF_PRICE[club.tier],
    sponsor: null,
    season: emptyLedger(),
    month: emptyLedger(),
    period: emptyLedger(),
    loan: null,
    builds: [],
    expansion: null,
    form: 1.35,
    attSum: 0,
    attGames: 0,
  };
}

/** The club's finances, created on first use (older saves have none). */
export function fin(state: GameState, clubId: number): ClubFinance {
  const club = state.clubs[clubId];
  if (!club.finance) {
    club.finance = newClubFinance(club);
    if (clubId === state.userClubId) Object.assign(club.finance, { periods: [], balanceLog: [], homeGames: [], ceremonies: [] });
  }
  return club.finance;
}

export function addMoney(state: GameState, clubId: number, dir: 'in', cat: IncomeCat, amount: number): void;
export function addMoney(state: GameState, clubId: number, dir: 'out', cat: ExpenseCat, amount: number): void;
export function addMoney(state: GameState, clubId: number, dir: 'in' | 'out', cat: IncomeCat | ExpenseCat, amount: number) {
  if (!amount) return;
  const club = state.clubs[clubId];
  const f = fin(state, clubId);
  club.balance = Math.round(club.balance + (dir === 'in' ? amount : -amount));
  for (const l of [f.season, f.month, f.period]) {
    const side = l[dir] as Record<string, number>;
    side[cat] = Math.round((side[cat] ?? 0) + amount);
  }
}

export const ledgerTotal = (l: Ledger | undefined, dir: 'in' | 'out') =>
  l ? Object.values(l[dir]).reduce((a, b) => a + (b ?? 0), 0) : 0;

// ---------------------------------------------------------------- crowds

/** How many people would come to a typical home game, before price, form and capacity. */
export function supporters(club: Club): number {
  return 390 * Math.exp(0.0535 * club.reputation) * TIER_CROWD[club.tier];
}

/** Multiplier on demand from the ticket price. Steeper above the going rate. */
export function priceEffect(price: number, tier: number): number {
  const r = REF_PRICE[tier] / Math.max(1, price);
  return clamp(r >= 1 ? Math.pow(r, 1.3) : Math.pow(r, 2.2), 0.05, 1.6);
}

export interface GroundStats { capacity: number; attendanceMult: number; gateMult: number; spendPerFan: number; perMatch: number; upkeepWeekly: number }

export function groundStats(club: Club): GroundStats {
  if (club.ground) {
    const fx = stadiumEffects(club.ground);
    return { capacity: fx.capacity, attendanceMult: fx.attendanceMult, gateMult: fx.gateMult, spendPerFan: fx.spendPerFan, perMatch: fx.perMatchIncome, upkeepWeekly: fx.upkeepWeekly };
  }
  const lvl = club.facilities.stadium;
  return {
    capacity: club.stadium.capacity,
    attendanceMult: 1,
    gateMult: 1,
    spendPerFan: SPEND_PER_FAN[club.tier] * (0.6 + lvl * 0.08),
    perMatch: 0,
    upkeepWeekly: Math.round(club.stadium.capacity * UPKEEP_PER_SEAT[club.tier] * (0.8 + lvl * 0.04)),
  };
}

const happinessMult = (club: Club) => 0.75 + club.fanHappiness / 200;
const formMult = (f: ClubFinance) => 0.85 + 0.11 * f.form;

/** Fans who'd come with no price effect: supporters × form × mood × opponent pull. */
export function baseDemand(state: GameState, club: Club, opp: Club | null): number {
  const f = fin(state, club.id);
  const pull = opp ? 1 + clamp((opp.reputation - club.reputation) / 150, -0.15, 0.25) : 1;
  return supporters(club) * formMult(f) * happinessMult(club) * pull * groundStats(club).attendanceMult;
}

export interface CrowdEstimate { attendance: number; holders: number; payers: number; gate: number; spend: number; capacity: number }

/** Crowd and takings for a home game (no randomness: the caller adds noise). */
export function estimateCrowd(state: GameState, club: Club, opp: Club | null, comp: Fixture['comp'] = 'league', price?: number, round = 0): CrowdEstimate {
  const f = fin(state, club.id);
  const g = groundStats(club);
  const p = price ?? f.ticketPrice;
  const cap = g.capacity;
  let d = baseDemand(state, club, opp);
  let holders = 0;
  if (comp === 'league') {
    holders = Math.min(cap, Math.round(f.seasonTickets * 0.93));
  } else if (comp === 'cup') d *= round <= 2 ? 0.75 : round >= 5 ? 1.25 : 1;
  else if (comp === 'playoff') d *= 1.3;
  const walkUp = Math.max(0, d - holders) * priceEffect(p, club.tier);
  const attendance = Math.round(Math.min(cap, holders + walkUp));
  const payers = Math.max(0, attendance - holders);
  return { attendance, holders, payers, capacity: cap, gate: Math.round(payers * p * g.gateMult), spend: Math.round(attendance * g.spendPerFan + g.perMatch) };
}

/** Season-ticket sales at a given price (sold on 1 August). */
export function seasonTicketSales(state: GameState, club: Club, price?: number): number {
  const f = fin(state, club.id);
  const p = price ?? f.seasonTicketPrice;
  const ref = defaultSeasonTicketPrice(club.tier) / 0.75 * 0.75;
  const share = clamp(0.4 * Math.pow(ref / Math.max(1, p), ref / p >= 1 ? 1.2 : 2.4), 0, 0.7);
  const demand = supporters(club) * happinessMult(club) * groundStats(club).attendanceMult;
  return Math.round(Math.min(groundStats(club).capacity * 0.6, demand * share));
}

// ---------------------------------------------------------------- match days

/** Gate money, fan mood and form after a fixture has been played. */
export function matchdayFinance(state: GameState, rng: Rng, fx: Fixture) {
  const r = fx.result;
  if (!r) return;
  const home = state.clubs[fx.home], away = state.clubs[fx.away];
  const fh = fin(state, home.id), fa = fin(state, away.id);

  if (fx.neutral) {
    // finals at a neutral ground: a fixed purse plus a share of a big crowd
    const crowd = Math.round(Math.min(60_000, (supporters(home) + supporters(away)) * 1.6) * rng.range(0.9, 1.05));
    r.attendance = crowd;
    const purse = fx.comp === 'playoff' ? PLAYOFF_FINAL_PURSE[fx.tier] ?? 0 : Math.round(crowd * REF_PRICE[Math.min(home.tier, away.tier)] * 0.4);
    for (const c of [home, away]) addMoney(state, c.id, 'in', fx.comp === 'cup' ? 'cup' : 'prize', Math.round(purse / 2));
    r.gate = Math.round(purse / 2);
  } else {
    const est = estimateCrowd(state, home, away, fx.comp, undefined, fx.round);
    const noise = rng.range(0.92, 1.06);
    const attendance = Math.round(Math.min(est.capacity, est.holders + (est.attendance - est.holders) * noise));
    const payers = Math.max(0, attendance - est.holders);
    const g = groundStats(home);
    const gate = Math.round(payers * fh.ticketPrice * g.gateMult);
    const spend = Math.round(attendance * g.spendPerFan + g.perMatch);
    r.attendance = attendance;
    r.gate = gate;
    if (fx.comp === 'cup') {
      // cup gates are shared between the two clubs
      addMoney(state, home.id, 'in', 'cup', Math.round(gate / 2));
      addMoney(state, away.id, 'in', 'cup', gate - Math.round(gate / 2));
    } else addMoney(state, home.id, 'in', 'gate', gate);
    addMoney(state, home.id, 'in', 'other', spend);
    if (fx.comp === 'league') { fh.attSum += attendance; fh.attGames++; }
    // fans grumble about expensive tickets and enjoy cheap ones
    const rel = fh.ticketPrice / REF_PRICE[home.tier];
    if (rel > 1.15) home.fanHappiness -= (rel - 1.15) * 3;
    else if (rel < 0.85) home.fanHappiness += 0.4;
    if (home.id === state.userClubId) {
      fh.homeGames ??= [];
      fh.homeGames.push({ day: fx.day, fixtureId: fx.id, opp: away.id, comp: fx.comp, attendance, capacity: est.capacity, gate, spend });
      if (fh.homeGames.length > 40) fh.homeGames.shift();
    }
  }
  // form and mood for both sides
  for (const [c, f, gf, ga] of [[home, fh, r.hg, r.ag], [away, fa, r.ag, r.hg]] as const) {
    const pts = gf > ga ? 3 : gf === ga ? 1 : 0;
    f.form = f.form * 0.8 + pts * 0.2;
    c.fanHappiness += pts === 3 ? 1.5 : pts === 0 ? -1.5 : 0;
    c.fanHappiness += (60 - c.fanHappiness) * 0.03;
    c.fanHappiness = clamp(c.fanHappiness, 0, 100);
  }
}

/** Close the money period at a league matchday (user club keeps a log). */
export function closePeriod(state: GameState, label: string) {
  for (const club of state.clubs) {
    const f = fin(state, club.id);
    if (club.id === state.userClubId) {
      f.periods ??= [];
      f.periods.push({ day: state.day, label, ledger: f.period });
      if (f.periods.length > 60) f.periods.shift();
    }
    f.period = emptyLedger();
  }
}

// ---------------------------------------------------------------- weekly & monthly

export function staffBill(state: GameState, club: Club): number { return staffWageBill(state, club.id); }

export function facilityUpkeep(club: Club): number {
  const f = club.facilities;
  return (['training', 'academy', 'youthRecruitment', 'medical'] as const).reduce((a, k) => a + facilityLevelUpkeep(f[k]), 0);
}
export const facilityLevelUpkeep = (lvl: number) => Math.round(20 * Math.pow(1.55, lvl));

/** All wage bills in one pass over the players. */
export function allWageBills(state: GameState): Map<number, number> {
  const bills = new Map<number, number>();
  const add = (id: number, v: number) => bills.set(id, (bills.get(id) ?? 0) + v);
  for (const id in state.players) {
    const p = state.players[id];
    if (!p.contract || p.clubId === null) continue;
    if (p.loan) { add(p.clubId, p.contract.wage * p.loan.wageShare); add(p.loan.parentClubId, p.contract.wage * (1 - p.loan.wageShare)); }
    else add(p.clubId, p.contract.wage);
  }
  return bills;
}

export interface WeeklyBills { wages: number; staff: number; upkeep: number; loan: number; interest: number }

export function weeklyBills(state: GameState, club: Club, wages?: number): WeeklyBills {
  const f = fin(state, club.id);
  const w = wages ?? allWageBills(state).get(club.id) ?? 0;
  const loanInterest = f.loan ? Math.round(f.loan.principal * f.loan.rate / 52) : 0;
  const overdraft = club.balance < 0 ? Math.round(-club.balance * OVERDRAFT_RATE / 52) : 0;
  return {
    wages: Math.round(w),
    staff: staffBill(state, club),
    upkeep: groundStats(club).upkeepWeekly + facilityUpkeep(club),
    loan: f.loan ? Math.min(f.loan.weekly - loanInterest, f.loan.principal) : 0,
    interest: loanInterest + overdraft,
  };
}

function payWeek(state: GameState) {
  const bills = allWageBills(state);
  for (const club of state.clubs) {
    const f = fin(state, club.id);
    const b = weeklyBills(state, club, bills.get(club.id) ?? 0);
    addMoney(state, club.id, 'out', 'wages', b.wages);
    addMoney(state, club.id, 'out', 'staff', b.staff);
    addMoney(state, club.id, 'out', 'upkeep', b.upkeep);
    addMoney(state, club.id, 'out', 'interest', b.interest);
    if (f.loan) {
      addMoney(state, club.id, 'out', 'loanRepay', b.loan);
      f.loan.principal -= b.loan;
      f.loan.weeksLeft--;
      if (f.loan.principal <= 0 || f.loan.weeksLeft <= 0) {
        f.loan = null;
        if (club.id === state.userClubId) addMessage(state, { from: 'Bank', category: 'finance', subject: 'Loan repaid', body: 'The final repayment has gone through. The club is free of bank debt.' });
      }
    }
    if (club.id === state.userClubId) {
      f.balanceLog ??= [];
      f.balanceLog.push({ season: state.season, day: state.day, balance: club.balance });
      if (f.balanceLog.length > 260) f.balanceLog.shift();
    }
  }
}

const SEASON_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]; // months since July: Aug (1) ... May (10)

function payMonth(state: GameState, monthIndex: number) {
  if (!SEASON_MONTHS.includes(monthIndex)) return;
  for (const club of state.clubs) {
    const f = fin(state, club.id);
    addMoney(state, club.id, 'in', 'tv', Math.round(TV_MONEY[club.tier] / 10));
    if (f.sponsor) addMoney(state, club.id, 'in', 'sponsor', Math.round(f.sponsor.perSeason / 10));
    addMoney(state, club.id, 'in', 'merch', Math.round(supporters(club) * MERCH_PER_FAN[club.tier] / 10 * (0.8 + club.fanHappiness / 250)));
  }
}

function monthReport(state: GameState, monthName: string) {
  const club = state.clubs[state.userClubId];
  const f = fin(state, club.id);
  const i = ledgerTotal(f.month, 'in'), o = ledgerTotal(f.month, 'out');
  const top = (Object.entries(f.month.out) as [ExpenseCat, number][]).sort((a, b) => b[1] - a[1])[0];
  addMessage(state, {
    from: 'Finance Director', category: 'finance', subject: `Accounts for ${monthName}: ${i - o >= 0 ? 'profit' : 'loss'} of ${formatMoney(Math.abs(i - o))}`,
    body: `Money in: ${formatMoney(i)}. Money out: ${formatMoney(o)}${top ? ` (the biggest cost was ${EXPENSE_LABELS[top[0]].toLowerCase()}, ${formatMoney(top[1])})` : ''}. The balance is now ${formatMoney(club.balance)}.${club.balance < 0 ? ' We are overdrawn and paying interest: the board wants this fixed.' : ''}`,
  });
}

// ---------------------------------------------------------------- daily hook

/** Called every day from processDay (before the day counter moves on). */
export function financeDaily(state: GameState, rng: Rng) {
  if (state.day === 31) sellSeasonTickets(state); // 1 August
  if (state.day % 7 === 4) payWeek(state);
  progressBuilds(state);
  void rng;
}

/** Called on the first of each month (after the day counter moved on). */
export function financeMonthly(state: GameState) {
  const date = dayToDate(state.season, state.day);
  const prev = new Date(date.getTime() - 86400000);
  const monthIndex = (prev.getUTCMonth() + 12 - 6) % 12; // July = 0
  payMonth(state, monthIndex);
  monthReport(state, prev.toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' }));
  for (const club of state.clubs) { const f = fin(state, club.id); f.lastMonth = f.month; f.month = emptyLedger(); }
}

function sellSeasonTickets(state: GameState) {
  for (const club of state.clubs) {
    const f = fin(state, club.id);
    if (club.id === state.userClubId && f.sponsorOffers?.length) chooseSponsor(state, 0, true);
    f.seasonTickets = seasonTicketSales(state, club);
    addMoney(state, club.id, 'in', 'seasonTickets', f.seasonTickets * f.seasonTicketPrice);
    if (club.id === state.userClubId) {
      addMessage(state, { from: 'Ticket Office', category: 'finance', subject: `${f.seasonTickets.toLocaleString()} season tickets sold`, body: `We sold ${f.seasonTickets.toLocaleString()} season tickets at ${formatMoney(f.seasonTicketPrice)}, bringing in ${formatMoney(f.seasonTickets * f.seasonTicketPrice)}. Match-day tickets for everyone else cost ${formatMoney(f.ticketPrice)}.` });
    }
  }
}

function progressBuilds(state: GameState) {
  for (const club of state.clubs) {
    const f = club.finance;
    if (!f) continue;
    for (const b of f.builds) b.daysLeft--;
    for (const b of f.builds.filter((x) => x.daysLeft <= 0)) {
      club.facilities[b.facility] = b.level;
      if (club.id === state.userClubId) addMessage(state, { from: 'Club Secretary', category: 'finance', subject: `${FACILITY_INFO[b.facility].label} upgraded`, body: `Work on the ${FACILITY_INFO[b.facility].label.toLowerCase()} is finished: it is now level ${b.level}. ${FACILITY_INFO[b.facility].effect}` });
    }
    f.builds = f.builds.filter((x) => x.daysLeft > 0);
    if (f.expansion && --f.expansion.daysLeft <= 0) {
      club.stadium.capacity += f.expansion.seats;
      if (club.id === state.userClubId) addMessage(state, { from: 'Club Secretary', category: 'finance', subject: 'Stadium expansion opens', body: `${f.expansion.seats.toLocaleString()} new seats are open. ${club.stadium.name} now holds ${club.stadium.capacity.toLocaleString()}.` });
      club.fanHappiness = clamp(club.fanHappiness + 4, 0, 100);
      f.expansion = null;
    }
    if (club.ground) {
      const done = club.ground.builds.length ? advanceBuilds(club.ground, 1) : [];
      club.stadium.capacity = stadiumEffects(club.ground).capacity;
      club.stadium.name = club.ground.name;
      for (const b of done) {
        const rise = Math.max(0, (f.ticketPrice / f.priceAtStart - 1) * 100);
        club.fanHappiness = clamp(club.fanHappiness + openingHappiness(b.part, b.level, rise), 0, 100);
        if (club.id === state.userClubId) {
          (f.ceremonies ??= []).push(b.part);
          addMessage(state, { from: 'Club Secretary', category: 'finance', subject: `${partName(club.ground, b.part)}: ${levelInfo(club.ground, b.part, b.level)?.name ?? 'upgrade'} finished`, body: `The builders are done. Open the stadium screen for the opening ceremony. The ground now holds ${club.stadium.capacity.toLocaleString()}.` });
        }
      }
    }
  }
}

// ---------------------------------------------------------------- season start & end

const SPONSOR_FIRST = ['Kestrel', 'Northgate', 'Brightwater', 'Hollin', 'Redcastle', 'Larchmont', 'Fenwick', 'Ashby', 'Copperleaf', 'Granby', 'Maple & Moss', 'Saltmarsh', 'Thornbury', 'Bluehaven', 'Oakridge', 'Whitlow'];
const SPONSOR_SECOND = ['Insurance', 'Building Supplies', 'Motors', 'Brewery', 'Logistics', 'Bakeries', 'Energy', 'Holidays', 'Solicitors', 'Plumbing', 'Bank', 'Fresh Foods', 'Electrics', 'Estates', 'Coaches', 'Print'];

export function sponsorValue(club: Club): number {
  const [lo, hi] = TIERS[club.tier].reputation;
  const within = clamp((club.reputation - lo) / Math.max(1, hi - lo), 0, 1);
  const ground = club.ground ? stadiumEffects(club.ground).sponsorMult : 1;
  return roundMoney(SPONSOR_BASE[club.tier] * (0.6 + 0.8 * within) * ground);
}

function makeOffers(rng: Rng, club: Club): SponsorDeal[] {
  const base = sponsorValue(club);
  const name = () => `${rng.pick(SPONSOR_FIRST)} ${rng.pick(SPONSOR_SECOND)}`;
  return [
    { kind: 'steady', name: name(), perSeason: roundMoney(base * rng.range(0.95, 1.05)), years: 1 },
    { kind: 'long', name: name(), perSeason: roundMoney(base * rng.range(1.08, 1.15)), years: 3 },
    { kind: 'bonus', name: name(), perSeason: roundMoney(base * 0.65), years: 1, bonus: { amount: roundMoney(base * rng.range(0.9, 1.2)), condition: club.tier === 0 ? 'topSix' : 'promotion' } },
  ];
}

export function chooseSponsor(state: GameState, index: number, auto = false) {
  const f = fin(state, state.userClubId);
  const deal = f.sponsorOffers?.[index];
  if (!deal) return;
  f.sponsor = deal;
  f.sponsorOffers = undefined;
  addMessage(state, { from: 'Commercial Director', category: 'finance', subject: `${deal.name} sign as our sponsor`, body: `${auto ? 'You didn\'t pick a sponsor before the deadline, so we went with the first offer. ' : ''}${deal.name} will pay ${formatMoney(deal.perSeason)} a season for ${deal.years} season${deal.years > 1 ? 's' : ''}${deal.bonus ? `, plus ${formatMoney(deal.bonus.amount)} if we ${deal.bonus.condition === 'promotion' ? 'win promotion' : 'finish in the top six'}` : ''}.` });
}

/** Ledger rollover, prices, sponsors and AI building decisions for the season in state.season. */
export function newSeasonFinance(state: GameState) {
  const rng = new Rng(state);
  for (const club of state.clubs) {
    const f = fin(state, club.id);
    f.lastSeason = f.season;
    f.season = emptyLedger();
    f.seasonTickets = 0;
    if (f.attGames) f.lastAvgCrowd = Math.round(f.attSum / f.attGames);
    f.attSum = 0; f.attGames = 0;
    if (club.id === state.userClubId) {
      f.homeGames = [];
      f.priceAtStart = f.ticketPrice;
      if (f.sponsor && f.sponsor.years > 1) { f.sponsor.years--; f.sponsorOffers = undefined; }
      else { f.sponsor = null; f.sponsorOffers = makeOffers(rng, club); }
    } else {
      f.ticketPrice = REF_PRICE[club.tier];
      f.seasonTicketPrice = defaultSeasonTicketPrice(club.tier);
      f.priceAtStart = f.ticketPrice;
      f.sponsor = { kind: 'steady', name: '', perSeason: sponsorValue(club), years: 1 };
      aiInvest(state, rng, club);
    }
  }
  const user = state.clubs[state.userClubId];
  const uf = fin(state, user.id);
  if (uf.sponsorOffers) {
    addMessage(state, { from: 'Commercial Director', category: 'finance', subject: 'Sponsorship offers for the new season', body: `Three companies want their name on our shirts. Pick one in Club → Finances → Sponsors before 1 August, or I'll take the first. The offers are worth between ${formatMoney(Math.min(...uf.sponsorOffers.map((o) => o.perSeason)))} and ${formatMoney(Math.max(...uf.sponsorOffers.map((o) => o.perSeason)))} a season.` });
  }
}

/** League prize money and sponsor bonuses (call with the final tables, before promotion is applied). */
export function seasonEndFinance(state: GameState, tables: { clubId: number }[][], promotedIds: Set<number>) {
  tables.forEach((rows, tier) => {
    rows.forEach((row, i) => {
      const share = (rows.length + 1 - (i + 1)) / ((rows.length * (rows.length + 1)) / 2);
      addMoney(state, row.clubId, 'in', 'prize', Math.round(PRIZE_POT[tier] * share));
      const f = fin(state, row.clubId);
      const b = f.sponsor?.bonus;
      if (promotedIds.has(row.clubId)) {
        const newTier = Math.max(0, tier - 1);
        const bonus = PROMOTION_BONUS[newTier];
        addMoney(state, row.clubId, 'in', 'promotion', bonus);
        f.promotionCover = { season: state.season + 1, left: bonus };
        if (row.clubId === state.userClubId) addMessage(state, { from: 'Chairman', category: 'finance', subject: `Promotion bonus: ${formatMoney(bonus)}`, body: `The league has paid us a ${formatMoney(bonus)} promotion bonus to help with the step up to the ${TIER_NAMES[newTier]}.\n\nThe board will also stand behind you next season: if the club is short of money at the end of any month, we will cover it (up to another ${formatMoney(bonus)}), so going up can't put us into administration. Wage budgets are set by what we can expect to earn in the new division.` });
      }
      if (tier < tables.length - 1 && i >= rows.length - RELEGATION) relegationClause(state, row.clubId, tier + 1);
      if (b && ((b.condition === 'promotion' && promotedIds.has(row.clubId)) || (b.condition === 'topSix' && i < 6))) {
        addMoney(state, row.clubId, 'in', 'sponsor', b.amount);
        if (row.clubId === state.userClubId) addMessage(state, { from: 'Commercial Director', category: 'finance', subject: 'Sponsor bonus paid', body: `${f.sponsor!.name} have paid our ${formatMoney(b.amount)} bonus.` });
      }
    });
  });
}

/** Share of a player's wage kept after the relegation clause in every contract kicks in. */
export const RELEGATION_WAGE_KEEP = 0.75;

/** Relegation: every first-team contract has a clause cutting wages by a quarter. */
function relegationClause(state: GameState, clubId: number, newTier: number) {
  let before = 0, after = 0;
  for (const p of Object.values(state.players)) {
    if (p.clubId !== clubId || !p.contract || p.loan) continue;
    before += p.contract.wage;
    p.contract.wage = Math.max(30, Math.round((p.contract.wage * RELEGATION_WAGE_KEEP) / 10) * 10);
    after += p.contract.wage;
  }
  if (clubId === state.userClubId && before > after) addMessage(state, { from: 'Chairman', category: 'finance', subject: 'Relegation clauses triggered', body: `Going down to the ${TIER_NAMES[newTier]} hurts, but every player's contract has a relegation clause: wages drop by a quarter, from ${formatMoney(before)} to ${formatMoney(after)} a week. Income will fall too, so keep an eye on the forecast in Club → Finances.` });
}

/** Prize money for the clubs that won a cup round. */
export function cupRoundFinance(state: GameState, round: number, winners: number[], losers: number[]) {
  for (const w of winners) addMoney(state, w, 'in', 'cup', CUP_PRIZE[round] ?? 0);
  if (round === CUP_PRIZE.length - 1) for (const l of losers) addMoney(state, l, 'in', 'cup', CUP_RUNNER_UP);
}

// ---------------------------------------------------------------- facilities

export const FACILITY_KEYS = ['training', 'academy', 'youthRecruitment', 'medical'] as const;
export type FacilityKey = (typeof FACILITY_KEYS)[number];

export const FACILITY_INFO: Record<keyof Facilities, { label: string; effect: string }> = {
  stadium: { label: 'Stadium facilities', effect: 'Fans spend more on food and drink, and the ground costs a little more to run.' },
  training: { label: 'Training ground', effect: 'Players develop faster and older players decline more slowly.' },
  academy: { label: 'Youth academy', effect: 'Youngsters from the academy start out better.' },
  youthRecruitment: { label: 'Youth recruitment', effect: 'The academy finds youngsters with more potential.' },
  medical: { label: 'Medical centre', effect: 'Injured players recover faster and fitness returns quicker.' },
};

export const MAX_FACILITY = 10;
export function facilityCost(level: number): number { return roundMoney(15_000 * Math.pow(1.9, level - 2)); }
export function facilityDays(level: number): number { return 30 + 25 * level; }

export function canUpgradeFacility(state: GameState, clubId: number, k: keyof Facilities): string | null {
  const club = state.clubs[clubId];
  const f = fin(state, clubId);
  const lvl = club.facilities[k];
  if (lvl >= MAX_FACILITY) return 'Already at the top level.';
  if (f.builds.some((b) => b.facility === k)) return 'Work is already under way.';
  if (f.builds.length >= 2) return 'Only two building projects at a time.';
  if (club.balance < facilityCost(lvl + 1)) return 'Not enough money.';
  return null;
}

export function upgradeFacility(state: GameState, clubId: number, k: keyof Facilities): string | null {
  const err = canUpgradeFacility(state, clubId, k);
  if (err) return err;
  const club = state.clubs[clubId];
  const level = club.facilities[k] + 1;
  const cost = facilityCost(level), days = facilityDays(level);
  fin(state, clubId).builds.push({ facility: k, level, days, daysLeft: days, cost });
  addMoney(state, clubId, 'out', 'facilities', cost);
  return null;
}

// ---------------------------------------------------------------- stadium expansion (clubs without a builder ground)

export function expansionOptions(club: Club) {
  const cap = club.stadium.capacity;
  const small = Math.max(500, Math.round(cap * 0.1 / 100) * 100);
  const big = Math.max(1500, Math.round(cap * 0.25 / 100) * 100);
  return [
    { label: 'Extend a stand', seats: small, cost: roundMoney(small * SEAT_COST[club.tier]), days: 150 },
    { label: 'Build a new stand', seats: big, cost: roundMoney(big * SEAT_COST[club.tier] * 0.9), days: 320 },
  ];
}

export function startExpansion(state: GameState, clubId: number, option: number): string | null {
  const club = state.clubs[clubId];
  const f = fin(state, clubId);
  if (club.ground) return 'Use the stadium builder.';
  if (f.expansion) return 'Building work is already under way.';
  const o = expansionOptions(club)[option];
  if (!o) return 'Unknown option.';
  if (club.balance < o.cost) return 'Not enough money.';
  f.expansion = { seats: o.seats, days: o.days, daysLeft: o.days, cost: o.cost };
  addMoney(state, clubId, 'out', 'facilities', o.cost);
  return null;
}

/** Start building one level of a stadium-builder ground part, paying for it. */
export function buildGroundPart(state: GameState, part: PartId): string | null {
  const club = state.clubs[state.userClubId];
  if (!club.ground) return 'No ground to build on.';
  const r = startBuild(club.ground, part, club.tier, club.balance);
  if (!r.ok) return r.error;
  addMoney(state, club.id, 'out', 'facilities', r.cost);
  club.stadium.capacity = stadiumEffects(club.ground).capacity;
  return null;
}

function aiInvest(state: GameState, rng: Rng, club: Club) {
  const keys = rng.shuffle([...FACILITY_KEYS]);
  for (const k of keys) {
    const next = club.facilities[k] + 1;
    const cap = TIERS[club.tier].facilities[1] + 1;
    if (next > Math.min(MAX_FACILITY, cap)) continue;
    if (club.balance > facilityCost(next) * 6 && rng.chance(0.35)) { upgradeFacility(state, club.id, k); break; }
  }
}

/** AI clubs that sold out last season add seats (called at season end with the season's crowds). */
export function aiExpandGrounds(state: GameState, rng: Rng) {
  for (const club of state.clubs) {
    if (club.id === state.userClubId || club.ground) continue;
    const f = fin(state, club.id);
    if (f.expansion || !f.attGames) continue;
    const fill = f.attSum / f.attGames / Math.max(1, club.stadium.capacity);
    const o = expansionOptions(club)[fill > 0.97 ? 1 : 0];
    if (fill > 0.92 && club.balance > o.cost * 3 && rng.chance(0.6)) startExpansion(state, club.id, fill > 0.97 ? 1 : 0);
  }
}

// ---------------------------------------------------------------- loans

export function maxLoan(state: GameState, clubId: number): number {
  const club = state.clubs[clubId];
  const yearly = TV_MONEY[club.tier] + sponsorValue(club) + supporters(club) * REF_PRICE[club.tier] * 19 * 0.5;
  return roundMoney(Math.max(50_000, yearly * 0.6));
}

export function loanWeekly(amount: number, rate = LOAN_RATE, weeks = LOAN_WEEKS): number {
  const r = rate / 52;
  return Math.round(amount * r / (1 - Math.pow(1 + r, -weeks)));
}

export function takeLoan(state: GameState, amount: number): string | null {
  const f = fin(state, state.userClubId);
  if (f.loan) return 'Pay off the current loan first.';
  if (amount <= 0) return 'Pick an amount.';
  if (amount > maxLoan(state, state.userClubId)) return 'The bank won\'t lend that much.';
  f.loan = { principal: amount, weekly: loanWeekly(amount), rate: LOAN_RATE, weeksLeft: LOAN_WEEKS, taken: amount };
  addMoney(state, state.userClubId, 'in', 'loan', amount);
  addMessage(state, { from: 'Bank', category: 'finance', subject: `Loan of ${formatMoney(amount)} agreed`, body: `The money is in the account. We'll take ${formatMoney(f.loan.weekly)} a week for three years (${Math.round(LOAN_RATE * 100)}% interest a year). You can pay it off early at any time.` });
  return null;
}

export function repayLoan(state: GameState): string | null {
  const f = fin(state, state.userClubId);
  if (!f.loan) return 'No loan to repay.';
  const club = state.clubs[state.userClubId];
  if (club.balance < f.loan.principal) return 'Not enough money to clear it.';
  addMoney(state, club.id, 'out', 'loanRepay', f.loan.principal);
  f.loan = null;
  return null;
}

// ---------------------------------------------------------------- forecast & helpers

export function setTicketPrice(state: GameState, price: number) {
  fin(state, state.userClubId).ticketPrice = clamp(Math.round(price), 1, 500);
}

export function setSeasonTicketPrice(state: GameState, price: number): string | null {
  if (!seasonTicketsOnSale(state)) return 'Season tickets have already gone on sale for this season.';
  fin(state, state.userClubId).seasonTicketPrice = clamp(Math.round(price), 10, 20_000);
  return null;
}

/** Season tickets can be priced until they go on sale on 1 August. */
export const seasonTicketsOnSale = (state: GameState) => state.day < 31;

export interface Forecast { endBalance: number; income: number; costs: number; weeks: number }

/** A rough end-of-season balance: known income still to come minus bills. */
export function forecast(state: GameState): Forecast {
  const club = state.clubs[state.userClubId];
  const f = fin(state, club.id);
  const endDay = state.calendar.find((e) => e.kind === 'seasonEnd')?.day ?? 330;
  if (state.offseason || state.day > endDay) return { endBalance: club.balance, income: 0, costs: 0, weeks: 0 };
  const weeks = Math.max(0, Math.floor((endDay - state.day) / 7));
  // months of instalments still to come (Aug..May)
  let months = 0;
  for (let d = state.day + 1; d <= endDay; d++) {
    const dt = dayToDate(state.season, d);
    if (dt.getUTCDate() !== 1) continue;
    const mi = (dt.getUTCMonth() + 12 - 7) % 12; // the month just ended, July = 0
    if (mi >= 1 && mi <= 10) months++;
  }
  const monthly = TV_MONEY[club.tier] / 10 + (f.sponsor ? f.sponsor.perSeason / 10 : (f.sponsorOffers?.[0]?.perSeason ?? 0) / 10) + supporters(club) * MERCH_PER_FAN[club.tier] / 10 * (0.8 + club.fanHappiness / 250);
  const homeLeft = state.fixtures.filter((x) => !x.result && x.home === club.id && x.comp === 'league').length;
  const est = estimateCrowd(state, club, null, 'league');
  const st = state.day < 31 ? seasonTicketSales(state, club) * f.seasonTicketPrice : 0;
  const pos = (() => {
    const rows = state.leagues[club.tier].clubIds.length;
    return PRIZE_POT[club.tier] * ((rows + 1 - 10) / ((rows * (rows + 1)) / 2));
  })();
  const income = months * monthly + homeLeft * (est.gate + est.spend) + st + pos;
  const b = weeklyBills(state, club);
  const costs = weeks * (b.wages + b.staff + b.upkeep + b.interest + b.loan);
  return { endBalance: Math.round(club.balance + income - costs), income: Math.round(income), costs: Math.round(costs), weeks };
}

/** What a club can expect to earn in a season at its current level (no player sales, no cups). */
export function expectedSeasonIncome(state: GameState, club: Club): number {
  const f = fin(state, club.id);
  const homeGames = state.leagues[club.tier].clubIds.length - 1;
  const est = estimateCrowd(state, club, null, 'league', REF_PRICE[club.tier]);
  const rows = state.leagues[club.tier].clubIds.length;
  const prize = PRIZE_POT[club.tier] * ((rows + 1 - 10) / ((rows * (rows + 1)) / 2));
  const sponsor = f.sponsor?.perSeason ?? sponsorValue(club);
  const merch = supporters(club) * MERCH_PER_FAN[club.tier] * (0.8 + club.fanHappiness / 250);
  return Math.round(TV_MONEY[club.tier] + sponsor + merch + prize + homeGames * (est.gate + est.spend));
}

/**
 * Board support after a promotion: called at each month end. If the club is in debt
 * and still covered, the board pays the shortfall (plus a small cushion).
 * Returns true if the debt was cleared.
 */
export function promotionSupport(state: GameState, club: Club): boolean {
  const f = fin(state, club.id);
  const c = f.promotionCover;
  if (!c || c.season < state.season || c.left <= 0 || club.balance >= 0) return false;
  const pay = Math.min(c.left, roundMoney(-club.balance + Math.max(10_000, TV_MONEY[club.tier] * 0.1)));
  addMoney(state, club.id, 'in', 'promotion', pay);
  c.left -= pay;
  if (club.id === state.userClubId) addMessage(state, { from: 'Chairman', category: 'finance', subject: `The board has covered a ${formatMoney(pay)} shortfall`, body: `As promised after promotion, the board has put ${formatMoney(pay)} into the club so we are not in debt.${c.left > 0 ? ` We can cover up to ${formatMoney(c.left)} more this season.` : ' That is all the support we can give: from now on, the normal debt rules apply.'} Keep an eye on the wage bill.` });
  return club.balance >= 0;
}

export const tierName = (t: number) => TIER_NAMES[t];
