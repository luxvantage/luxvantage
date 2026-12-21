import { MATCH } from './config';
import { FORMATIONS } from './formations';
import { clamp, type Rng } from './rng';
import { matchRating, teamStrength, type Lineup } from './squad';
import { ROLE_OF, type RoleGroup } from './types';
import type { CardEvent, Fixture, GameState, GoalEvent, MatchResult, Player, Position } from './types';

export interface Participant {
  playerId: number;
  clubId: number;
  pos: Position;
  minutes: number;
  started: boolean;
}

export interface SimOutput {
  result: MatchResult;
  participants: Participant[];
}

const SCORE_W: Record<RoleGroup, number> = { GK: 0, CB: 0.55, FB: 0.45, DM: 0.6, CM: 1.4, AM: 2.8, W: 2.6, ST: 5 };
const ASSIST_W: Record<RoleGroup, number> = { GK: 0.05, CB: 0.4, FB: 1.2, DM: 0.9, CM: 1.8, AM: 2.6, W: 2.4, ST: 1.4 };
const CARD_W: Record<RoleGroup, number> = { GK: 0.2, CB: 1.6, FB: 1.3, DM: 1.8, CM: 1.1, AM: 0.6, W: 0.6, ST: 0.7 };

export const INJURY_TYPES: { name: string; min: number; max: number; w: number }[] = [
  { name: 'Bruised ankle', min: 3, max: 8, w: 20 },
  { name: 'Hamstring strain', min: 10, max: 28, w: 18 },
  { name: 'Calf strain', min: 7, max: 21, w: 14 },
  { name: 'Twisted knee', min: 7, max: 20, w: 10 },
  { name: 'Groin strain', min: 10, max: 25, w: 9 },
  { name: 'Concussion', min: 7, max: 14, w: 5 },
  { name: 'Broken foot', min: 40, max: 80, w: 3 },
  { name: 'Torn ankle ligaments', min: 30, max: 70, w: 4 },
  { name: 'Torn cruciate ligament', min: 180, max: 270, w: 1 },
  { name: 'Dead leg', min: 2, max: 5, w: 16 },
];

export function randomInjury(rng: Rng, medicalLevel = 5) {
  const t = rng.weighted(INJURY_TYPES, INJURY_TYPES.map((i) => i.w));
  const days = Math.round(rng.int(t.min, t.max) * (1.15 - medicalLevel * 0.03));
  return { name: t.name, days: Math.max(1, days) };
}

interface Side {
  clubId: number;
  lineup: Lineup;
  players: { p: Player; pos: Position; on: number; off: number }[];
}

function buildSide(state: GameState, clubId: number, lineup: Lineup): Side {
  const slots = FORMATIONS[lineup.formation];
  const players = lineup.starters
    .map((id, i) => ({ p: state.players[id], pos: slots[i].pos, on: 0, off: 90 }))
    .filter((x) => x.p);
  return { clubId, lineup, players };
}

/** AI-style substitutions: up to 3 changes between 55' and 85'. */
function makeSubs(state: GameState, rng: Rng, side: Side, maxSubs = 3) {
  const bench = side.lineup.bench.map((id) => state.players[id]).filter(Boolean);
  const subsCount = Math.min(maxSubs, bench.length, rng.int(2, 3));
  for (let i = 0; i < subsCount; i++) {
    const minute = rng.int(55, 85);
    // replace the weakest-stamina outfield starter still on the pitch
    const candidates = side.players.filter((x) => x.on === 0 && x.off === 90 && x.pos !== 'GK');
    if (!candidates.length) break;
    candidates.sort((a, b) => a.p.attrs.stamina - b.p.attrs.stamina + rng.normal(0, 8));
    const off = candidates[0];
    const sub = bench
      .filter((b) => !side.players.some((x) => x.p.id === b.id) && b.position !== 'GK')
      .sort((a, b) => matchRating(b, off.pos) - matchRating(a, off.pos))[0];
    if (!sub) break;
    off.off = minute;
    side.players.push({ p: sub, pos: off.pos, on: minute, off: 90 });
  }
}

function onPitchAt(side: Side, minute: number) {
  const on = side.players.filter((x) => x.on <= minute && x.off >= minute);
  return on.length ? on : side.players;
}

function pickScorer(rng: Rng, side: Side, minute: number) {
  const on = onPitchAt(side, minute);
  return rng.weighted(on, on.map((x) => SCORE_W[ROLE_OF[x.pos]] * Math.pow(x.p.attrs.finishing / 50, 2) * (x.pos === 'CB' ? x.p.attrs.heading / 60 : 1)));
}

function pickAssister(rng: Rng, side: Side, minute: number, exclude: number) {
  const on = onPitchAt(side, minute).filter((x) => x.p.id !== exclude);
  return rng.weighted(on, on.map((x) => ASSIST_W[ROLE_OF[x.pos]] * Math.pow((x.p.attrs.passing + x.p.attrs.vision + x.p.attrs.crossing) / 150, 2)));
}

/** Expected goals for each side from team strengths. */
export function expectedGoals(state: GameState, home: Lineup, away: Lineup, neutral = false) {
  const h = teamStrength(state, home);
  const a = teamStrength(state, away);
  const midDiff = h.mid - a.mid;
  const lh = MATCH.baseGoals * Math.exp(MATCH.strengthFactor * (h.att - a.def) + MATCH.midfieldFactor * midDiff) * (neutral ? 1 : MATCH.homeAdvantage);
  const la = MATCH.baseGoals * Math.exp(MATCH.strengthFactor * (a.att - h.def) - MATCH.midfieldFactor * midDiff) * (neutral ? 1 : MATCH.awayFactor);
  // soften mismatches: big favourites still win, but 9-0s should be very rare
  const soft = (l: number) => (l > 2.4 ? 2.4 + (l - 2.4) * 0.35 : l);
  return { lh: clamp(soft(lh), 0.15, 4.2), la: clamp(soft(la), 0.15, 4.2), h, a };
}

/**
 * Fast statistical match simulation used for every match the user does not watch.
 * Produces goals, scorers, cards, injuries and ratings.
 */
export function simulateQuick(
  state: GameState, rng: Rng, fixture: Fixture, home: Lineup, away: Lineup, knockout: boolean,
): SimOutput {
  const H = buildSide(state, fixture.home, home);
  const A = buildSide(state, fixture.away, away);
  makeSubs(state, rng, H);
  makeSubs(state, rng, A);
  const { lh, la, h, a } = expectedGoals(state, home, away, fixture.neutral);

  const goals: GoalEvent[] = [];
  const cards: CardEvent[] = [];
  const injuries: MatchResult['injuries'] = [];

  const addGoals = (side: Side, n: number, minLo: number, minHi: number) => {
    for (let i = 0; i < n; i++) {
      const minute = rng.int(minLo, minHi);
      const own = rng.chance(0.03);
      if (own) {
        const opp = side === H ? A : H;
        const on = onPitchAt(opp, minute).filter((x) => x.pos !== 'GK');
        const og = rng.pick(on.length ? on : opp.players);
        goals.push({ minute, clubId: side.clubId, scorerId: og.p.id, assistId: null, ownGoal: true });
        continue;
      }
      const pen = rng.chance(0.08);
      const scorer = pen
        ? onPitchAt(side, minute).sort((x, y) => (y.p.attrs.finishing + y.p.attrs.composure) - (x.p.attrs.finishing + x.p.attrs.composure))[0]
        : pickScorer(rng, side, minute);
      const assist = !pen && rng.chance(0.72) ? pickAssister(rng, side, minute, scorer.p.id) : null;
      goals.push({ minute, clubId: side.clubId, scorerId: scorer.p.id, assistId: assist?.p.id ?? null, penalty: pen || undefined });
    }
  };
  let hg = rng.poisson(lh);
  let ag = rng.poisson(la);
  addGoals(H, hg, 1, 90);
  addGoals(A, ag, 1, 90);

  let et = false;
  let pens: MatchResult['pens'];
  if (knockout && hg === ag) {
    et = true;
    const ehg = rng.poisson(lh / 3);
    const eag = rng.poisson(la / 3);
    addGoals(H, ehg, 91, 120);
    addGoals(A, eag, 91, 120);
    hg += ehg; ag += eag;
    if (hg === ag) {
      let ph = 0, pa = 0;
      for (let i = 0; i < 5; i++) { if (rng.chance(0.76)) ph++; if (rng.chance(0.76)) pa++; }
      while (ph === pa) { if (rng.chance(0.75)) ph++; if (rng.chance(0.75)) pa++; }
      pens = { h: ph, a: pa };
    }
  }
  goals.sort((x, y) => x.minute - y.minute);
  const endMinute = et ? 120 : 90;
  for (const s of [H, A]) for (const x of s.players) if (x.off === 90) x.off = endMinute;

  // cards
  for (const side of [H, A]) {
    const yellows = rng.poisson(1.7);
    const booked = new Set<number>();
    for (let i = 0; i < yellows; i++) {
      const minute = rng.int(5, endMinute);
      const on = onPitchAt(side, minute);
      const x = rng.weighted(on, on.map((o) => CARD_W[ROLE_OF[o.pos]] * (1.4 - o.p.attrs.tackling / 200)));
      if (booked.has(x.p.id)) {
        if (rng.chance(0.25)) { cards.push({ minute, clubId: side.clubId, playerId: x.p.id, red: true }); x.off = minute; }
        continue;
      }
      booked.add(x.p.id);
      cards.push({ minute, clubId: side.clubId, playerId: x.p.id, red: false });
    }
    if (rng.chance(0.035)) {
      const minute = rng.int(10, endMinute);
      const on = onPitchAt(side, minute);
      const x = rng.weighted(on, on.map((o) => CARD_W[ROLE_OF[o.pos]]));
      cards.push({ minute, clubId: side.clubId, playerId: x.p.id, red: true });
      x.off = minute;
    }
  }
  // injuries
  for (const side of [H, A]) {
    for (const x of [...side.players]) {
      const risk = 0.011 * (0.4 + x.p.injuryProneness / 60) * (x.p.fitness < 70 ? 1.6 : 1);
      if (rng.chance(risk)) {
        const minute = rng.int(Math.max(1, x.on), Math.max(x.on + 1, x.off));
        injuries.push({ minute, clubId: side.clubId, playerId: x.p.id });
      }
    }
  }
  cards.sort((x, y) => x.minute - y.minute);

  // ratings
  const ratings: Record<number, number> = {};
  const participants: Participant[] = [];
  for (const [side, gf, ga, str] of [[H, hg, ag, h], [A, ag, hg, a]] as const) {
    const teamAvg = str.avg;
    for (const x of side.players) {
      const mins = Math.max(0, x.off - x.on);
      participants.push({ playerId: x.p.id, clubId: side.clubId, pos: x.pos, minutes: mins, started: x.on === 0 });
      if (mins < 10) continue;
      let r = 6.3 + clamp(gf - ga, -3, 3) * 0.22 + (matchRating(x.p, x.pos) - teamAvg) * 0.035 + rng.normal(0, 0.45);
      for (const g of goals) {
        if (g.ownGoal && g.scorerId === x.p.id) r -= 0.8;
        else if (g.clubId === side.clubId && g.scorerId === x.p.id) r += 0.95;
        if (g.clubId === side.clubId && g.assistId === x.p.id) r += 0.5;
      }
      if (ga === 0 && (x.pos === 'GK' || x.pos === 'CB' || ROLE_OF[x.pos] === 'FB')) r += 0.5;
      if (x.pos === 'GK') r -= ga * 0.2;
      for (const c of cards) if (c.playerId === x.p.id) r -= c.red ? 1.5 : 0.25;
      ratings[x.p.id] = Math.round(clamp(r, 3, 10) * 10) / 10;
    }
  }
  let motm: number | undefined;
  let best = -1;
  for (const [id, r] of Object.entries(ratings)) if (r > best) { best = r; motm = Number(id); }

  const xgH = Math.round(lh * 100) / 100;
  const xgA = Math.round(la * 100) / 100;
  const possession = Math.round(clamp(50 + (h.mid - a.mid) * 1.2 + rng.normal(0, 4), 25, 75));
  const result: MatchResult = {
    hg, ag, goals, cards, injuries, et: et || undefined, pens, motm, ratings,
    xg: { h: xgH, a: xgA },
    shots: { h: Math.max(hg, Math.round(lh * 8 + rng.normal(2, 2))), a: Math.max(ag, Math.round(la * 8 + rng.normal(2, 2))) },
    possession,
    lineups: { home: H.players.map((x) => x.p.id), away: A.players.map((x) => x.p.id) },
  };
  return { result, participants };
}
