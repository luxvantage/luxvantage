// Stadium builder: plain data + rules, no UI. Every part of the ground has a level;
// upgrades cost money, take days to build and change capacity, income and effects.
//
// Layout (used by the 3D view too): the pitch runs along x. North is the main stand
// (tunnel, dugouts, directors' box). North/South are the long sides, East/West the ends.

import { TIER_NAMES } from './config';

export type SideId = 'north' | 'east' | 'south' | 'west';
export type CornerId = 'corner_ne' | 'corner_nw' | 'corner_se' | 'corner_sw';
export type PartId =
  | 'pitch' | SideId | CornerId
  | 'floodlights' | 'carPark' | 'changing' | 'dugouts' | 'tunnel' | 'directorsBox' | 'roofBadge'
  | 'shop' | 'food' | 'screen' | 'ticketOffice' | 'turnstiles' | 'offices' | 'trophyRoom';

export const SIDES: SideId[] = ['north', 'east', 'south', 'west'];
export const CORNERS: CornerId[] = ['corner_ne', 'corner_nw', 'corner_se', 'corner_sw'];
export const MAIN_SIDE: SideId = 'north';
export const CORNER_SIDES: Record<CornerId, [SideId, SideId]> = {
  corner_ne: ['north', 'east'], corner_nw: ['north', 'west'], corner_se: ['south', 'east'], corner_sw: ['south', 'west'],
};
export const isSide = (p: PartId): p is SideId => (SIDES as string[]).includes(p);
export const isCorner = (p: PartId): p is CornerId => (CORNERS as string[]).includes(p);
/** ends hold less than the long sides */
export const sideScale = (s: SideId) => (s === 'north' || s === 'south' ? 1 : 0.7);

export interface LevelInfo {
  name: string;
  cost: number;
  days: number;
  /** spectators (sides: long-side figure, ends get 70%) */
  capacity?: number;
  /** weekly upkeep */
  upkeep: number;
  /** extra spend per fan per home game */
  perFan?: number;
  /** flat income per home game (boxes etc.) */
  perMatch?: number;
  /** lowest league allowed to build it (tier index, 0 = Top Flight) */
  minTier?: number;
  /** short effect text for the upgrade sheet */
  effect: string;
  roof?: boolean;
  seated?: boolean;
}

export interface PartInfo {
  label: string;
  group: 'Pitch' | 'Stands' | 'Corners' | 'Lights & access' | 'Facilities' | 'Extras';
  levels: LevelInfo[];
}

const SIDE_LEVELS: LevelInfo[] = [
  { name: 'Railing', cost: 0, days: 0, capacity: 85, upkeep: 10, effect: 'Fans stand along a rope by the pitch.' },
  { name: 'Grass bank', cost: 6_000, days: 10, capacity: 450, upkeep: 50, effect: 'A raised grassy slope: everyone can see.' },
  { name: 'Small terrace', cost: 30_000, days: 28, capacity: 1_200, upkeep: 200, effect: 'Concrete steps with crush barriers.' },
  { name: 'Covered terrace', cost: 90_000, days: 56, capacity: 2_200, upkeep: 500, roof: true, effect: 'A roof keeps the noise (and the rain) in.' },
  { name: 'Small seated stand', cost: 400_000, days: 100, capacity: 2_600, upkeep: 1_200, roof: true, seated: true, perFan: 1, effect: 'All-seater: pricier tickets, happier families.' },
  { name: 'Two-tier stand', cost: 2_800_000, days: 200, capacity: 8_000, upkeep: 6_000, roof: true, seated: true, perFan: 1.5, minTier: 2, effect: 'A proper big-ground stand.' },
  { name: 'Big stand with executive boxes', cost: 12_000_000, days: 330, capacity: 16_000, upkeep: 20_000, roof: true, seated: true, perFan: 2, perMatch: 60_000, minTier: 1, effect: 'Corporate boxes bring big match-day money.' },
];

export const PART_INFO: Record<PartId, PartInfo> = {
  pitch: {
    label: 'Pitch', group: 'Pitch', levels: [
      { name: 'Muddy field', cost: 0, days: 0, upkeep: 20, effect: 'Bobbly and boggy: more injuries, scrappy passing.' },
      { name: 'Proper grass', cost: 15_000, days: 21, upkeep: 150, effect: 'Fewer injuries, cleaner passing.' },
      { name: 'Drainage', cost: 60_000, days: 35, upkeep: 400, effect: 'No more waterlogged games.' },
      { name: 'Hybrid grass', cost: 350_000, days: 60, upkeep: 1_500, minTier: 3, effect: 'Pristine surface all season.' },
      { name: 'Undersoil heating', cost: 900_000, days: 45, upkeep: 3_500, minTier: 2, effect: 'Never frozen; best for passing football.' },
    ],
  },
  north: { label: 'Main stand', group: 'Stands', levels: SIDE_LEVELS },
  south: { label: 'South side', group: 'Stands', levels: SIDE_LEVELS },
  east: { label: 'East end', group: 'Stands', levels: SIDE_LEVELS },
  west: { label: 'West end', group: 'Stands', levels: SIDE_LEVELS },
  corner_ne: { label: 'North-east corner', group: 'Corners', levels: [] },
  corner_nw: { label: 'North-west corner', group: 'Corners', levels: [] },
  corner_se: { label: 'South-east corner', group: 'Corners', levels: [] },
  corner_sw: { label: 'South-west corner', group: 'Corners', levels: [] },
  floodlights: {
    label: 'Floodlights', group: 'Lights & access', levels: [
      { name: 'None', cost: 0, days: 0, upkeep: 0, effect: 'Afternoon kick-offs only.' },
      { name: 'Basic poles', cost: 45_000, days: 21, upkeep: 150, effect: 'Evening games possible.' },
      { name: 'Floodlight towers', cost: 350_000, days: 45, upkeep: 900, effect: 'TV-standard light: unlocks TV money.' },
      { name: 'Modern roof lights', cost: 1_500_000, days: 60, upkeep: 2_500, minTier: 1, effect: 'Bright, even light built into the stand roofs.' },
    ],
  },
  carPark: {
    label: 'Car park', group: 'Lights & access', levels: [
      { name: 'Gravel car park', cost: 0, days: 0, upkeep: 0, effect: 'Muddy and small.' },
      { name: 'Tarmac car park', cost: 40_000, days: 21, upkeep: 100, effect: '+4% attendance.' },
      { name: 'Multi-storey', cost: 2_500_000, days: 150, upkeep: 3_000, minTier: 2, effect: '+10% attendance.' },
    ],
  },
  changing: {
    label: 'Changing rooms', group: 'Facilities', levels: [
      { name: 'Portakabin', cost: 0, days: 0, upkeep: 20, effect: 'Cold showers if you are lucky.' },
      { name: 'Proper changing rooms', cost: 60_000, days: 40, upkeep: 300, effect: 'Player morale +3, easier signings.' },
      { name: 'Modern facilities', cost: 800_000, days: 90, upkeep: 2_000, minTier: 3, effect: 'Player morale +6, much easier signings.' },
    ],
  },
  dugouts: {
    label: 'Dugouts', group: 'Facilities', levels: [
      { name: 'Wooden dugout', cost: 0, days: 0, upkeep: 0, effect: 'A shed with a bench.' },
      { name: 'Brick dugouts', cost: 8_000, days: 7, upkeep: 20, effect: 'Small morale boost.' },
      { name: 'Modern dugouts', cost: 60_000, days: 14, upkeep: 60, effect: 'Heated seats for the subs.' },
    ],
  },
  tunnel: {
    label: 'Players\u2019 tunnel', group: 'Facilities', levels: [
      { name: 'None', cost: 0, days: 0, upkeep: 0, effect: 'Teams walk out past the car park.' },
      { name: 'Players\u2019 tunnel', cost: 40_000, days: 21, upkeep: 50, effect: 'A proper walk-out: small home boost.' },
    ],
  },
  directorsBox: {
    label: 'Directors\u2019 box', group: 'Facilities', levels: [
      { name: 'None', cost: 0, days: 0, upkeep: 0, effect: '' },
      { name: 'Directors\u2019 box', cost: 120_000, days: 30, upkeep: 300, perMatch: 3_000, effect: 'Keeps the board sweet; hospitality income.' },
    ],
  },
  roofBadge: {
    label: 'Badge on the roof', group: 'Extras', levels: [
      { name: 'None', cost: 0, days: 0, upkeep: 0, effect: '' },
      { name: 'Club badge on the roof', cost: 15_000, days: 7, upkeep: 20, effect: 'Your badge, big, on the main stand.' },
    ],
  },
  shop: {
    label: 'Club shop', group: 'Extras', levels: [
      { name: 'None', cost: 0, days: 0, upkeep: 0, effect: '' },
      { name: 'Club shop', cost: 30_000, days: 21, upkeep: 200, perFan: 1.2, effect: 'Shirts and scarves: merchandise income.' },
      { name: 'Megastore', cost: 900_000, days: 90, upkeep: 2_500, perFan: 3.5, minTier: 2, effect: 'Big merchandise income.' },
    ],
  },
  food: {
    label: 'Food & bar', group: 'Extras', levels: [
      { name: 'None', cost: 0, days: 0, upkeep: 0, effect: '' },
      { name: 'Food stalls', cost: 10_000, days: 7, upkeep: 60, perFan: 1.5, effect: 'Pies and tea: match-day income.' },
      { name: 'Bar & food court', cost: 150_000, days: 40, upkeep: 600, perFan: 4, effect: 'More match-day income, happier fans.' },
    ],
  },
  screen: {
    label: 'Scoreboard', group: 'Extras', levels: [
      { name: 'None', cost: 0, days: 0, upkeep: 0, effect: '' },
      { name: 'Scoreboard', cost: 12_000, days: 10, upkeep: 40, effect: 'Fans like knowing the score.' },
      { name: 'Big screen', cost: 400_000, days: 30, upkeep: 1_000, minTier: 3, effect: 'Replays and fan happiness.' },
    ],
  },
  ticketOffice: {
    label: 'Ticket office', group: 'Extras', levels: [
      { name: 'None', cost: 0, days: 0, upkeep: 0, effect: '' },
      { name: 'Ticket office', cost: 20_000, days: 14, upkeep: 100, effect: '+2% attendance.' },
    ],
  },
  turnstiles: {
    label: 'Turnstiles', group: 'Extras', levels: [
      { name: 'Open gate', cost: 0, days: 0, upkeep: 0, effect: 'Some fans just wander in for free.' },
      { name: 'Turnstiles', cost: 25_000, days: 14, upkeep: 80, effect: '+5% gate money (no freeloaders).' },
    ],
  },
  offices: {
    label: 'Club offices', group: 'Extras', levels: [
      { name: 'None', cost: 0, days: 0, upkeep: 0, effect: '' },
      { name: 'Club offices', cost: 150_000, days: 60, upkeep: 400, effect: '+5% sponsorship deals.' },
    ],
  },
  trophyRoom: {
    label: 'Trophy room', group: 'Extras', levels: [
      { name: 'None', cost: 0, days: 0, upkeep: 0, effect: '' },
      { name: 'Trophy room', cost: 60_000, days: 30, upkeep: 150, effect: 'Shows off your real trophies. Fans love it.' },
    ],
  },
};

export const ALL_PARTS = Object.keys(PART_INFO) as PartId[];

export interface StadiumBuild {
  part: PartId;
  level: number;
  days: number;
  daysLeft: number;
  cost: number;
}

export interface Stadium {
  name: string;
  levels: Record<PartId, number>;
  standNames: Record<SideId, string>;
  builds: StadiumBuild[];
  /** finished upgrades, newest last */
  log: { part: PartId; level: number; name: string }[];
}

export const MAX_CONCURRENT_BUILDS = 3;
/** share of a side's capacity still open while it's being rebuilt */
export const BUILD_OPEN_SHARE = 0.4;

export function grassrootsStadium(clubName: string): Stadium {
  const levels = Object.fromEntries(ALL_PARTS.map((p) => [p, 0])) as Record<PartId, number>;
  const base = clubName.replace(/\s+(FC|AFC|Town|United|City|Athletic|Rovers|Albion|Wanderers)$/i, '');
  return {
    name: `${base} Recreation Ground`,
    levels,
    standNames: { north: 'Main Stand', east: 'East End', south: 'South Side', west: 'West End' },
    builds: [],
    log: [],
  };
}

/** Level info for a corner, derived from the sides it joins. */
function cornerLevel(s: Stadium, c: CornerId): LevelInfo | null {
  const [a, b] = CORNER_SIDES[c];
  const lv = Math.min(s.levels[a], s.levels[b]);
  if (lv < 3) return null;
  const side = SIDE_LEVELS[Math.min(lv, 5)];
  const cap = Math.round(Math.min(sideCapacity(a, lv), sideCapacity(b, lv)) * 0.18);
  return {
    name: side.seated ? 'Filled-in seated corner' : 'Filled-in terraced corner',
    cost: Math.round(side.cost * 0.25),
    days: Math.round(side.days * 0.5),
    capacity: cap,
    upkeep: Math.round(side.upkeep * 0.2),
    perFan: side.perFan,
    roof: true,
    seated: side.seated,
    effect: `Joins the ${a} and ${b} stands: +${cap.toLocaleString()} capacity.`,
  };
}

export function sideCapacity(side: SideId, level: number): number {
  return Math.round((SIDE_LEVELS[level].capacity ?? 0) * sideScale(side));
}

/** Info for `level` of `part` (with side scaling and corners resolved). */
export function levelInfo(s: Stadium, part: PartId, level: number): LevelInfo | null {
  if (isCorner(part)) {
    if (level === 0) return { name: 'Open corner', cost: 0, days: 0, upkeep: 0, capacity: 0, effect: '' };
    return cornerLevel(s, part);
  }
  const l = PART_INFO[part].levels[level];
  if (!l) return null;
  if (isSide(part)) {
    const k = sideScale(part);
    return { ...l, capacity: Math.round((l.capacity ?? 0) * k), cost: Math.round(l.cost * k), upkeep: Math.round(l.upkeep * k), perMatch: l.perMatch && Math.round(l.perMatch * k) };
  }
  return l;
}

export function maxLevel(part: PartId): number {
  return isCorner(part) ? 1 : PART_INFO[part].levels.length - 1;
}

export function buildFor(s: Stadium, part: PartId): StadiumBuild | undefined {
  return s.builds.find((b) => b.part === part);
}

/** Why the next level of `part` can't be built right now (null = allowed). */
export function lockReason(s: Stadium, part: PartId, tier: number): string | null {
  const cur = s.levels[part];
  if (cur >= maxLevel(part)) return 'Fully upgraded.';
  if (buildFor(s, part)) return 'Already being built.';
  const next = cur + 1;
  if (isCorner(part)) {
    const [a, b] = CORNER_SIDES[part];
    if (s.levels[a] < 3 || s.levels[b] < 3) return `Build up both the ${s.standNames[a]} and ${s.standNames[b]} (covered terrace or better) first.`;
    if (buildFor(s, a) || buildFor(s, b)) return 'Wait for the neighbouring stands to finish.';
    return null;
  }
  const info = levelInfo(s, part, next)!;
  if (info.minTier !== undefined && tier > info.minTier) return `Only allowed in ${TIER_NAMES[info.minTier]} or higher.`;
  const main = s.levels[MAIN_SIDE];
  if ((part === 'tunnel' || part === 'directorsBox') && main < 4) return 'Needs a seated main stand.';
  if (part === 'dugouts' && next === 2 && main < 4) return 'Needs a seated main stand.';
  if (part === 'roofBadge' && main < 3) return 'Needs a roof on the main stand.';
  if (part === 'floodlights' && next === 3 && SIDES.filter((x) => s.levels[x] >= 4).length < 2) return 'Needs at least two seated stands with roofs.';
  if (part === 'trophyRoom' && s.levels.offices < 1) return 'Build the club offices first.';
  return null;
}

export interface UpgradeOption {
  part: PartId;
  from: LevelInfo;
  to: LevelInfo | null;
  level: number;
  capacityGain: number;
  incomeGain: number; // per home game at full house
  upkeepGain: number;
  locked: string | null;
}

export function upgradeOption(s: Stadium, part: PartId, tier: number): UpgradeOption {
  const cur = s.levels[part];
  const from = levelInfo(s, part, cur)!;
  const to = cur < maxLevel(part) ? levelInfo(s, part, cur + 1) : null;
  const fakeTo = to ?? from;
  const capacityGain = (fakeTo.capacity ?? 0) - (from.capacity ?? 0);
  const fans = stadiumEffects(s).capacity + Math.max(0, capacityGain);
  const incomeGain = to ? Math.round(((to.perFan ?? 0) - (from.perFan ?? 0)) * (isSide(part) || isCorner(part) ? (to.capacity ?? 0) : fans) + ((to.perMatch ?? 0) - (from.perMatch ?? 0)) + capacityGain * 12) : 0;
  return { part, from, to, level: cur + 1, capacityGain: to ? capacityGain : 0, incomeGain, upkeepGain: to ? to.upkeep - from.upkeep : 0, locked: to ? lockReason(s, part, tier) : 'Fully upgraded.' };
}

export interface StadiumEffects {
  capacity: number;
  seated: number;
  /** multiplier on injury chance */
  injuryMod: number;
  /** added to passing accuracy (fraction) */
  passingMod: number;
  moraleBonus: number;
  /** added to the chance a player agrees to join */
  signingBonus: number;
  attendanceMult: number;
  gateMult: number;
  sponsorMult: number;
  /** extra spend per fan per home game (food, shop, seats) */
  spendPerFan: number;
  perMatchIncome: number;
  upkeepWeekly: number;
  eveningGames: boolean;
  tvReady: boolean;
  /** 0-100, how impressive the ground is (feeds fan happiness and reputation) */
  appeal: number;
}

const PITCH_INJURY = [1.25, 1.1, 1.0, 0.9, 0.85];
const PITCH_PASSING = [-0.06, -0.02, 0, 0.03, 0.04];

export function stadiumEffects(s: Stadium): StadiumEffects {
  const L = s.levels;
  let capacity = 0, seated = 0, upkeep = 0, perFan = 0, perMatch = 0;
  for (const part of ALL_PARTS) {
    const info = levelInfo(s, part, L[part]);
    if (!info) continue;
    upkeep += info.upkeep;
    perMatch += info.perMatch ?? 0;
    if (isSide(part) || isCorner(part)) {
      let cap = info.capacity ?? 0;
      const b = buildFor(s, part);
      if (b) cap = isCorner(part) ? 0 : Math.round(cap * BUILD_OPEN_SHARE);
      capacity += cap;
      if (info.seated) seated += cap;
      perFan += (info.perFan ?? 0) * cap; // seat premium only for those fans
    }
  }
  const fanSpend = (['shop', 'food'] as PartId[]).reduce((a, p) => a + (levelInfo(s, p, L[p])?.perFan ?? 0), 0);
  const spendPerFan = (capacity ? perFan / capacity : 0) + fanSpend;
  const appealParts = SIDES.reduce((a, x) => a + L[x] * 4, 0) + CORNERS.reduce((a, c) => a + L[c] * 3, 0)
    + L.pitch * 3 + L.floodlights * 3 + L.screen * 3 + L.food * 2 + L.shop * 2 + L.trophyRoom * 3 + L.roofBadge * 2 + L.changing * 2;
  return {
    capacity,
    seated,
    injuryMod: PITCH_INJURY[L.pitch],
    passingMod: PITCH_PASSING[L.pitch],
    moraleBonus: [0, 3, 6][L.changing] + L.dugouts + L.tunnel,
    signingBonus: [0, 0.03, 0.08][L.changing],
    attendanceMult: [1, 1.04, 1.1][L.carPark] * (L.ticketOffice ? 1.02 : 1),
    gateMult: L.turnstiles ? 1.05 : 0.95,
    sponsorMult: L.offices ? 1.05 : 1,
    spendPerFan,
    perMatchIncome: perMatch,
    upkeepWeekly: upkeep,
    eveningGames: L.floodlights >= 1,
    tvReady: L.floodlights >= 2,
    appeal: Math.min(100, Math.round(appealParts * 1.15)),
  };
}

export type BuildResult = { ok: true; cost: number; build: StadiumBuild } | { ok: false; error: string };

/** Starts the next level of `part`. The caller takes `cost` from the club's balance. */
export function startBuild(s: Stadium, part: PartId, tier: number, balance: number): BuildResult {
  const opt = upgradeOption(s, part, tier);
  if (opt.locked) return { ok: false, error: opt.locked };
  if (!opt.to) return { ok: false, error: 'Fully upgraded.' };
  if (s.builds.length >= MAX_CONCURRENT_BUILDS) return { ok: false, error: `The builders can only handle ${MAX_CONCURRENT_BUILDS} jobs at once.` };
  if (balance < opt.to.cost) return { ok: false, error: 'Not enough money.' };
  const build: StadiumBuild = { part, level: opt.level, days: opt.to.days, daysLeft: opt.to.days, cost: opt.to.cost };
  s.builds.push(build);
  return { ok: true, cost: opt.to.cost, build };
}

/** Moves building work on by `days`. Returns the builds that finished. */
export function advanceBuilds(s: Stadium, days: number): StadiumBuild[] {
  const done: StadiumBuild[] = [];
  for (const b of s.builds) {
    b.daysLeft = Math.max(0, b.daysLeft - days);
    if (b.daysLeft === 0) done.push(b);
  }
  if (done.length) {
    s.builds = s.builds.filter((b) => b.daysLeft > 0);
    for (const b of done) {
      s.levels[b.part] = b.level;
      s.log.push({ part: b.part, level: b.level, name: levelInfo(s, b.part, b.level)?.name ?? '' });
    }
  }
  return done;
}

export const buildProgress = (b: StadiumBuild) => (b.days ? 1 - b.daysLeft / b.days : 1);

/** League ground rules. Returns the things the board will chase you for. */
export function complianceIssues(s: Stadium, tier: number): string[] {
  const out: string[] = [];
  const L = s.levels;
  const cap = stadiumEffects({ ...s, builds: [] }).capacity;
  if (tier <= 1) {
    const standing = SIDES.filter((x) => L[x] < 4);
    if (standing.length) out.push(`All-seater ground required: ${standing.map((x) => s.standNames[x]).join(', ')} still standing.`);
    if (L.floodlights < 2) out.push('Proper floodlight towers required.');
    if (L.pitch < 2) out.push('Pitch with drainage required.');
  } else if (tier === 2) {
    if (L.floodlights < 2) out.push('Proper floodlight towers required.');
    if (cap < 5_000) out.push('Capacity of at least 5,000 required.');
  } else if (tier === 3) {
    if (L.floodlights < 1) out.push('Floodlights required for evening games.');
    if (cap < 1_500) out.push('Capacity of at least 1,500 required.');
  }
  if (tier <= 3 && L.changing < 1) out.push('Proper changing rooms required.');
  return out;
}

/** Days the board gives you to meet the rules after promotion. */
export const COMPLIANCE_DEADLINE_DAYS = 180;

/**
 * Fan happiness change when an upgrade opens. Big ticket price rises in the same
 * season eat into the goodwill.
 */
export function openingHappiness(part: PartId, level: number, priceRisePct: number): number {
  const base = isSide(part) ? 2 + level : isCorner(part) ? 3 : part === 'pitch' || part === 'floodlights' ? 2 : 1;
  const penalty = priceRisePct > 10 ? (priceRisePct - 10) * 0.4 : 0;
  return Math.round((base - penalty) * 10) / 10;
}

export function partName(s: Stadium, part: PartId): string {
  return isSide(part) ? s.standNames[part] : PART_INFO[part].label;
}
