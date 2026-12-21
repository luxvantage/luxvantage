import { touchRoster, youthPlayersOf } from './roster';
// Youth: the spring intake, the youth team and its league, promoting, releasing
// and loaning youngsters.

import { SQUAD_TEMPLATE, TIERS } from './config';
import { formatMoney, playerValue, wageFor } from './economy';
import { dateToDay, doubleRoundRobin } from './fixtures';
import { addMessage } from './inbox';
import { generatePlayer } from './playerGen';
import { Rng, clamp } from './rng';
import { staffEffects } from './staff';
import { ROLE_OF } from './types';
import type { GameState, Player, Position } from './types';

export interface YouthFixture { id: number; day: number; home: number; away: number; hg?: number; ag?: number; scorers?: number[] }
export interface YouthLeague { season: number; tier: number; clubIds: number[]; fixtures: YouthFixture[] }

export const YOUTH_MAX_AGE = 19; // youngsters this age or older at the end of the season must move on
const AI_YOUTH_CAP = 14;

export const youthOf = (state: GameState, clubId: number): Player[] => youthPlayersOf(state, clubId);

export function intakeDay(season: number): number {
  return dateToDay(season, new Date(Date.UTC(season + 1, 2, 15)));
}

const POS: Position[] = Object.keys(SQUAD_TEMPLATE) as Position[];

/** One youngster for a club's academy. Quality comes from the academy, recruitment and the head of youth. */
export function makeYouth(state: GameState, rng: Rng, clubId: number, age = rng.int(15, 16), season = state.season + 1): Player {
  const club = state.clubs[clubId];
  const head = staffEffects(state, clubId).youth;
  const f = club.facilities;
  let ovr = 20 + f.academy * 2.3 + head * 0.08 + rng.normal(0, 4.5) + (age - 15) * 4;
  let potential = 31 + f.youthRecruitment * 2.8 + f.academy * 0.6 + head * 0.12 + rng.normal(0, 8);
  if (rng.chance(0.03 + f.youthRecruitment * 0.004)) potential += rng.range(8, 16); // a gem
  potential = clamp(potential, ovr + 8, 96);
  ovr = clamp(ovr, 12, potential - 6);
  const pos = rng.weighted(POS, POS.map((p) => SQUAD_TEMPLATE[p]));
  const p = generatePlayer(state, rng, { position: pos, ovr, age, clubId, tier: club.tier, season, potential, youth: true });
  p.born = season - age;
  p.academy = clubId;
  p.squadNumber = 0;
  if (p.contract) { p.contract.wage = Math.max(20, Math.round(wageFor(p.ovr, club.tier) * 0.25)); p.contract.expires = season + 2; }
  p.value = playerValue(p, season);
  return p;
}

/** Starting youth squads for a new world. */
export function seedYouth(state: GameState, rng: Rng) {
  for (const club of state.clubs) {
    if (youthOf(state, club.id).length) continue;
    for (let i = 0; i < 8; i++) makeYouth(state, rng, club.id, rng.int(15, 18), state.season);
  }
}

/** Stars a head of youth gives a youngster (rough potential, 1-5). */
export function youthStars(state: GameState, p: Player): number {
  const club = p.clubId !== null ? state.clubs[p.clubId] : null;
  const head = p.clubId !== null ? staffEffects(state, p.clubId).youth : 30;
  const err = ((p.id * 7919) % 11 - 5) * (1.4 - head / 100) ; // poorer judges are further out
  const mean = club ? TIERS[club.tier].ratingMean : 50;
  const est = p.potential + err - mean;
  return clamp(Math.round(3 + est / 7), 1, 5);
}

export function runIntake(state: GameState, rng: Rng) {
  for (const club of state.clubs) {
    const n = rng.int(6, 8) + (club.facilities.youthRecruitment >= 7 ? rng.int(0, 2) : rng.int(0, 1));
    const kids: Player[] = [];
    for (let i = 0; i < n; i++) kids.push(makeYouth(state, rng, club.id));
    if (club.id === state.userClubId) {
      kids.sort((a, b) => youthStars(state, b) - youthStars(state, a));
      const best = kids[0];
      addMessage(state, {
        from: 'Head of Youth Development', category: 'youth', subject: `Youth intake: ${n} new youngsters`,
        body: `${n} youngsters have joined the academy: ${kids.map((k) => `${k.first} ${k.last} (${k.position}, ${'★'.repeat(youthStars(state, k))})`).join(', ')}. ${youthStars(state, best) >= 4 ? `I think ${best.first} ${best.last} could be special.` : 'No obvious stars, but give them time.'} See them on the Youth screen.`,
      });
    } else {
      // AI academies keep the most promising youngsters
      const squad = youthOf(state, club.id).sort((a, b) => b.potential - a.potential);
      for (const p of squad.slice(AI_YOUTH_CAP)) release(p);
    }
  }
}

function release(p: Player) { p.clubId = null; p.contract = null; p.youth = false; p.squadNumber = 0; touchRoster(); }

/** Move a youngster up to the first-team squad on a professional contract. */
export function promoteYouth(state: GameState, pid: number): string | null {
  const p = state.players[pid];
  if (!p || !p.youth || p.clubId === null) return 'He is not in the youth team.';
  const club = state.clubs[p.clubId];
  p.youth = false;
  touchRoster();
  p.contract = {
    wage: Math.max(p.contract?.wage ?? 0, Math.round(wageFor(p.ovr, club.tier) * 0.6)),
    expires: state.season + 3, releaseClause: null, appBonus: 0, goalBonus: 0,
  };
  const used = new Set(Object.values(state.players).filter((x) => x.clubId === club.id && !x.youth).map((x) => x.squadNumber));
  let n = 24; while (used.has(n)) n++;
  p.squadNumber = n;
  p.morale = clamp(p.morale + 15, 0, 100);
  if (club.id === state.userClubId) addMessage(state, { from: 'Club Secretary', category: 'youth', subject: `${p.first} ${p.last} turns professional`, body: `${p.first} ${p.last} has signed a three-year professional contract worth ${formatMoney(p.contract.wage)} a week and joins the first-team squad wearing number ${n}.` });
  return null;
}

export function releaseYouth(state: GameState, pid: number): string | null {
  const p = state.players[pid];
  if (!p || !p.youth || p.clubId !== state.userClubId) return 'He is not in our youth team.';
  release(p);
  return null;
}

/** Clubs that could take one of our youngsters on loan (lower tiers, or the same tier at the bottom). */
export function loanDestinations(state: GameState, clubId: number): number[] {
  const club = state.clubs[clubId];
  const tiers = club.tier >= 4 ? [4] : [club.tier + 1, Math.min(4, club.tier + 2)];
  return state.clubs.filter((c) => c.id !== clubId && tiers.includes(c.tier)).map((c) => c.id);
}

/** Send a youngster out on loan for the rest of the season so he gets games. */
export function loanOutYouth(state: GameState, pid: number, rng: Rng, inWindow: boolean): string | null {
  const p = state.players[pid];
  if (!p || !p.youth || p.clubId !== state.userClubId) return 'He is not in our youth team.';
  if (!inWindow) return 'Loans can only be arranged while a transfer window is open.';
  const age = state.season - p.born;
  if (age < 17) return 'He is too young to go out on loan (17 or over).';
  // clubs where he would actually play: their starters are no better than him
  const dests = loanDestinations(state, p.clubId).filter((id) => TIERS[state.clubs[id].tier].ratingMean - 9 <= p.ovr);
  if (!dests.length) return 'Nobody wants him yet: he needs to be closer to first-team level for the leagues below us.';
  const to = rng.pick(dests);
  const from = p.clubId;
  p.loan = { parentClubId: from, wageShare: 1 };
  p.clubId = to;
  p.youth = false;
  touchRoster();
  p.loanYouth = true;
  const used = new Set(Object.values(state.players).filter((x) => x.clubId === to && !x.youth).map((x) => x.squadNumber));
  let n = 30; while (used.has(n)) n++;
  p.squadNumber = n;
  const t = state.transfers;
  t?.log.push({ season: state.season, day: state.day, playerId: p.id, name: `${p.first} ${p.last}`, from, to, fee: 0, loan: true });
  addMessage(state, { from: 'Club Secretary', category: 'youth', subject: `${p.last} goes out on loan`, body: `${p.first} ${p.last} has joined ${state.clubs[to].name} on loan until the end of the season. They will pay his wages.` });
  return null;
}

// ---------------------------------------------------------------- youth league

/** Youth league for the user's division: built at the start of each season. */
export function startYouthLeague(state: GameState, rng: Rng) {
  const tier = state.clubs[state.userClubId].tier;
  const league = state.leagues.find((l) => l.tier === tier)!;
  const clubIds = [...league.clubIds];
  const rounds = doubleRoundRobin(rng, clubIds);
  const fixtures: YouthFixture[] = [];
  let id = 1;
  // first-team matchdays are Saturdays; the youth team plays the next day
  const mdDays = state.calendar.filter((e) => e.kind === 'league').map((e) => e.day);
  rounds.forEach((pairs, r) => { for (const [home, away] of pairs) fixtures.push({ id: id++, day: (mdDays[r] ?? 0) + 1, home, away }); });
  state.youthLeague = { season: state.season, tier, clubIds, fixtures };
}

function youthEleven(state: GameState, clubId: number): Player[] {
  return youthOf(state, clubId).filter((p) => !p.injury).sort((a, b) => b.ovr - a.ovr).slice(0, 11);
}

function poisson(rng: Rng, lambda: number) {
  const L = Math.exp(-lambda);
  let k = 0, p = 1;
  do { k++; p *= rng.next(); } while (p > L && k < 12);
  return k - 1;
}

export function playYouthDay(state: GameState, rng: Rng) {
  const yl = state.youthLeague;
  if (!yl || yl.season !== state.season) return;
  const todays = yl.fixtures.filter((f) => f.day === state.day && f.hg === undefined);
  for (const f of todays) {
    const h = youthEleven(state, f.home), a = youthEleven(state, f.away);
    const str = (xs: Player[]) => (xs.length ? xs.reduce((s, p) => s + p.ovr, 0) / xs.length : 20) - Math.max(0, 11 - xs.length) * 3;
    const sh = str(h), sa = str(a);
    const assistH = staffEffects(state, f.home).assistant, assistA = staffEffects(state, f.away).assistant;
    f.hg = poisson(rng, 1.45 * Math.exp((sh - sa) * 0.05 + (assistH - assistA) * 0.003) * 1.1);
    f.ag = poisson(rng, 1.45 * Math.exp((sa - sh) * 0.05 + (assistA - assistH) * 0.003) * 0.92);
    f.scorers = [];
    const pickScorer = (xs: Player[]) => {
      if (!xs.length) return;
      const w = xs.map((p) => (ROLE_OF[p.position] === 'ST' ? 5 : ROLE_OF[p.position] === 'AM' || ROLE_OF[p.position] === 'W' ? 3 : p.position === 'GK' ? 0.05 : 1));
      const p = rng.weighted(xs, w);
      f.scorers!.push(p.id);
      (p.ystats ??= { apps: 0, goals: 0 }).goals++;
    };
    for (let i = 0; i < f.hg; i++) pickScorer(h);
    for (let i = 0; i < f.ag; i++) pickScorer(a);
    for (const p of [...h, ...a]) (p.ystats ??= { apps: 0, goals: 0 }).apps++;
  }
}

export interface YouthRow { clubId: number; p: number; w: number; d: number; l: number; gf: number; ga: number; pts: number }

export function youthTable(state: GameState): YouthRow[] {
  const yl = state.youthLeague;
  if (!yl) return [];
  const rows = new Map<number, YouthRow>(yl.clubIds.map((id) => [id, { clubId: id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 }]));
  for (const f of yl.fixtures) {
    if (f.hg === undefined || f.ag === undefined) continue;
    const h = rows.get(f.home), a = rows.get(f.away);
    if (!h || !a) continue;
    h.p++; a.p++; h.gf += f.hg; h.ga += f.ag; a.gf += f.ag; a.ga += f.hg;
    if (f.hg > f.ag) { h.w++; a.l++; h.pts += 3; } else if (f.hg < f.ag) { a.w++; h.l++; a.pts += 3; } else { h.d++; a.d++; h.pts++; a.pts++; }
  }
  return [...rows.values()].sort((x, y) => y.pts - x.pts || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf);
}

// ---------------------------------------------------------------- daily / season hooks

export function youthDaily(state: GameState, rng: Rng) {
  playYouthDay(state, rng);
  if (state.day === intakeDay(state.season)) runIntake(state, rng);
}

/** End of season: AI clubs promote or release their oldest youngsters, the user is told who must move on. */
export function seasonEndYouth(state: GameState) {
  const leaving: Player[] = [];
  for (const id in state.players) {
    const p = state.players[id];
    if (p.loanYouth && !p.loan) p.loanYouth = undefined;
    if (!p.youth || p.clubId === null) continue;
    p.ystats = undefined;
    const age = state.season + 1 - p.born;
    if (age < YOUTH_MAX_AGE + 1) continue;
    const club = state.clubs[p.clubId];
    if (club.id === state.userClubId) { leaving.push(p); continue; }
    const mean = TIERS[club.tier].ratingMean;
    if (p.ovr >= mean - 12 && p.potential >= mean - 1) promoteYouth(state, p.id);
    else release(p);
  }
  if (leaving.length) {
    // the user's 20-year-olds: promote the good ones automatically if the squad is short, otherwise they leave
    for (const p of leaving) release(p);
    addMessage(state, { from: 'Head of Youth Development', category: 'youth', subject: `${leaving.length} youngster${leaving.length > 1 ? 's' : ''} left the academy`, body: `${leaving.map((p) => `${p.first} ${p.last}`).join(', ')} turned ${YOUTH_MAX_AGE + 1} without being offered a professional contract and ${leaving.length > 1 ? 'have' : 'has'} left. Promote youngsters before the end of the season to keep them.` });
  }
}

/** Promote the best youngsters into a short first-team squad (AI clubs, before generating new players). */
export function promoteForSquad(state: GameState, clubId: number, need: number): number {
  const kids = youthOf(state, clubId).filter((p) => state.season + 1 - p.born >= 17).sort((a, b) => b.ovr - a.ovr);
  let done = 0;
  for (const p of kids) { if (done >= need) break; promoteYouth(state, p.id); done++; }
  return done;
}

/** Message the user near the end of the season about youngsters who will have to leave. */
export function youthDecisionReminder(state: GameState) {
  const mine = youthOf(state, state.userClubId).filter((p) => state.season + 1 - p.born >= YOUTH_MAX_AGE + 1);
  if (!mine.length) return;
  addMessage(state, { from: 'Head of Youth Development', category: 'youth', subject: 'Decisions needed on our oldest youngsters', body: `${mine.map((p) => `${p.first} ${p.last} (${p.position}, ${'★'.repeat(youthStars(state, p))})`).join(', ')} will be too old for the youth team next season. Promote them to the first team on the Youth screen before the season ends, or they will leave.` });
}
