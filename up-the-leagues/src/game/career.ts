// The human manager's career: every match, season, trophy and transfer, plus the
// summary shown on the career-over screen and saved to the Hall of Fame.

import { TIER_NAMES } from './config';
import type { Club, Fixture, GameState, Player } from './types';

export interface CareerSeason { season: number; clubId: number; clubName: string; tier: number; position: number; points: number; promoted?: boolean; relegated?: boolean; champion?: boolean }
export interface CareerDeal { playerId: number; name: string; fee: number; season: number; clubId: number; ovr: number }

export interface CareerLog {
  managerName: string;
  startSeason: number;
  clubs: { clubId: number; name: string; from: number }[];
  seasons: CareerSeason[];
  games: { p: number; w: number; d: number; l: number; gf: number; ga: number };
  biggestWin?: { text: string; margin: number; gf: number; season: number };
  unbeaten: { current: number; best: number };
  bestSeason?: { season: number; points: number; clubName: string; tier: number };
  trophies: { season: number; name: string; clubName: string }[];
  spent: number;
  earned: number;
  buys: CareerDeal[];
  sales: CareerDeal[];
  /** appearances and goals for the user's clubs while in charge */
  players: Record<number, { name: string; apps: number; goals: number; seed: number }>;
  /** what has already been added to `players` this season (see careerFlushPlayers) */
  counted?: Record<number, { season: number; apps: number; goals: number }>;
  awards: string[];
}

export function ensureCareer(state: GameState): CareerLog {
  if (state.career) return state.career;
  const club = state.clubs[state.userClubId];
  state.career = {
    managerName: state.managers[state.userManagerId]?.name ?? 'The Gaffer',
    startSeason: state.season,
    clubs: [{ clubId: club.id, name: club.name, from: state.season }],
    seasons: [], games: { p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 }, unbeaten: { current: 0, best: 0 },
    trophies: [], spent: 0, earned: 0, buys: [], sales: [], players: {}, awards: [],
  };
  return state.career;
}

export function careerAfterMatch(state: GameState, f: Fixture) {
  const uid = state.userClubId;
  if (state.careerOver || (f.home !== uid && f.away !== uid) || !f.result) return;
  const c = ensureCareer(state);
  const home = f.home === uid;
  const gf = home ? f.result.hg : f.result.ag, ga = home ? f.result.ag : f.result.hg;
  c.games.p++; c.games.gf += gf; c.games.ga += ga;
  if (gf > ga) c.games.w++; else if (gf < ga) c.games.l++; else c.games.d++;
  if (gf >= ga) { c.unbeaten.current++; c.unbeaten.best = Math.max(c.unbeaten.best, c.unbeaten.current); } else c.unbeaten.current = 0;
  const margin = gf - ga;
  if (margin > 0 && (!c.biggestWin || margin > c.biggestWin.margin || (margin === c.biggestWin.margin && gf > c.biggestWin.gf))) {
    const opp = state.clubs[home ? f.away : f.home];
    c.biggestWin = { text: `${gf}–${ga} v ${opp.name}`, margin, gf, season: state.season };
  }
}

export function careerTransfer(state: GameState, p: Player, fromId: number | null, toId: number, fee: number, kind: string) {
  if (state.careerOver || !state.career) return;
  const c = state.career;
  const uid = state.userClubId;
  const deal = { playerId: p.id, name: `${p.first} ${p.last}`, fee, season: state.season, clubId: uid, ovr: p.ovr };
  if (toId === uid && kind !== 'loan') { c.buys.push(deal); c.spent += fee; if (c.buys.length > 150) c.buys.shift(); }
  if (fromId === uid && kind === 'transfer') { c.sales.push(deal); c.earned += fee; if (c.sales.length > 150) c.sales.shift(); }
}

/** End of season, before promotion and relegation are applied. */
export function careerSeasonEnd(state: GameState, s: Omit<CareerSeason, 'clubId' | 'clubName'>) {
  if (state.careerOver) return;
  const c = ensureCareer(state);
  const club = state.clubs[state.userClubId];
  c.seasons.push({ ...s, clubId: club.id, clubName: club.name });
  if (!c.bestSeason || s.points > c.bestSeason.points) c.bestSeason = { season: s.season, points: s.points, clubName: club.name, tier: s.tier };
  for (const t of club.trophies) if (t.season === state.season) c.trophies.push({ season: t.season, name: t.name, clubName: club.name });
  careerFlushPlayers(state, club.id);
}

/**
 * Add this season's appearances and goals for a club's players to the career log.
 * Safe to call more than once a season (only the change since the last call is added),
 * so it runs at season end, when the manager leaves a club and when the career ends.
 */
export function careerFlushPlayers(state: GameState, clubId: number) {
  const c = ensureCareer(state);
  const counted = (c.counted ??= {});
  for (const id in counted) if (counted[id].season !== state.season) delete counted[id];
  for (const id in state.players) {
    const p = state.players[id];
    if (p.clubId !== clubId) continue;
    const apps = p.stats.apps + p.stats.subApps;
    const prev = counted[p.id] ?? { season: state.season, apps: 0, goals: 0 };
    const dApps = apps - prev.apps, dGoals = p.stats.goals - prev.goals;
    if (dApps <= 0 && dGoals <= 0) continue;
    const e = (c.players[p.id] ??= { name: `${p.first} ${p.last}`, apps: 0, goals: 0, seed: p.id });
    e.apps += Math.max(0, dApps); e.goals += Math.max(0, dGoals);
    counted[p.id] = { season: state.season, apps, goals: p.stats.goals };
  }
}

// --------------------------------------------------------------- summary

export interface CareerSummary {
  managerName: string;
  seasonsInCharge: number;
  clubs: string[];
  lastClub: { name: string; colors: Club['colors']; crest: Club['crest']; customBadge?: string };
  highestTier: number;
  positions: { season: number; tier: number; position: number; clubName: string }[];
  trophies: CareerLog['trophies'];
  records: { label: string; value: string }[];
  people: { label: string; name: string; detail: string; seed: number }[];
  totals: { label: string; value: string }[];
  rating: number;
  title: string;
  promotions: number;
  reason: string;
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

export function careerSummary(state: GameState, money: (v: number) => string): CareerSummary {
  const c = ensureCareer(state);
  const club = state.clubs[state.userClubId] ?? state.clubs[c.clubs[c.clubs.length - 1].clubId];
  const tiers = c.seasons.map((s) => s.tier);
  const highestTier = Math.min(club.tier, ...tiers);
  const promotions = c.seasons.filter((s) => s.promoted).length;
  const titles = c.seasons.filter((s) => s.champion).length;
  const g = c.games;
  const winPct = pct(g.w, g.p);

  const records: CareerSummary['records'] = [];
  if (c.biggestWin) records.push({ label: 'Biggest win', value: `${c.biggestWin.text} (${c.biggestWin.season}/${String((c.biggestWin.season + 1) % 100).padStart(2, '0')})` });
  if (c.bestSeason) records.push({ label: 'Best season', value: `${c.bestSeason.points} points with ${c.bestSeason.clubName} (${TIER_NAMES[c.bestSeason.tier]})` });
  records.push({ label: 'Longest unbeaten run', value: `${c.unbeaten.best} games` });
  const mostPts = c.seasons.reduce((m, s) => Math.max(m, s.points), 0);
  if (mostPts) records.push({ label: 'Most points in a season', value: `${mostPts}` });

  const people: CareerSummary['people'] = [];
  const bestBuy = [...c.buys].map((d) => ({ d, e: c.players[d.playerId] })).filter((x) => x.e).sort((a, b) => (b.e!.apps + b.e!.goals * 2) - (a.e!.apps + a.e!.goals * 2))[0];
  if (bestBuy) people.push({ label: 'Best signing', name: bestBuy.d.name, detail: `${bestBuy.e!.apps} games, ${bestBuy.e!.goals} goals (cost ${bestBuy.d.fee ? money(bestBuy.d.fee) : 'nothing'})`, seed: bestBuy.d.playerId });
  const recordBuy = [...c.buys].sort((a, b) => b.fee - a.fee)[0];
  if (recordBuy && recordBuy.fee > 0) people.push({ label: 'Record signing', name: recordBuy.name, detail: money(recordBuy.fee), seed: recordBuy.playerId });
  const recordSale = [...c.sales].sort((a, b) => b.fee - a.fee)[0];
  if (recordSale && recordSale.fee > 0) people.push({ label: 'Record sale', name: recordSale.name, detail: money(recordSale.fee), seed: recordSale.playerId });
  const clubIds = new Set(c.clubs.map((x) => x.clubId));
  const grad = Object.values(state.players).filter((p) => p.academy !== undefined && clubIds.has(p.academy) && !p.youth).sort((a, b) => b.ovr - a.ovr)[0];
  if (grad) people.push({ label: 'Best academy graduate', name: `${grad.first} ${grad.last}`, detail: `rated ${Math.round(grad.ovr)}`, seed: grad.id });
  const all = Object.entries(c.players).map(([id, e]) => ({ id: Number(id), ...e }));
  const scorer = [...all].sort((a, b) => b.goals - a.goals)[0];
  if (scorer && scorer.goals > 0) people.push({ label: 'Top scorer', name: scorer.name, detail: `${scorer.goals} goals`, seed: scorer.seed });
  const apps = [...all].sort((a, b) => b.apps - a.apps)[0];
  if (apps) people.push({ label: 'Most appearances', name: apps.name, detail: `${apps.apps} games`, seed: apps.seed });

  const totals = [
    { label: 'Games', value: `${g.p}` },
    { label: 'Won / drawn / lost', value: `${g.w} / ${g.d} / ${g.l}` },
    { label: 'Win rate', value: `${winPct}%` },
    { label: 'Goals', value: `${g.gf} scored, ${g.ga} conceded` },
    { label: 'Spent on transfers', value: money(c.spent) },
    { label: 'Earned from sales', value: money(c.earned) },
  ];

  // a rating out of 100 and a title
  const climb = 4 - highestTier;
  let rating = 25 + climb * 9 + promotions * 4 + titles * 3 + c.trophies.length * 2 + (winPct - 35) * 0.4;
  if (state.careerOver?.reason === 'bankrupt') rating -= 10;
  rating = Math.round(Math.max(1, Math.min(99, rating)));
  let title: string;
  if (highestTier === 0 && c.trophies.some((t) => t.name.startsWith('Top Flight') || t.name.includes('Cup'))) title = 'Top Flight Legend';
  else if (highestTier === 0) title = 'Top Flight Manager';
  else if (promotions >= 3) title = 'Promotion Specialist';
  else if (state.careerOver?.reason === 'bankrupt') title = 'Spent the Lot';
  else if (highestTier >= 3 && c.seasons.length >= 3) title = 'Non-League Hero';
  else if (c.trophies.length) title = 'Silverware Collector';
  else title = 'Journeyman';

  return {
    managerName: c.managerName,
    seasonsInCharge: c.seasons.length,
    clubs: c.clubs.map((x) => x.name),
    lastClub: { name: club.name, colors: club.colors, crest: club.crest, customBadge: club.customBadge },
    highestTier,
    positions: c.seasons.map((s) => ({ season: s.season, tier: s.tier, position: s.position, clubName: s.clubName })),
    trophies: c.trophies,
    records, people, totals, rating, title, promotions,
    reason: state.careerOver?.text ?? '',
  };
}

export interface HallOfFameEntry {
  id: number;
  savedAt: number;
  managerName: string;
  club: CareerSummary['lastClub'];
  seasons: number;
  highestTier: number;
  trophies: number;
  promotions: number;
  rating: number;
  title: string;
  best: string[];
}

export function hallOfFameEntry(s: CareerSummary): HallOfFameEntry {
  const best: string[] = [];
  if (s.trophies.length) best.push(...s.trophies.slice(-3).map((t) => `${t.name} (${t.season}/${String((t.season + 1) % 100).padStart(2, '0')})`));
  if (s.promotions) best.push(`${s.promotions} promotion${s.promotions > 1 ? 's' : ''}`);
  best.push(`Reached the ${TIER_NAMES[s.highestTier]}`);
  return {
    id: Date.now(), savedAt: Date.now(), managerName: s.managerName, club: s.lastClub, seasons: s.seasonsInCharge,
    highestTier: s.highestTier, trophies: s.trophies.length, promotions: s.promotions, rating: s.rating, title: s.title, best,
  };
}
