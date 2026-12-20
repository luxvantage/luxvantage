// The board (season goals and confidence), the fans, sackings and job hunting,
// AI managers changing clubs and the bankruptcy rule.

import { TIER_NAMES } from './config';
import { careerFlushPlayers } from './career';
import { formatMoney } from './economy';
import { fin, promotionSupport } from './finance';
import { addMessage } from './inbox';
import { Rng, clamp } from './rng';
import { leagueTable } from './table';
import { ensureTransfers } from './transfers';
import type { Fixture, GameState, Manager } from './types';

export interface BoardGoal { kind: 'league' | 'finance' | 'cup'; text: string; target: number; met?: boolean }

export interface BoardState {
  season: number;
  clubId: number;
  goals: BoardGoal[];
  confidence: number; // 0-100
  /** confidence after each week (for the chart) */
  trend: number[];
  warned?: 'concern' | 'ultimatum';
  /** months in a row ending in debt */
  debtMonths: number;
}

export interface FanEvent { season: number; day: number; delta: number; text: string }

export interface JobOffer { clubId: number; expires: number; reason: 'application' | 'sacked' | 'approach' }
export interface Vacancy { clubId: number; until: number }
export interface JobApplication { clubId: number; replyDay: number }

export interface CareerOver { reason: 'sacked' | 'bankrupt' | 'retired'; season: number; day: number; text: string }

// --------------------------------------------------------------- expectations

/** Rough squad strength: average of a club's best 16 players. */
export function squadPower(state: GameState, clubId: number): number {
  const ovrs: number[] = [];
  for (const id in state.players) { const p = state.players[id]; if (p.clubId === clubId && !p.youth) ovrs.push(p.ovr); }
  ovrs.sort((a, b) => b - a);
  const top = ovrs.slice(0, 16);
  return top.length ? top.reduce((a, b) => a + b, 0) / top.length : 30;
}

export function predictedPosition(state: GameState, clubId: number): number {
  const tier = state.clubs[clubId].tier;
  const clubs = state.clubs.filter((c) => c.tier === tier).map((c) => ({ id: c.id, s: squadPower(state, c.id) + c.reputation * 0.02 }));
  clubs.sort((a, b) => b.s - a.s);
  return clubs.findIndex((c) => c.id === clubId) + 1;
}

export function leagueGoal(tier: number, predicted: number): BoardGoal {
  if (tier === 0) {
    if (predicted <= 1) return { kind: 'league', text: 'Win the league', target: 1 };
    if (predicted <= 4) return { kind: 'league', text: 'Finish in the top four', target: 4 };
    if (predicted <= 9) return { kind: 'league', text: 'Finish in the top half', target: 10 };
    return { kind: 'league', text: 'Avoid relegation', target: 17 };
  }
  if (predicted <= 3) return { kind: 'league', text: 'Win promotion', target: 2 };
  if (predicted <= 7) return { kind: 'league', text: 'Reach the play-offs', target: 6 };
  if (predicted <= 13) return { kind: 'league', text: 'Finish in the top half', target: 10 };
  if (tier === 4) return { kind: 'league', text: 'Finish 15th or higher', target: 15 };
  return { kind: 'league', text: 'Avoid relegation', target: 17 };
}

const CUP_TARGET = [4, 3, 2, 1, 1];

export function ensureBoard(state: GameState): BoardState {
  const b = state.board;
  if (b && b.season === state.season && b.clubId === state.userClubId) return b;
  return newBoardSeason(state, b?.clubId === state.userClubId ? b.confidence : 60);
}

export function newBoardSeason(state: GameState, prevConfidence = 60): BoardState {
  const club = state.clubs[state.userClubId];
  const goals: BoardGoal[] = [
    leagueGoal(club.tier, predictedPosition(state, club.id)),
    { kind: 'finance', text: 'Stay out of debt', target: 0 },
    { kind: 'cup', text: `Reach the ${cupRoundName(CUP_TARGET[club.tier])}`, target: CUP_TARGET[club.tier] },
  ];
  state.board = {
    season: state.season, clubId: club.id, goals,
    confidence: Math.round(clamp(50 + (prevConfidence - 50) * 0.5, 30, 85)),
    trend: [], debtMonths: state.board?.debtMonths ?? 0,
  };
  return state.board;
}

const ROUND_NAMES = ['Preliminary Round', 'Round of 64', 'Round of 32', 'Round of 16', 'Quarter-final', 'Semi-final', 'Final'];
const cupRoundName = (i: number) => ROUND_NAMES[Math.min(i, ROUND_NAMES.length - 1)] ?? 'Final';

export function confidenceLabel(c: number): string {
  if (c >= 80) return 'Delighted';
  if (c >= 65) return 'Pleased';
  if (c >= 45) return 'Satisfied';
  if (c >= 30) return 'Concerned';
  if (c >= 15) return 'Unhappy';
  return 'Furious';
}

function nudge(state: GameState, delta: number) {
  const b = ensureBoard(state);
  b.confidence = clamp(b.confidence + delta, 0, 100);
}

// --------------------------------------------------------------- fans

export function fanEvent(state: GameState, clubId: number, delta: number, text: string) {
  const c = state.clubs[clubId];
  c.fanHappiness = clamp(c.fanHappiness + delta, 0, 100);
  if (clubId !== state.userClubId) return;
  state.fanLog ??= [];
  state.fanLog.unshift({ season: state.season, day: state.day, delta: Math.round(delta * 10) / 10, text });
  if (state.fanLog.length > 12) state.fanLog.length = 12;
}

export function fanMood(h: number): string {
  if (h >= 80) return 'Ecstatic';
  if (h >= 65) return 'Happy';
  if (h >= 50) return 'Content';
  if (h >= 35) return 'Restless';
  if (h >= 20) return 'Angry';
  return 'Mutinous';
}

// --------------------------------------------------------------- hooks

/** After each of the user's matches. */
export function boardAfterMatch(state: GameState, f: Fixture) {
  if (state.careerOver) return;
  const uid = state.userClubId;
  if (f.home !== uid && f.away !== uid) return;
  const r = f.result!;
  const home = f.home === uid;
  const gf = home ? r.hg : r.ag, ga = home ? r.ag : r.hg;
  let pts = gf > ga ? 3 : gf === ga ? 1 : 0;
  if (r.pens) pts = (home ? r.pens.h > r.pens.a : r.pens.a > r.pens.h) ? 2 : 0.5;
  const opp = home ? f.away : f.home;
  const diff = squadPower(state, uid) - squadPower(state, opp);
  const exp = clamp(1.35 + diff * 0.12 + (home && !f.neutral ? 0.2 : f.neutral ? 0 : -0.2), 0.3, 2.6);
  let delta = (pts - exp) * 1.5;
  if (f.comp !== 'league') delta *= 1.4;
  nudge(state, delta);
  const b = ensureBoard(state);
  checkWarnings(state, b);
}

function leagueMatchesPlayed(state: GameState): number {
  const uid = state.userClubId;
  return state.fixtures.filter((f) => f.comp === 'league' && f.result && (f.home === uid || f.away === uid)).length;
}

function checkWarnings(state: GameState, b: BoardState) {
  if (b.confidence < 30 && !b.warned) {
    b.warned = 'concern';
    addMessage(state, { from: 'Chairman', category: 'board', subject: 'The board is concerned', body: `Results have not been good enough. We expect things to improve quickly. Our goal this season: ${b.goals[0].text.toLowerCase()}.` });
  } else if (b.confidence < 15 && b.warned === 'concern') {
    b.warned = 'ultimatum';
    addMessage(state, { from: 'Chairman', category: 'board', subject: 'Final warning', body: 'The board has lost patience. If results do not improve straight away, we will have to make a change.' });
  } else if (b.confidence < 7 && b.warned === 'ultimatum' && leagueMatchesPlayed(state) >= 8) {
    sackUser(state, 'The board has decided that results have not been good enough and has relieved you of your duties.');
  } else if (b.confidence >= 40) {
    b.warned = undefined;
  }
}

/** 1st of each month: league position against the target, money, wages, debt. */
export function boardMonthly(state: GameState) {
  if (state.careerOver || state.jobHunt) return;
  const b = ensureBoard(state);
  const club = state.clubs[state.userClubId];
  const played = leagueMatchesPlayed(state);
  if (played >= 4) {
    const pos = leagueTable(state, club.tier).findIndex((r) => r.clubId === club.id) + 1;
    nudge(state, clamp((b.goals[0].target - pos) * 0.45, -4, 3));
  }
  b.trend.push(Math.round(b.confidence));
  if (b.trend.length > 60) b.trend.shift();
  // after a promotion the board covers shortfalls first
  promotionSupport(state, club);
  // bankruptcy: in debt at the end of a month → final warning; still in debt a month later → administration
  if (club.balance < 0) {
    nudge(state, -4);
    b.debtMonths++;
    if (b.debtMonths === 1) {
      addMessage(state, { from: 'Chairman', category: 'finance', subject: 'FINAL WARNING: we are in debt', body: `The club is ${formatMoney(-club.balance)} in the red. If we are still in debt at the end of next month, the club goes into administration and your time here is over. Sell players, cut wages or take a bank loan now.`, link: { type: 'finances' } });
    } else if (b.debtMonths >= 2) {
      endCareer(state, 'bankrupt', `${club.name} went into administration with debts of ${formatMoney(-club.balance)}.`);
    }
  } else b.debtMonths = 0;
  checkWarnings(state, b);
}

/** End of season review: goals met or missed. Returns true if the manager was sacked. */
export function boardSeasonEnd(state: GameState, position: number, tier: number, promoted: boolean, relegated: boolean, champion: boolean): boolean {
  if (state.careerOver) return false;
  const b = ensureBoard(state);
  const club = state.clubs[state.userClubId];
  const lines: string[] = [];
  for (const g of b.goals) {
    if (g.kind === 'league') g.met = position <= g.target || (g.target === 2 && promoted);
    else if (g.kind === 'finance') g.met = club.balance >= 0;
    else g.met = (state.cup.reached[club.id] ?? 0) >= g.target || state.cup.winner === club.id;
    let d = 0;
    if (g.kind === 'league') d = g.met ? 18 : position - g.target > 4 ? -25 : -10;
    else d = g.met ? 5 : -8;
    nudge(state, d);
    lines.push(`${g.met ? '✔' : '✘'} ${g.text}`);
  }
  if (promoted) nudge(state, 15);
  if (champion) nudge(state, 10);
  if (relegated) nudge(state, -30);
  // fans
  if (promoted) fanEvent(state, club.id, 12, 'Promotion!');
  if (champion) fanEvent(state, club.id, 8, `${TIER_NAMES[tier]} champions`);
  if (relegated) fanEvent(state, club.id, -15, 'Relegation');
  // the manager's reputation
  const m = state.managers[state.userManagerId];
  if (m) m.reputation = Math.round(clamp(m.reputation + (promoted ? 6 : 0) + (champion ? 4 : 0) - (relegated ? 6 : 0) + (b.goals[0].met ? 2 : -2) + (tier <= 1 ? 1 : 0), 1, 99));
  const sacked = b.confidence < 22 && !promoted;
  addMessage(state, {
    from: 'Chairman', category: 'board', subject: sacked ? 'The board has made a decision' : 'The board’s end-of-season verdict',
    body: `${lines.join('\n')}\n\nBoard confidence: ${confidenceLabel(b.confidence)} (${Math.round(b.confidence)}%).${sacked ? '' : ' New goals will be set for next season.'}`,
  });
  if (sacked) sackUser(state, 'After a disappointing season the board has decided to look for a new manager.');
  return sacked;
}

// --------------------------------------------------------------- sackings & jobs

function unemployedManagers(state: GameState): Manager[] {
  return Object.values(state.managers).filter((m) => m.clubId === null && !m.isUser);
}

/** Put a manager from the pool in charge of a club. */
function appointAI(state: GameState, clubId: number, rng: Rng) {
  const club = state.clubs[clubId];
  const pool = unemployedManagers(state).sort((a, b) => Math.abs(a.reputation - club.reputation * 0.8) - Math.abs(b.reputation - club.reputation * 0.8));
  let m = pool[0];
  if (!m) {
    const id = state.nextIds.manager++;
    m = { id, name: `${['Alan', 'Steve', 'Gary', 'Paul', 'Mark', 'Tony', 'Neil', 'Craig'][rng.int(0, 7)]} ${['Hollis', 'Brennan', 'Marsh', 'Whitlock', 'Quayle', 'Dunmore', 'Pryce', 'Kettle'][rng.int(0, 7)]}`, clubId: null, reputation: Math.round(club.reputation * 0.8), formation: '4-4-2', isUser: false, born: state.season - rng.int(38, 60) };
    state.managers[id] = m;
  }
  const old = state.managers[club.managerId];
  if (old && !old.isUser) old.clubId = null;
  m.clubId = clubId;
  club.managerId = m.id;
}

function sackUser(state: GameState, text: string) {
  const club = state.clubs[state.userClubId];
  const rng = new Rng(state);
  addMessage(state, { from: 'Chairman', category: 'board', subject: 'You have been sacked', body: text });
  const m = state.managers[state.userManagerId];
  m.reputation = Math.max(1, m.reputation - 5);
  appointAI(state, club.id, rng);
  m.clubId = null;
  state.jobHunt = { since: state.day, sackedFrom: club.id, offers: makeOffers(state, rng, 'sacked') };
}

/** Clubs willing to take on the user manager. */
function makeOffers(state: GameState, rng: Rng, reason: JobOffer['reason']): JobOffer[] {
  const m = state.managers[state.userManagerId];
  const from = state.jobHunt?.sackedFrom ?? state.userClubId;
  const cands = state.clubs.filter((c) => c.id !== from && c.reputation <= m.reputation + 12);
  // prefer clubs that are struggling (bottom half) at a similar level
  const scored = cands.map((c) => {
    const pos = leagueTable(state, c.tier).findIndex((r) => r.clubId === c.id) + 1;
    return { c, s: -Math.abs(c.reputation - m.reputation) + pos * 0.8 + rng.range(0, 6) };
  }).sort((a, b) => b.s - a.s);
  const offers = scored.slice(0, 3).map(({ c }) => ({ clubId: c.id, expires: state.day + 14, reason }));
  if (!offers.length) {
    const bottom = state.clubs.filter((c) => c.tier === 4 && c.id !== from);
    offers.push({ clubId: rng.pick(bottom).id, expires: state.day + 14, reason });
  }
  return offers;
}

export function openVacancies(state: GameState): Vacancy[] {
  return (state.vacancies ?? []).filter((v) => v.until >= state.day && v.clubId !== state.userClubId);
}

export function applyForJob(state: GameState, clubId: number): string | null {
  state.jobApps ??= [];
  if (state.jobApps.some((a) => a.clubId === clubId)) return 'You have already applied.';
  state.jobApps.push({ clubId, replyDay: state.day + 3 });
  return null;
}

/** Take over another club (from a job offer). */
export function takeJob(state: GameState, clubId: number) {
  const rng = new Rng(state);
  const m = state.managers[state.userManagerId];
  const oldClub = state.jobHunt ? null : state.clubs[state.userClubId];
  careerFlushPlayers(state, state.jobHunt?.sackedFrom ?? state.userClubId);
  if (oldClub) appointAI(state, oldClub.id, rng);
  const club = state.clubs[clubId];
  const prev = state.managers[club.managerId];
  if (prev && !prev.isUser) prev.clubId = null;
  club.managerId = m.id;
  m.clubId = clubId;
  state.userClubId = clubId;
  state.userTactics = undefined;
  const t = ensureTransfers(state);
  for (const b of t.bids) if (b.status === 'pending' || b.status === 'countered' || b.status === 'accepted') b.status = 'withdrawn';
  t.talks = {};
  state.jobHunt = undefined;
  state.jobOffers = [];
  state.jobApps = [];
  state.vacancies = (state.vacancies ?? []).filter((v) => v.clubId !== clubId);
  state.board = undefined;
  state.fanLog = [];
  state.press = undefined;
  newBoardSeason(state, 55);
  fin(state, clubId);
  state.career?.clubs.push({ clubId, name: club.name, from: state.season });
  addMessage(state, { from: 'Chairman', category: 'board', subject: `Welcome to ${club.name}`, body: `Welcome to ${club.stadium.name}. We play in the ${TIER_NAMES[club.tier]}. The board's main goal for this season: ${state.board!.goals[0].text.toLowerCase()}.` });
}

export function declineJobs(state: GameState) {
  endCareer(state, 'sacked', 'You decided to walk away from football management.');
}

export function retire(state: GameState) {
  endCareer(state, 'retired', 'You retired from football management.');
}

export function endCareer(state: GameState, reason: CareerOver['reason'], text: string) {
  if (state.careerOver) return;
  careerFlushPlayers(state, state.jobHunt?.sackedFrom ?? state.userClubId);
  state.careerOver = { reason, season: state.season, day: state.day, text };
}

/** Daily: job application replies, offers expiring, AI vacancies filled. */
export function boardDaily(state: GameState, rng: Rng) {
  if (state.jobApps?.length) {
    const m = state.managers[state.userManagerId];
    for (const a of [...state.jobApps]) {
      if (a.replyDay > state.day) continue;
      state.jobApps.splice(state.jobApps.indexOf(a), 1);
      const club = state.clubs[a.clubId];
      const stillOpen = (state.vacancies ?? []).some((v) => v.clubId === a.clubId && v.until >= state.day);
      const ok = stillOpen && m.reputation + rng.range(0, 15) >= club.reputation;
      if (ok) {
        state.jobOffers ??= [];
        state.jobOffers.push({ clubId: a.clubId, expires: state.day + 7, reason: 'application' });
        addMessage(state, { from: `${club.name} chairman`, category: 'board', subject: `Job offer from ${club.name}`, body: `After your interview we would like you to become our manager. The offer stands for a week: accept it on the Jobs screen.`, link: { type: 'jobs' } });
      } else {
        addMessage(state, { from: `${club.name} chairman`, category: 'board', subject: `${club.name}: thanks, but no`, body: stillOpen ? 'Thank you for your interest. We have decided to look for someone with more experience.' : 'Thank you for your interest, but we have already appointed a new manager.' });
      }
    }
  }
  if (state.jobOffers?.length) state.jobOffers = state.jobOffers.filter((o) => o.expires >= state.day);
  if (state.vacancies?.length) {
    for (const v of [...state.vacancies]) {
      if (v.until > state.day) continue;
      state.vacancies.splice(state.vacancies.indexOf(v), 1);
      if (v.clubId !== state.userClubId) appointAI(state, v.clubId, rng);
    }
  }
}

/** AI clubs that are doing badly sack their managers (monthly, October to April). */
export function aiManagerChanges(state: GameState, rng: Rng, seasonEnd = false) {
  const month = new Date(Date.UTC(state.season, 6, 1 + state.day)).getUTCMonth();
  if (!seasonEnd && (month > 3 && month < 9)) return;
  for (const league of state.leagues) {
    const table = leagueTable(state, league.tier);
    table.forEach((row, i) => {
      const club = state.clubs[row.clubId];
      if (club.id === state.userClubId || (state.vacancies ?? []).some((v) => v.clubId === club.id)) return;
      if (row.p < 8 && !seasonEnd) return;
      const expected = predictedPosition(state, club.id);
      const under = i + 1 - expected;
      let chance = under >= 8 ? 0.2 : under >= 5 ? 0.08 : 0;
      if (i >= 17 && league.tier < 4) chance += 0.08;
      if (seasonEnd) chance *= 1.5;
      if (rng.chance(chance)) {
        state.vacancies ??= [];
        state.vacancies.push({ clubId: club.id, until: state.day + 10 });
        const m = state.managers[club.managerId];
        if (m && !m.isUser) m.clubId = null;
        club.managerId = -1;
        addMessage(state, { from: 'News desk', category: 'news', subject: `${club.name} sack their manager`, body: `${club.name} (${TIER_NAMES[club.tier]}, ${i + 1}${i === 0 ? 'st' : i === 1 ? 'nd' : i === 2 ? 'rd' : 'th'}) are looking for a new manager. Interested? See the Jobs screen.`, link: { type: 'jobs' } });
      }
    });
  }
}

