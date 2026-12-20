/**
 * Headless balance report: simulates N seasons with no human input and prints
 * statistics used to tune the game.
 *
 *   npm run balance            # 20 seasons, random seed
 *   npm run balance -- 10 42   # 10 seasons, seed 42
 *   npm run balance -- 10 42 --bot   # a strong autopilot manages the user's club
 */
import { TIER_COUNT, TIER_NAMES } from '../src/game/config';
import { formatMoney } from '../src/game/economy';
import { advance, processDay } from '../src/game/season';
import type { GameState } from '../src/game/types';
import { newGame } from '../src/game/world';
import { takeJob } from '../src/game/board';
import { ensureCareer } from '../src/game/career';
import { autopilot, botStats } from './autopilot';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const bot = process.argv.includes('--bot');
const seasons = Number(args[0] ?? 20);
const seed = Number(args[1] ?? Math.floor(Math.random() * 2 ** 31));

const pct = (xs: number[], p: number) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const pad = (s: string | number, n: number) => String(s).padStart(n);
const padR = (s: string | number, n: number) => String(s).padEnd(n);

function ratingSnapshot(state: GameState) {
  const out: { tier: number; p10: number; p50: number; p90: number; max: number; elite: number; n: number; avgAge: number }[] = [];
  for (let t = 0; t < TIER_COUNT; t++) {
    const ps = Object.values(state.players).filter((p) => p.clubId !== null && !p.youth && state.clubs[p.clubId].tier === t);
    const r = ps.map((p) => p.ovr);
    out.push({
      tier: t, p10: pct(r, 0.1), p50: pct(r, 0.5), p90: pct(r, 0.9), max: Math.max(...r),
      elite: r.filter((x) => x >= 90).length, n: ps.length, avgAge: mean(ps.map((p) => state.season - p.born)),
    });
  }
  return out;
}

function pickBottomClub(seed: number): number {
  const w = newGame({ seed, managerName: 'x' });
  const bottom = w.leagues[TIER_COUNT - 1].clubIds.map((id) => w.clubs[id]).sort((a, b) => a.reputation - b.reputation);
  return bottom[Math.floor(bottom.length / 2)].id; // a mid-table club of the bottom tier
}

function balanceSnapshot(state: GameState) {
  return Array.from({ length: TIER_COUNT }, (_, t) => {
    const b = state.clubs.filter((c) => c.tier === t).map((c) => c.balance);
    return { tier: t, p10: pct(b, 0.1), p50: pct(b, 0.5), p90: pct(b, 0.9), negative: b.filter((x) => x < 0).length };
  });
}

const t0 = Date.now();
// with --bot, start at the weakest-looking club of the bottom tier, as a player would to test the climb
const state = newGame({ seed, managerName: 'Balance Bot', ...(bot ? { clubId: pickBottomClub(seed) } : {}) });
const careerEvents: string[] = [];
const startTier: Record<number, number> = Object.fromEntries(state.clubs.map((c) => [c.id, c.tier]));
const initialRatings = ratingSnapshot(state);

let goals = 0, matches = 0, homeWins = 0, draws = 0;
const champPts: number[][] = Array.from({ length: TIER_COUNT }, () => []);
const relegPts: number[][] = Array.from({ length: TIER_COUNT }, () => []);
const lowerTierCupWins: number[] = [];

for (let s = 0; s < seasons; s++) {
  const season = state.season;
  for (let i = 0; i < 600 && state.season === season; i++) {
    if (bot) autopilot(state);
    const r = advance(state, bot ? 1 : 400);
    if (r === 'halt') {
      if (state.careerOver) { const L = state.clubs[state.userClubId].finance?.season; const top = (d: 'in' | 'out') => Object.entries(L?.[d] ?? {}).sort((a, b) => (b[1] as number) - (a[1] as number)).slice(0, 5).map(([k, v]) => `${k} ${formatMoney(v as number)}`).join(', '); careerEvents.push(`${state.season} day ${state.day}: career over (${state.careerOver.reason}) - ${state.careerOver.text}${bot ? `\n      in: ${top('in')}\n      out: ${top('out')}` : ''}`); state.careerOver = undefined; state.board = undefined; { const c = state.clubs[state.userClubId]; if (c.balance < 0) c.balance = 0; } }
      if (state.jobHunt) { const o = state.jobHunt.offers[0]; careerEvents.push(`${state.season}: sacked, ${o ? `took ${state.clubs[o.clubId].name}` : 'no offers'}`); if (o) takeJob(state, o.clubId); else state.jobHunt = undefined; }
      continue;
    }
    if (r === 'match') processDay(state);
    if (r === 'seasonEnd') {
      for (const f of state.fixtures) {
        if (f.comp !== 'league' || !f.result) continue;
        matches++; goals += f.result.hg + f.result.ag;
        if (f.result.hg > f.result.ag) homeWins++; else if (f.result.hg === f.result.ag) draws++;
      }
      const h = state.history[state.history.length - 1];
      for (const t of h.tables) {
        champPts[t.tier].push(t.rows[0].pts);
        relegPts[t.tier].push(t.rows[16].pts); // safety line (17th)
      }
      if (h.cupWinner) {
        const tier = state.clubs[h.cupWinner.clubId].history.at(-1)!.tier;
        lowerTierCupWins.push(tier);
      }
    }
  }
  process.stdout.write(`\rSimulated ${s + 1}/${seasons} seasons…`);
}
process.stdout.write('\n');

// ---------------------------------------------------------------- analysis
const promotions = state.clubs.map((c) => c.history.filter((h) => h.promoted).length);
const relegations = state.clubs.map((c) => c.history.filter((h) => h.relegated).length);

/** Fastest climbs from the bottom tier to the top flight */
const climbs: { club: string; seasons: number; from: number }[] = [];
for (const c of state.clubs) {
  let start: number | null = null;
  for (const h of c.history) {
    if (h.tier === TIER_COUNT - 1) start = h.season;
    if (h.tier === 0 && start !== null) { climbs.push({ club: c.name, seasons: h.season - start, from: start }); start = null; }
  }
}
const yoyo = state.clubs.filter((c) => c.history.filter((h) => h.promoted).length >= 3 && c.history.filter((h) => h.relegated).length >= 3).length;

const lines: string[] = [];
const out = (s = '') => lines.push(s);
out(`=== Up the Leagues balance report ===`);
out(`seed ${seed}, ${seasons} seasons, ${((Date.now() - t0) / 1000).toFixed(1)}s (${((Date.now() - t0) / seasons / 1000).toFixed(2)}s per season)`);
out();
out(`Matches: goals/game ${(goals / matches).toFixed(2)}, home wins ${((homeWins / matches) * 100).toFixed(1)}%, draws ${((draws / matches) * 100).toFixed(1)}%, away wins ${(((matches - homeWins - draws) / matches) * 100).toFixed(1)}%`);
{
  const log = state.transfers?.log ?? [];
  const perm = log.filter((e) => !e.loan && e.from !== null && e.to !== null);
  const free = log.filter((e) => e.from === null);
  const released = log.filter((e) => e.to === null);
  const fees = perm.reduce((a, e) => a + e.fee, 0);
  out(`Transfers (last ${Math.min(seasons, 600)} logged): ${perm.length} paid moves (${formatMoney(fees)} total, biggest ${formatMoney(Math.max(0, ...perm.map((e) => e.fee)))}), ${free.length} free signings, ${released.length} released/free leavers`);
}
out();
out('Points per tier                      champion (min/avg/max)   17th place avg');
for (let t = 0; t < TIER_COUNT; t++) {
  out(`  ${padR(TIER_NAMES[t], 34)} ${pad(Math.min(...champPts[t]), 4)} ${pad(mean(champPts[t]).toFixed(1), 6)} ${pad(Math.max(...champPts[t]), 4)}            ${mean(relegPts[t]).toFixed(1)}`);
}
out();
out('Movement');
out(`  clubs promoted at least once:   ${promotions.filter((n) => n > 0).length}/100`);
out(`  clubs relegated at least once:  ${relegations.filter((n) => n > 0).length}/100`);
out(`  most promotions by one club:    ${Math.max(...promotions)}`);
out(`  yo-yo clubs (3+ up and 3+ down): ${yoyo}`);
const startedBottom = state.clubs.filter((c) => startTier[c.id] === TIER_COUNT - 1);
out(`  of the 20 clubs that started in the ${TIER_NAMES[TIER_COUNT - 1]}: now in tiers ${startedBottom.map((c) => c.tier + 1).sort().join(',')}`);
const startedTop = state.clubs.filter((c) => startTier[c.id] === 0);
out(`  of the 20 clubs that started in the Top Flight: now in tiers ${startedTop.map((c) => c.tier + 1).sort().join(',')}`);
out(`  bottom-to-top climbs: ${climbs.length}${climbs.length ? `, fastest ${Math.min(...climbs.map((c) => c.seasons))} seasons, average ${mean(climbs.map((c) => c.seasons)).toFixed(1)}` : ''}`);
for (const c of climbs.sort((a, b) => a.seasons - b.seasons).slice(0, 5)) out(`     ${c.club}: ${c.seasons} seasons (from ${c.from})`);
out(`  cup winners by tier (1=top): ${[1, 2, 3, 4, 5].map((t) => `${t}:${lowerTierCupWins.filter((x) => x === t - 1).length}`).join(' ')}`);
out();
out('Player ratings by tier   start: p10 / p50 / p90 / max (90+)  ->  end: p10 / p50 / p90 / max (90+)   avg age   squad size');
const endRatings = ratingSnapshot(state);
for (let t = 0; t < TIER_COUNT; t++) {
  const a = initialRatings[t], b = endRatings[t];
  out(`  ${padR(TIER_NAMES[t], 18)} ${pad(a.p10, 3)} / ${pad(a.p50, 3)} / ${pad(a.p90, 3)} / ${pad(a.max, 3)} (${a.elite})   ->   ${pad(b.p10, 3)} / ${pad(b.p50, 3)} / ${pad(b.p90, 3)} / ${pad(b.max, 3)} (${b.elite})      ${b.avgAge.toFixed(1)}      ${(b.n / 20).toFixed(1)}`);
}
out(`  total players in world: ${Object.keys(state.players).length}, free agents: ${Object.values(state.players).filter((p) => p.clubId === null).length}`);
out();
out('Club balances by tier (end):  p10 / median / p90   clubs in debt');
for (const b of balanceSnapshot(state)) out(`  ${padR(TIER_NAMES[b.tier], 18)} ${pad(formatMoney(b.p10), 9)} / ${pad(formatMoney(b.p50), 9)} / ${pad(formatMoney(b.p90), 9)}   ${b.negative}`);
out();
out('Last full season, median per club by tier (current tier):  income / spending  · gate · TV · sponsor · wages · avg crowd / capacity');
for (let t = 0; t < 5; t++) {
  const cs = state.clubs.filter((c) => c.tier === t && c.finance?.lastSeason);
  const med = (xs: number[]) => { const a = [...xs].sort((x, y) => x - y); return a[Math.floor(a.length / 2)] ?? 0; };
  const L = (c: (typeof cs)[number]) => c.finance!.lastSeason!;
  const sum = (o: Record<string, number | undefined>) => Object.values(o).reduce((a: number, b) => a + (b ?? 0), 0);
  out(`  ${padR(TIER_NAMES[t], 18)} ${pad(formatMoney(med(cs.map((c) => sum(L(c).in)))), 8)} / ${pad(formatMoney(med(cs.map((c) => sum(L(c).out)))), 8)}  · ${formatMoney(med(cs.map((c) => (L(c).in.gate ?? 0) + (L(c).in.seasonTickets ?? 0))))} · ${formatMoney(med(cs.map((c) => L(c).in.tv ?? 0)))} · ${formatMoney(med(cs.map((c) => L(c).in.sponsor ?? 0)))} · ${formatMoney(med(cs.map((c) => L(c).out.wages ?? 0)))} · ${med(cs.map((c) => c.finance!.lastAvgCrowd ?? 0)).toLocaleString()} / ${med(cs.map((c) => c.stadium.capacity)).toLocaleString()}`);
}
out();
out(`User career${bot ? ' (autopilot)' : ' (no input: the assistant picks the team)'}`);
{
  const c = ensureCareer(state);
  const line = c.seasons.map((x) => `${x.tier + 1}:${x.position}${x.promoted ? '▲' : x.relegated ? '▼' : ''}`).join(' ');
  out(`  tier:position by season: ${line}`);
  const top = c.seasons.findIndex((x) => x.tier === 0);
  out(`  reached the Top Flight: ${top >= 0 ? `season ${top + 1}` : 'no'}; promotions ${c.seasons.filter((x) => x.promoted).length}, relegations ${c.seasons.filter((x) => x.relegated).length}, trophies ${c.trophies.length}`);
  out(`  games ${c.games.p}, W${c.games.w} D${c.games.d} L${c.games.l}; spent ${formatMoney(c.spent)}, earned ${formatMoney(c.earned)}`);
  for (const e of careerEvents) out(`  ${e}`);
  if (bot) out(`  bot: ${botStats.signings} signings (${formatMoney(botStats.spent)}), ${botStats.sales} sales (${formatMoney(botStats.earned)}), ${botStats.staffHired} staff hired, ${botStats.builds} builds, ${botStats.promotedYouth} youth promoted, ${botStats.loans} loans`);
}
const u = state.clubs[state.userClubId];
out(`  user club: ${u.name} (${TIER_NAMES[u.tier]}) balance ${formatMoney(u.balance)}, capacity ${u.stadium.capacity}`);
console.log(lines.join('\n'));
