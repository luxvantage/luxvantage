import { grassrootsStadium } from './stadium';
import { newSeasonBudgets } from './transfers';
import { newSeasonFinance } from './finance';
import { CLUBS_PER_TIER, SQUAD_TEMPLATE, TIER_COUNT, TIER_NAMES, TIERS } from './config';
import { FORMATION_IDS } from './formations';
import { clubSuffix, nickname, personName, stadiumName, townName } from './names';
import { generatePlayer, squadTarget } from './playerGen';
import { Rng, clamp } from './rng';
import { ROLE_OF, SHIRT_NUMBERS, type RoleGroup } from './types';
import type { Club, ClubColors, CrestSpec, FormationId, GameState, Manager, Position } from './types';
import { startSeason } from './season';
import { addMessage } from './inbox';
import { ensureStaff } from './staff';
import { ensureCareer } from './career';
import { newBoardSeason } from './board';
import { seedYouth } from './youth';

export const GAME_VERSION = 1;

const COLOURS = [
  '#c8102e', '#003399', '#1b5e20', '#f9a825', '#6a1b9a', '#000000', '#ffffff', '#e65100', '#0277bd', '#880e4f',
  '#37474f', '#5d4037', '#00897b', '#7cb342', '#d81b60', '#283593', '#b71c1c', '#ffd600', '#4e342e', '#90caf9',
  '#2e7d32', '#ad1457', '#fbc02d', '#212121', '#8d6e63',
];

const PATTERNS: CrestSpec['pattern'][] = ['plain', 'stripes', 'halves', 'chevron', 'cross', 'hoops', 'sash', 'quarters'];
const EMBLEMS: CrestSpec['emblem'][] = ['star', 'ball', 'tower', 'crown', 'bird', 'oak', 'anchor', 'lion', 'none'];

function pickColours(rng: Rng): ClubColors {
  const primary = rng.pick(COLOURS);
  let secondary = rng.pick(COLOURS);
  while (secondary === primary) secondary = rng.pick(COLOURS);
  // ensure decent contrast: if both dark, use white
  if (luminance(primary) < 0.25 && luminance(secondary) < 0.25) secondary = '#ffffff';
  if (luminance(primary) > 0.7 && luminance(secondary) > 0.7) secondary = '#111111';
  return { primary, secondary };
}

export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function initials(name: string): string {
  const words = name.split(' ');
  if (words.length === 1) return name.slice(0, 3).toUpperCase();
  const first = words[0];
  const last = words[words.length - 1];
  if (last === 'FC') return `${first.slice(0, 2).toUpperCase()}FC`;
  return `${first[0]}${last[0]}`.toUpperCase();
}

function shortName(name: string, used: Set<string>): string {
  const base = name.replace(/[^A-Za-z]/g, '').toUpperCase();
  const candidates = [base.slice(0, 3), base[0] + base.slice(2, 4), base[0] + base[1] + base[3], base[0] + base[2] + base[3], base[0] + base.slice(-2)];
  for (const c of candidates) if (c.length === 3 && !used.has(c)) { used.add(c); return c; }
  for (let i = 0; i < 26; i++) {
    const c = base.slice(0, 2) + String.fromCharCode(65 + i);
    if (!used.has(c)) { used.add(c); return c; }
  }
  return base.slice(0, 3);
}

export function createManager(state: GameState, rng: Rng, reputation: number, clubId: number | null): Manager {
  const { first, last } = personName(rng);
  const id = state.nextIds.manager++;
  const m: Manager = {
    id,
    name: `${first} ${last}`,
    clubId,
    reputation: Math.round(clamp(reputation, 1, 100)),
    formation: rng.weighted<FormationId>(FORMATION_IDS, [5, 4, 4, 2, 1, 1, 2, 2]),
    isUser: false,
    born: state.season - rng.int(34, 64),
  };
  state.managers[id] = m;
  return m;
}

export interface NewWorldOptions {
  seed: number;
  season?: number;
}

/** Build the whole football world: 100 clubs across 5 tiers with full squads and managers. */
export function createWorld(opts: NewWorldOptions): GameState {
  const season = opts.season ?? 2026;
  const state: GameState = {
    version: GAME_VERSION,
    rng: opts.seed >>> 0,
    seed: opts.seed,
    season,
    day: 0,
    clubs: [],
    players: {},
    managers: {},
    leagues: [],
    fixtures: [],
    calendar: [],
    cup: { rounds: [], alive: [], reached: {}, winner: null },
    playoffs: [],
    userClubId: -1,
    userManagerId: -1,
    nextIds: { player: 1, manager: 1, fixture: 1, message: 1 },
    inbox: [],
    history: [],
    offseason: false,
    lastMatchdaySummary: null,
  };
  const rng = new Rng(state);
  const usedTowns = new Set<string>();
  const usedNames = new Set<string>();
  const usedShort = new Set<string>();

  for (let tier = 0; tier < TIER_COUNT; tier++) {
    const cfg = TIERS[tier];
    const league = { tier, name: TIER_NAMES[tier], clubIds: [] as number[] };
    for (let i = 0; i < CLUBS_PER_TIER; i++) {
      // strength within tier: +5 (best) .. -5 (worst), plus noise
      const rel = 1 - i / (CLUBS_PER_TIER - 1); // 1 best .. 0 worst
      let quality = (rel - 0.5) * 9 + rng.normal(0, 1);
      if (tier === 0 && i < 3) quality += 4 - i; // a few elite giants
      if (tier === TIER_COUNT - 1) quality += 0; // bottom tier
      let name = '';
      for (let t = 0; t < 50; t++) {
        const town = townName(rng, usedTowns);
        name = `${town} ${clubSuffix(rng)}`;
        if (!usedNames.has(name)) break;
      }
      usedNames.add(name);
      const town = name.split(' ')[0];
      const id = state.clubs.length;
      const capT = clamp(rel + rng.normal(0, 0.15), 0, 1);
      const capacity = Math.round((cfg.capacity[0] + (cfg.capacity[1] - cfg.capacity[0]) * capT * capT) / 100) * 100;
      const balT = clamp(rel + rng.normal(0, 0.2), 0, 1);
      const balance = Math.round((cfg.balance[0] + (cfg.balance[1] - cfg.balance[0]) * balT * balT) / 1000) * 1000;
      const reputation = Math.round(cfg.reputation[0] + (cfg.reputation[1] - cfg.reputation[0]) * clamp(rel + rng.normal(0, 0.1), 0, 1));
      const fac = () => clamp(Math.round(cfg.facilities[0] + (cfg.facilities[1] - cfg.facilities[0]) * clamp(rel + rng.normal(0, 0.25), 0, 1)), 1, 10);
      const colors = pickColours(rng);
      const club: Club = {
        id,
        name,
        short: shortName(name, usedShort),
        nickname: nickname(rng),
        colors,
        crest: {
          shape: rng.int(0, 3) as CrestSpec['shape'],
          pattern: rng.pick(PATTERNS),
          emblem: rng.pick(EMBLEMS),
          initials: initials(name),
        },
        stadium: { name: stadiumName(rng, town), capacity },
        founded: rng.int(1867, 1935),
        reputation,
        tier,
        balance,
        managerId: -1,
        facilities: { stadium: fac(), training: fac(), academy: fac(), youthRecruitment: fac(), medical: fac() },
        fanHappiness: rng.int(50, 70),
        history: [],
        trophies: [],
      };
      state.clubs.push(club);
      league.clubIds.push(id);
      const mgr = createManager(state, rng, reputation * 0.8 + rng.normal(0, 8), id);
      club.managerId = mgr.id;
      generateSquad(state, rng, club, quality);
    }
    state.leagues.push(league);
  }
  // pool of unemployed managers
  for (let i = 0; i < 30; i++) createManager(state, rng, rng.int(10, 70), null);
  // pool of out-of-contract players, mostly lower-league level
  const positions = Object.keys(SQUAD_TEMPLATE) as Position[];
  for (let i = 0; i < 140; i++) {
    const tier = rng.weighted([1, 2, 3, 4], [1, 2, 4, 6]);
    const age = clamp(Math.round(rng.normal(27, 5)), 18, 35);
    const ovr = squadTarget(rng, tier, 0, rng.int(1, 4));
    generatePlayer(state, rng, { position: rng.pick(positions), ovr, age, clubId: null, tier, season: state.season });
  }
  ensureStaff(state);
  seedYouth(state, rng);
  return state;
}

/**
 * The positions a fresh squad is built from, each with its depth rank inside its role
 * (0 = first choice). Left and right alternate so both flanks get a starter.
 */
function squadSlots(rng: Rng): { pos: Position; r: number }[] {
  const byRole = new Map<RoleGroup, Position[]>();
  for (const pos of Object.keys(SQUAD_TEMPLATE) as Position[]) (byRole.get(ROLE_OF[pos]) ?? byRole.set(ROLE_OF[pos], []).get(ROLE_OF[pos])!).push(pos);
  const out: { pos: Position; r: number }[] = [];
  for (const [role, list] of byRole) {
    // wide players: some clubs have wingers as first choice, others wide midfielders
    const order = role === 'W' && rng.chance(0.5) ? ['LW', 'RW', 'LM', 'RM'] as Position[] : list;
    const left = new Map(order.map((p) => [p, SQUAD_TEMPLATE[p]]));
    let r = 0;
    while ([...left.values()].some((n) => n > 0)) {
      for (const pos of order) if (left.get(pos)! > 0) { out.push({ pos, r: r++ }); left.set(pos, left.get(pos)! - 1); }
    }
  }
  return out;
}

export function generateSquad(state: GameState, rng: Rng, club: Club, quality: number) {
  const numbersUsed = new Set<number>();
  const defaultNumbers = SHIRT_NUMBERS;
  for (const { pos, r } of squadSlots(rng)) {
    {
      const age = r >= 2 && rng.chance(0.45) ? rng.int(17, 21) : clamp(Math.round(rng.normal(26, 4)), 18, 35);
      let target = squadTarget(rng, club.tier, quality, r);
      if (age <= 20) target -= (21 - age) * 1.5;
      // occasional world-class players at the biggest clubs
      if (club.tier === 0 && r === 0 && quality > 5 && rng.chance(0.3)) target = rng.int(89, 93);
      const p = generatePlayer(state, rng, { position: pos, ovr: target, age, clubId: club.id, tier: club.tier, season: state.season });
      let num = defaultNumbers[pos].find((n) => !numbersUsed.has(n));
      if (num === undefined) { num = 24; while (numbersUsed.has(num)) num++; }
      numbersUsed.add(num);
      p.squadNumber = num;
    }
  }
}

/** Put the human manager in charge of a club. */
export function setUserClub(state: GameState, clubId: number, managerName: string) {
  const club = state.clubs[clubId];
  const old = state.managers[club.managerId];
  if (old) old.clubId = null;
  const id = state.nextIds.manager++;
  const m: Manager = {
    id, name: managerName || 'The Gaffer', clubId, reputation: Math.max(10, club.reputation - 15),
    formation: '4-4-2', isUser: true, born: state.season - 38,
  };
  state.managers[id] = m;
  club.managerId = id;
  state.userClubId = clubId;
  state.userManagerId = id;
}

export function newGame(opts: { seed: number; clubId?: number; managerName: string; world?: GameState }): GameState {
  const state = opts.world ?? createWorld({ seed: opts.seed });
  const clubId = opts.clubId ?? state.leagues[TIER_COUNT - 1].clubIds[0];
  setUserClub(state, clubId, opts.managerName);
  const club = state.clubs[clubId];
  // a bottom-tier start means a grassroots ground: a railing round a muddy pitch, about 300 fans
  if (club.tier === TIER_COUNT - 1) {
    club.ground = grassrootsStadium(club.name);
    club.stadium.capacity = 300;
    // a grassroots club pays its players part-time wages: about what a small ground can support
    const squad = Object.values(state.players).filter((p) => p.clubId === clubId && p.contract);
    const bill = squad.reduce((a, p) => a + p.contract!.wage, 0);
    const target = 3_100; // £ a week, about £160k a season
    if (bill > target) for (const p of squad) p.contract!.wage = Math.max(30, Math.round((p.contract!.wage * target) / bill / 10) * 10);
  }
  startSeason(state);
  newSeasonFinance(state);
  newSeasonBudgets(state);
  ensureCareer(state);
  newBoardSeason(state, 60);
  addMessage(state, {
    from: 'Chairman',
    category: 'board',
    subject: `Welcome to ${club.name}`,
    body: `Welcome to ${club.stadium.name}, ${opts.managerName}. We play in the ${TIER_NAMES[club.tier]}, and the fans dream of climbing up the leagues. Get to know the squad, then press Continue to get to our first match.`,
  });
  if (club.ground) {
    addMessage(state, {
      from: 'Chairman',
      category: 'finance',
      subject: 'Our ground is far too small',
      body: `Our ground only holds ${club.stadium.capacity} people, but over a thousand would come if they could get in. Right now the wage bill is bigger than our income, so this is the first thing to fix.\n\nGrass banks are cheap (about £5,000 each, ready in ten days) and each one lets in a few hundred more fans. Go to Club → Stadium and build them on all four sides straight away.`,
      link: { type: 'stadium' },
    });
  }
  return state;
}
