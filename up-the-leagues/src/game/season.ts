import { touchRoster } from './roster';
import { aiExpandGrounds, closePeriod, cupRoundFinance, financeDaily, financeMonthly, matchdayFinance, newSeasonFinance, seasonEndFinance } from './finance';
import { contractReminders, newSeasonBudgets, seasonEndContracts, transferDaily } from './transfers';
import { MATCHDAYS, MAX_SQUAD, MIN_SQUAD, PROMOTION_AUTO, RELEGATION, SQUAD_TEMPLATE, TIER_COUNT, TIER_NAMES, TIERS } from './config';
import { monthlyDevelopment } from './development';
import { aiManagerChanges, boardAfterMatch, boardDaily, boardMonthly, boardSeasonEnd, newBoardSeason, predictedPosition } from './board';
import { careerAfterMatch, careerSeasonEnd } from './career';
import { pressAfterMatch } from './press';
import { seasonAwards } from './awards';
import { seasonEndStaff, staffEffects } from './staff';
import { promoteForSquad, seasonEndYouth, startYouthLeague, youthDaily, youthDecisionReminder } from './youth';
import { playerValue, refreshValues } from './economy';
import { dateToDay, dayToDate, doubleRoundRobin, seasonLength } from './fixtures';
import { addMessage } from './inbox';
import { applyMatchResult } from './matchEffects';
import { emptyStats, generatePlayer } from './playerGen';
import { simulateQuick, type SimOutput } from './quicksim';
import { Rng, clamp } from './rng';
import { autoSelect, type Lineup } from './squad';
import { userLineup } from './tactics';
import { buildTable, leagueTable } from './table';
import type { CalendarEvent, Fixture, GameState, Player, Position, SeasonSummary, TableRow } from './types';

export const CUP_ROUNDS = ['Preliminary Round', 'Round of 64', 'Round of 32', 'Round of 16', 'Quarter-final', 'Semi-final', 'Final'];
export const CUP_NAME = 'Founders Cup';
/** league matchday after which each cup round is played (midweek) */
const CUP_AFTER_MATCHDAY = [3, 8, 13, 18, 23, 29];

export function firstMatchdayDay(season: number): number {
  let d = dateToDay(season, new Date(Date.UTC(season, 7, 2))); // 2 August
  while (dayToDate(season, d).getUTCDay() !== 6) d++;
  return d;
}

export const matchdayDay = (season: number, md: number) => firstMatchdayDay(season) + 7 * (md - 1);

function addFixture(state: GameState, f: Omit<Fixture, 'id'>): Fixture {
  const fx: Fixture = { id: state.nextIds.fixture++, ...f };
  state.fixtures.push(fx);
  return fx;
}

/** Fresh fixtures, calendar and cup draw for the season in state.season. */
export function startSeason(state: GameState) {
  const rng = new Rng(state);
  state.offseason = false;
  state.fixtures = [];
  state.calendar = [];
  state.playoffs = [];
  state.lastMatchdaySummary = null;
  for (const id in state.players) {
    const p = state.players[id];
    p.stats = emptyStats();
    p.yellowAccum = 0;
    p.ovrStart = p.ovr;
  }
  const cal: CalendarEvent[] = [];
  for (const league of state.leagues) {
    const rounds = doubleRoundRobin(rng, league.clubIds);
    rounds.forEach((pairs, r) => {
      const day = matchdayDay(state.season, r + 1);
      for (const [home, away] of pairs) addFixture(state, { comp: 'league', tier: league.tier, round: r + 1, day, home, away });
    });
  }
  for (let md = 1; md <= MATCHDAYS; md++) cal.push({ day: matchdayDay(state.season, md), kind: 'league', matchday: md });
  CUP_AFTER_MATCHDAY.forEach((md, round) => cal.push({ day: matchdayDay(state.season, md) + 4, kind: 'cup', round }));
  const last = matchdayDay(state.season, MATCHDAYS);
  cal.push({ day: last + 4, kind: 'playoffSemi' });
  cal.push({ day: last + 7, kind: 'playoffFinal' });
  cal.push({ day: last + 14, kind: 'cup', round: CUP_ROUNDS.length - 1 });
  cal.push({ day: last + 24, kind: 'seasonEnd' });
  cal.sort((a, b) => a.day - b.day);
  state.calendar = cal;

  // cup: the 72 lowest-ranked clubs play a preliminary round, the top 28 get byes
  const ranked = [...state.clubs].sort((a, b) => a.tier - b.tier || b.reputation - a.reputation).map((c) => c.id);
  state.cup = { rounds: CUP_ROUNDS, alive: ranked, reached: {}, winner: null };
  for (const id of ranked) state.cup.reached[id] = 0;
  drawCupRound(state, rng, 0, ranked.slice(28));
  if (state.userClubId !== undefined && state.clubs[state.userClubId]) startYouthLeague(state, rng);
}

export function cupRoundDay(state: GameState, round: number): number {
  const ev = state.calendar.find((e) => e.kind === 'cup' && e.round === round);
  return ev ? ev.day : state.day;
}

function drawCupRound(state: GameState, rng: Rng, round: number, clubIds: number[]) {
  const pool = rng.shuffle([...clubIds]);
  const day = cupRoundDay(state, round);
  const isFinal = round === CUP_ROUNDS.length - 1;
  for (let i = 0; i + 1 < pool.length; i += 2) {
    let [home, away] = [pool[i], pool[i + 1]];
    // lower-tier side gets home advantage in early rounds (giant-killing atmosphere)
    if (!isFinal && round <= 3 && state.clubs[away].tier > state.clubs[home].tier) [home, away] = [away, home];
    addFixture(state, { comp: 'cup', tier: -1, round, day, home, away, neutral: isFinal || undefined });
  }
}

export function getLineup(state: GameState, clubId: number): Lineup {
  // the human manager's own selection (the assistant covers injuries/suspensions)
  if (clubId === state.userClubId && state.userTactics) return userLineup(state);
  const m = state.managers[state.clubs[clubId].managerId];
  return autoSelect(state, clubId, m?.formation ?? '4-4-2');
}

export function winnerOf(f: Fixture): number | null {
  const r = f.result;
  if (!r) return null;
  if (r.pens) return r.pens.h > r.pens.a ? f.home : f.away;
  if (r.hg === r.ag) return null;
  return r.hg > r.ag ? f.home : f.away;
}

export interface DayOptions {
  /** pre-computed result for the user's fixture (from the watched match engine) */
  userResult?: SimOutput;
}

function playFixture(state: GameState, rng: Rng, f: Fixture, opts: DayOptions) {
  const knockout = f.comp !== 'league';
  let sim: SimOutput;
  const isUser = f.home === state.userClubId || f.away === state.userClubId;
  if (isUser && opts.userResult) sim = opts.userResult;
  else sim = simulateQuick(state, rng, f, getLineup(state, f.home), getLineup(state, f.away), knockout);
  applyMatchResult(state, rng, f, sim);
  matchdayFinance(state, rng, f);
  if (isUser) {
    careerAfterMatch(state, f);
    pressAfterMatch(state, f);
    boardAfterMatch(state, f);
  }
}

export function fixturesOnDay(state: GameState, day: number) {
  return state.fixtures.filter((f) => f.day === day);
}

export function userFixtureToday(state: GameState): Fixture | undefined {
  return state.fixtures.find((f) => f.day === state.day && !f.result && (f.home === state.userClubId || f.away === state.userClubId));
}

export function nextUserFixture(state: GameState): Fixture | undefined {
  let best: Fixture | undefined;
  for (const f of state.fixtures) {
    if (f.result || (f.home !== state.userClubId && f.away !== state.userClubId)) continue;
    if (!best || f.day < best.day) best = f;
  }
  return best;
}

function leagueMatchesPlayed(state: GameState): number {
  return state.calendar.filter((e) => e.kind === 'league' && e.day < state.day).length;
}

/** Process everything happening on state.day, then move to the next day. */
export function processDay(state: GameState, opts: DayOptions = {}) {
  const rng = new Rng(state);
  const events = state.calendar.filter((e) => e.day === state.day);
  let playedSomething = false;
  for (const ev of events) {
    const todays = state.fixtures.filter((f) => f.day === state.day && !f.result);
    if (ev.kind === 'league') {
      for (const f of todays) if (f.comp === 'league') playFixture(state, rng, f, opts);
      playedSomething = true;
      closePeriod(state, `Matchday ${ev.matchday}`);
      if (ev.matchday === MATCHDAYS) setupPlayoffs(state);
    } else if (ev.kind === 'cup') {
      for (const f of todays) if (f.comp === 'cup') playFixture(state, rng, f, opts);
      playedSomething = true;
      advanceCup(state, rng, ev.round);
    } else if (ev.kind === 'playoffSemi' || ev.kind === 'playoffFinal') {
      for (const f of todays) if (f.comp === 'playoff') playFixture(state, rng, f, opts);
      playedSomething = true;
      if (ev.kind === 'playoffSemi') setupPlayoffFinals(state);
      else for (const po of state.playoffs) if (po.final !== null) po.winner = winnerOf(state.fixtures.find((f) => f.id === po.final)!);
    } else if (ev.kind === 'seasonEnd') {
      endSeason(state, rng);
    }
  }
  if (playedSomething) state.lastMatchdaySummary = { day: state.day, fixtureIds: state.fixtures.filter((f) => f.day === state.day).map((f) => f.id) };
  dailyUpdate(state, rng);
  transferDaily(state, rng);
  financeDaily(state, rng);
  youthDaily(state, rng);
  boardDaily(state, rng);
  state.day++;
  const date = dayToDate(state.season, state.day);
  if (date.getUTCDate() === 1) monthlyUpdate(state, rng);
  if (state.day >= seasonLength(state.season)) {
    state.season++;
    state.day = 0;
    startSeason(state);
    newSeasonFinance(state);
    newSeasonBudgets(state);
    if (!state.jobHunt && !state.careerOver) newBoardSeason(state, state.board?.confidence ?? 60);
    addMessage(state, { from: 'Fixtures Office', category: 'news', subject: 'New season fixtures released', body: `The fixtures for the new season are out. Our first league match is on matchday 1 in early August.` });
  }
}

export type AdvanceStop = 'match' | 'seasonEnd' | 'newSeason' | 'limit' | 'halt';

/** Advance day by day until the user has a match today, the season ends, or a new season starts. */
export function advance(state: GameState, maxDays = 400): AdvanceStop {
  for (let i = 0; i < maxDays; i++) {
    if (state.careerOver || state.jobHunt) return 'halt';
    if (userFixtureToday(state)) return 'match';
    const seasonEnding = state.calendar.some((e) => e.day === state.day && e.kind === 'seasonEnd');
    const season = state.season;
    processDay(state);
    if (seasonEnding) return 'seasonEnd';
    if (state.season !== season) return 'newSeason';
  }
  return 'limit';
}

function dailyUpdate(state: GameState, _rng: Rng) {
  for (const id in state.players) {
    const p = state.players[id];
    const medical = p.clubId !== null ? state.clubs[p.clubId].facilities.medical : 3;
    const physio = p.clubId !== null ? staffEffects(state, p.clubId).physio : 20;
    if (p.injury) {
      p.injury.days -= _rng.chance(physio / 300 + medical * 0.015) ? 2 : 1;
      if (p.injury.days <= 0) {
        p.injury = null;
        p.fitness = Math.min(p.fitness, 75);
        if (p.clubId === state.userClubId) {
          addMessage(state, { from: 'Physio', category: 'injury', subject: `${p.first} ${p.last} is fit again`, body: `${p.first} ${p.last} has recovered and is back in full training. He will need a few games to regain match sharpness.` });
        }
      }
    } else {
      p.fitness = Math.min(100, p.fitness + 5 + p.attrs.stamina * 0.04 + medical * 0.25 + physio * 0.015);
    }
    p.sharpness = Math.max(0, p.sharpness - 0.6);
    p.morale += (60 - p.morale) * 0.01;
  }
}

function monthlyUpdate(state: GameState, rng: Rng) {
  monthlyDevelopment(state, rng, leagueMatchesPlayed(state));
  financeMonthly(state);
  refreshValues(state);
  contractReminders(state);
  boardMonthly(state);
  aiManagerChanges(state, rng);
  if (dayToDate(state.season, state.day).getUTCMonth() === 3) youthDecisionReminder(state);
}

// ---------------------------------------------------------------- cup

function advanceCup(state: GameState, rng: Rng, round: number) {
  const played = state.fixtures.filter((f) => f.comp === 'cup' && f.round === round);
  const winners = played.map(winnerOf).filter((w): w is number => w !== null);
  for (const w of winners) state.cup.reached[w] = round + 1;
  const losers = played.map((f) => (winnerOf(f) === f.home ? f.away : f.home));
  cupRoundFinance(state, round, winners, losers);
  if (round === CUP_ROUNDS.length - 1) {
    state.cup.winner = winners[0] ?? null;
    state.cup.alive = winners;
    if (state.cup.winner !== null) {
      const c = state.clubs[state.cup.winner];
      c.trophies.push({ season: state.season, name: CUP_NAME });
      addMessage(state, { from: 'Football Association', category: 'news', subject: `${c.name} win the ${CUP_NAME}`, body: `${c.name} lifted the ${CUP_NAME} this afternoon.` });
    }
    return;
  }
  let next = winners;
  if (round === 0) next = [...state.cup.alive.slice(0, 28), ...winners];
  state.cup.alive = next;
  if (state.cup.alive.includes(state.userClubId) && round + 1 < CUP_ROUNDS.length) {
    // user gets a heads-up about the draw after the next draw is made
  }
  drawCupRound(state, rng, round + 1, next);
  const userNext = state.fixtures.find((f) => f.comp === 'cup' && f.round === round + 1 && (f.home === state.userClubId || f.away === state.userClubId));
  if (userNext) {
    const opp = state.clubs[userNext.home === state.userClubId ? userNext.away : userNext.home];
    addMessage(state, { from: 'Football Association', category: 'news', subject: `${CUP_NAME} draw: ${CUP_ROUNDS[round + 1]}`, body: `We have been drawn ${userNext.home === state.userClubId ? 'at home to' : 'away at'} ${opp.name} (${TIER_NAMES[opp.tier]}).` });
  }
}

// ---------------------------------------------------------------- play-offs

function setupPlayoffs(state: GameState) {
  const semiDay = state.calendar.find((e) => e.kind === 'playoffSemi')!.day;
  state.playoffs = [];
  for (let tier = 1; tier < TIER_COUNT; tier++) {
    const t = leagueTable(state, tier);
    const [p3, p4, p5, p6] = [t[2], t[3], t[4], t[5]].map((r) => r.clubId);
    const s1 = addFixture(state, { comp: 'playoff', tier, round: 0, day: semiDay, home: p3, away: p6 });
    const s2 = addFixture(state, { comp: 'playoff', tier, round: 0, day: semiDay, home: p4, away: p5 });
    state.playoffs.push({ tier, semis: [s1.id, s2.id], final: null, winner: null });
  }
}

function setupPlayoffFinals(state: GameState) {
  const finalDay = state.calendar.find((e) => e.kind === 'playoffFinal')!.day;
  for (const po of state.playoffs) {
    const [a, b] = po.semis.map((id) => winnerOf(state.fixtures.find((f) => f.id === id)!)!);
    const f = addFixture(state, { comp: 'playoff', tier: po.tier, round: 1, day: finalDay, home: a, away: b, neutral: true });
    po.final = f.id;
  }
}

// ---------------------------------------------------------------- end of season

function topScorer(state: GameState, tier: number) {
  let best: Player | null = null;
  for (const id in state.players) {
    const p = state.players[id];
    if (p.clubId === null || state.clubs[p.clubId].tier !== tier) continue;
    if (!best || p.stats.leagueGoals > best.stats.leagueGoals) best = p;
  }
  return best;
}

export function endSeason(state: GameState, rng: Rng) {
  const tables: TableRow[][] = [];
  for (let tier = 0; tier < TIER_COUNT; tier++) tables.push(leagueTable(state, tier));
  const summary: SeasonSummary = {
    season: state.season,
    tables: tables.map((rows, tier) => ({ tier, name: TIER_NAMES[tier], rows })),
    champions: [],
    promoted: [],
    relegated: [],
    playoffWinners: [],
    cupWinner: state.cup.winner !== null ? { clubId: state.cup.winner, clubName: state.clubs[state.cup.winner].name } : null,
    topScorers: [],
    userClubId: state.userClubId,
    userPosition: null,
  };
  const newTier: Record<number, number> = {};
  for (let tier = 0; tier < TIER_COUNT; tier++) {
    const rows = tables[tier];
    const champ = rows[0].clubId;
    summary.champions.push({ tier, clubId: champ, clubName: state.clubs[champ].name });
    state.clubs[champ].trophies.push({ season: state.season, name: `${TIER_NAMES[tier]} champions` });
    const ts = topScorer(state, tier);
    if (ts) summary.topScorers.push({ tier, name: `${ts.first} ${ts.last}`, clubName: state.clubs[ts.clubId!].name, goals: ts.stats.leagueGoals });
    if (tier > 0) {
      const po = state.playoffs.find((p) => p.tier === tier);
      const up = rows.slice(0, PROMOTION_AUTO).map((r) => r.clubId);
      if (po?.winner !== null && po?.winner !== undefined) {
        up.push(po.winner);
        summary.playoffWinners.push({ tier, clubId: po.winner });
        state.clubs[po.winner].trophies.push({ season: state.season, name: `${TIER_NAMES[tier]} play-off winners` });
      } else {
        up.push(rows[PROMOTION_AUTO].clubId);
      }
      summary.promoted.push({ tier, clubIds: up });
      for (const id of up) newTier[id] = tier - 1;
    }
    if (tier < TIER_COUNT - 1) {
      const down = rows.slice(-RELEGATION).map((r) => r.clubId);
      summary.relegated.push({ tier, clubIds: down });
      for (const id of down) newTier[id] = tier + 1;
    }
  }

  // club histories
  for (let tier = 0; tier < TIER_COUNT; tier++) {
    tables[tier].forEach((row, i) => {
      const club = state.clubs[row.clubId];
      const reached = state.cup.winner === club.id ? 'Winners' : CUP_ROUNDS[state.cup.reached[club.id] ?? 0];
      const promoted = newTier[club.id] !== undefined && newTier[club.id] < tier;
      const relegated = newTier[club.id] !== undefined && newTier[club.id] > tier;
      club.history.push({
        season: state.season, tier, position: i + 1, points: row.pts, cup: reached,
        promoted: promoted || undefined, relegated: relegated || undefined, champion: i === 0 || undefined,
        playoffWinner: summary.playoffWinners.some((p) => p.clubId === club.id) || undefined,
      });
      // reputation drifts towards the level of the tier and results
      const cfg = TIERS[newTier[club.id] ?? tier];
      const target = cfg.reputation[0] + (cfg.reputation[1] - cfg.reputation[0]) * (1 - i / 19);
      club.reputation = Math.round(clamp(club.reputation + (target - club.reputation) * 0.25 + (promoted ? 3 : 0) - (relegated ? 3 : 0), 1, 100));
      if (club.id === state.userClubId) summary.userPosition = { tier, position: i + 1 };
    });
  }

  // player careers
  for (const id in state.players) {
    const p = state.players[id];
    if (p.clubId === null) continue;
    const s = p.stats;
    if (s.apps + s.subApps === 0 && p.youth) continue;
    p.career.push({
      season: state.season, clubId: p.clubId, clubName: state.clubs[p.clubId].name,
      apps: s.apps + s.subApps, goals: s.goals, assists: s.assists,
      avgRating: s.rated ? Math.round((s.ratingSum / s.rated) * 100) / 100 : 0,
    });
  }

  // awards (manager award goes to a big overachiever if there is one, else the champions)
  const overachievers: number[] = [];
  for (let tier = 0; tier < TIER_COUNT; tier++) {
    let bestGap = 7, who: number | undefined;
    tables[tier].forEach((row, i) => { const gap = predictedPosition(state, row.clubId) - (i + 1); if (gap > bestGap && i < 6) { bestGap = gap; who = row.clubId; } });
    if (who !== undefined) overachievers[tier] = who;
  }
  summary.awards = seasonAwards(state, summary.champions.map((c) => c.clubId), overachievers);
  const upUser = summary.userPosition;
  if (upUser && !state.careerOver && !state.jobHunt) {
    const uid = state.userClubId;
    const promotedUser = newTier[uid] !== undefined && newTier[uid] < upUser.tier;
    const relegatedUser = newTier[uid] !== undefined && newTier[uid] > upUser.tier;
    careerSeasonEnd(state, { season: state.season, tier: upUser.tier, position: upUser.position, points: tables[upUser.tier][upUser.position - 1].pts, promoted: promotedUser || undefined, relegated: relegatedUser || undefined, champion: upUser.position === 1 || undefined });
    boardSeasonEnd(state, upUser.position, upUser.tier, promotedUser, relegatedUser, upUser.position === 1);
  }
  aiManagerChanges(state, rng, true);

  // prize money and sponsor bonuses, by the final tables
  const promotedIds = new Set(Object.entries(newTier).filter(([id, t]) => t < state.clubs[Number(id)].tier).map(([id]) => Number(id)));
  seasonEndFinance(state, tables, promotedIds);
  aiExpandGrounds(state, rng);

  // apply promotion & relegation
  for (const [id, tier] of Object.entries(newTier)) state.clubs[Number(id)].tier = tier;
  for (const league of state.leagues) league.clubIds = state.clubs.filter((c) => c.tier === league.tier).map((c) => c.id);

  state.history.push(summary);
  seasonEndContracts(state, rng);
  seasonEndStaff(state, rng);
  seasonEndYouth(state);
  retirements(state, rng);
  topUpSquads(state, rng);
  refreshValues(state);
  state.offseason = true;

  const up = summary.userPosition;
  if (up) {
    const club = state.clubs[state.userClubId];
    const moved = newTier[club.id];
    const verdict = moved === undefined ? `We stay in the ${TIER_NAMES[club.tier]}.` : moved < up.tier ? `We are PROMOTED to the ${TIER_NAMES[moved]}!` : `We have been relegated to the ${TIER_NAMES[moved]}.`;
    addMessage(state, { from: 'Chairman', category: 'board', subject: 'End of season review', body: `We finished ${ordinal(up.position)} in the ${TIER_NAMES[up.tier]}. ${verdict}` });
  }
}

export const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

function retirements(state: GameState, rng: Rng) {
  for (const id in state.players) {
    const p = state.players[id];
    const age = state.season - p.born + 1;
    let prob = 0;
    if (age >= 33) prob = 0.12 + (age - 33) * 0.17;
    if (p.position === 'GK') prob -= 0.08;
    if (p.clubId === null && age >= 30) prob += 0.35;
    if (p.clubId === null && age < 30) prob = Math.max(prob, p.ovr < 50 ? 0.55 : 0.25); // drop out of the professional game
    if (age >= 39) prob = 1;
    if (prob > 0 && rng.chance(prob)) {
      if (p.clubId === state.userClubId) {
        addMessage(state, { from: 'Club Secretary', category: 'news', subject: `${p.first} ${p.last} retires`, body: `${p.first} ${p.last} has announced his retirement from professional football at the age of ${age}.` });
      }
      delete state.players[id];
      touchRoster();
    }
  }
}

const POS_LIST = Object.keys(SQUAD_TEMPLATE) as Position[];

/** Keep every club at a playable squad size with new young players (replaced by youth intake later). */
export function topUpSquads(state: GameState, rng: Rng) {
  const byClub = new Map<number, Player[]>();
  for (const id in state.players) {
    const p = state.players[id];
    if (p.clubId === null) continue;
    (byClub.get(p.clubId) ?? byClub.set(p.clubId, []).get(p.clubId)!).push(p);
  }
  for (const club of state.clubs) {
    const squad = (byClub.get(club.id) ?? []).filter((p) => !p.youth);
    // release surplus (weakest, oldest first)
    if (squad.length > MAX_SQUAD) {
      squad.sort((a, b) => a.ovr - b.ovr);
      for (const p of squad.slice(0, squad.length - MAX_SQUAD)) { p.clubId = null; p.contract = null; }
      touchRoster();
    }
    const count = (pos: Position) => squad.filter((p) => p.position === pos && p.clubId === club.id).length;
    let size = Math.min(squad.length, MAX_SQUAD);
    if (size < MIN_SQUAD && club.id !== state.userClubId) size += promoteForSquad(state, club.id, MIN_SQUAD - size);
    while (size < MIN_SQUAD) {
      // fill the most under-staffed position
      const pos = POS_LIST.sort((a, b) => count(a) / SQUAD_TEMPLATE[a] - count(b) / SQUAD_TEMPLATE[b])[0];
      const mean = TIERS[club.tier].ratingMean;
      const age = rng.int(17, 19);
      const ovr = mean - 13 + rng.normal(0, 4) + (club.facilities.academy - 5) * 0.6;
      const potential = mean + rng.normal(-3, 6) + (club.facilities.youthRecruitment - 5) * 0.8;
      const p = generatePlayer(state, rng, { position: pos, ovr, age, clubId: club.id, tier: club.tier, season: state.season + 1, potential });
      p.born = state.season + 1 - age;
      p.value = playerValue(p, state.season);
      const used = new Set(squad.map((x) => x.squadNumber));
      let n = 24; while (used.has(n)) n++;
      p.squadNumber = n;
      squad.push(p);
      size++;
    }
  }
}

/** Final table for a past season (from history) */
export function pastTable(state: GameState, season: number, tier: number) {
  return state.history.find((h) => h.season === season)?.tables.find((t) => t.tier === tier);
}

export { buildTable };
