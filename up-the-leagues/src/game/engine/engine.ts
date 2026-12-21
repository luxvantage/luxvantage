// Event-by-event match engine for the matches the user watches.
//
// The match is simulated one possession ("chain") at a time. Each chain is a list
// of ball actions (passes, carries, dribbles, crosses, shots...) with positions and
// durations, plus the events and commentary they produce. The viewer plays a chain
// back, then asks for the next one, so substitutions and tactical changes made
// while paused take effect from the next possession.

import { FORMATIONS, type FormationSlot } from '../formations';
import type { Participant, SimOutput } from '../quicksim';
import { familiarity, ratingAt } from '../ratings';
import { Rng, clamp } from '../rng';
import type { Lineup } from '../squad';
import { MAX_SUBS, fitToFormation, instructionLevels } from '../tactics';
import { ROLE_OF, type RoleGroup } from '../types';
import type {
  AttrKey, CardEvent, FormationId, GameState, GoalEvent, MatchResult, Player, PlayerMatchStats, Position, SetPieces,
  TeamInstructions, TeamMatchStats,
} from '../types';
import { line } from './commentary';
import { PITCH_L, PITCH_W, dist, goalOf, progress, slotTarget, type Vec } from './shape';

export interface TeamSetup {
  clubId: number;
  name: string;
  lineup: Lineup;
  instructions: TeamInstructions;
  setPieces: SetPieces;
  /** controlled by the human (no automatic subs unless autoUser) */
  user?: boolean;
}

export interface OnPitch {
  pid: number;
  p: Player;
  slot: FormationSlot;
  slotIndex: number;
  /** in-match condition 0-100 */
  cond: number;
  yellow: boolean;
  /** minute he came on (0 = started) */
  on: number;
  /** minute he went off (null = still on / finished) */
  off: number | null;
  mult: number;
  st: PlayerMatchStats;
  rt: number;
  injured: boolean;
  sentOff: boolean;
}

export interface EngineTeam {
  idx: 0 | 1;
  setup: TeamSetup;
  formation: FormationId;
  instr: TeamInstructions;
  lv: ReturnType<typeof instructionLevels>;
  onPitch: OnPitch[];
  all: OnPitch[];
  bench: number[];
  subsUsed: number;
  stats: TeamMatchStats;
  goals: number;
  possSec: number;
  lastSubMinute: number;
}

export type ActionKind = 'pass' | 'long' | 'carry' | 'dribble' | 'shot' | 'cross' | 'clear' | 'stop' | 'tackle';

export interface Action {
  t: number;
  dur: number;
  kind: ActionKind;
  team: 0 | 1;
  from: Vec;
  to: Vec;
  actor?: number;
  target?: number;
  /** 0 = along the ground, 1 = high ball */
  lift?: number;
  /** the ball ends in the net */
  goal?: boolean;
}

export type EventKind =
  | 'kickoff' | 'goal' | 'save' | 'miss' | 'blocked' | 'corner' | 'foul' | 'yellow' | 'red' | 'injury' | 'sub' | 'offside'
  | 'half' | 'full' | 'penalty' | 'freekick' | 'chance' | 'info' | 'shootout';

export interface MatchEvent {
  t: number;
  /** display clock, e.g. "45+2" */
  clock: string;
  minute: number;
  kind: EventKind;
  team?: 0 | 1;
  pid?: number;
  pid2?: number;
  text: string;
  score: [number, number];
}

export interface Chain {
  actions: Action[];
  events: MatchEvent[];
  highlight: boolean;
  start: number;
  end: number;
}

type Restart =
  | { kind: 'open' }
  | { kind: 'kickoff'; team: 0 | 1; announce?: string }
  | { kind: 'throw'; team: 0 | 1; at: Vec }
  | { kind: 'goalkick'; team: 0 | 1 }
  | { kind: 'corner'; team: 0 | 1; top: boolean }
  | { kind: 'freekick'; team: 0 | 1; at: Vec }
  | { kind: 'penalty'; team: 0 | 1 };

const PHYS = new Set<AttrKey>(['pace', 'acceleration', 'stamina', 'strength', 'agility']);
const sig = (x: number) => 1 / (1 + Math.exp(-x));
const logit = (p: number) => Math.log(p / (1 - p));
const emptyPStats = (): PlayerMatchStats => ({ passes: 0, passesCompleted: 0, shots: 0, onTarget: 0, tackles: 0, interceptions: 0, dribbles: 0, keyPasses: 0, saves: 0, fouls: 0 });
const emptyTStats = (): TeamMatchStats => ({ possession: 50, shots: 0, onTarget: 0, xg: 0, passes: 0, passesCompleted: 0, tackles: 0, fouls: 0, corners: 0, offsides: 0, saves: 0 });

const FAMILIARITY = { natural: 1, comfortable: 0.96, unfamiliar: 0.86 } as const;
const SHOOT_POS: Record<RoleGroup, number> = { GK: 0, CB: 0.25, FB: 0.35, DM: 0.5, CM: 0.8, AM: 1.1, W: 1.0, ST: 1.35 };
const DRIBBLE_POS: Record<RoleGroup, number> = { GK: 0, CB: 0.25, FB: 0.7, DM: 0.5, CM: 0.75, AM: 1.2, W: 1.45, ST: 1.1 };

export interface EngineOptions {
  home: TeamSetup;
  away: TeamSetup;
  knockout: boolean;
  neutral?: boolean;
  seed: number;
}

export class MatchEngine {
  readonly teams: [EngineTeam, EngineTeam];
  readonly rng: Rng;
  readonly knockout: boolean;
  readonly neutral: boolean;
  t = 0;
  period = 1;
  periodEnd: number;
  /** simulated seconds minus match-clock seconds (the clock restarts at 45:00 after half-time; the timeline doesn't) */
  offset = 0;
  get clockSec() { return this.t - this.offset; }
  finished = false;
  ball: Vec = { x: PITCH_L / 2, y: PITCH_W / 2 };
  poss: 0 | 1 = 0;
  carrier: OnPitch | null = null;
  readonly events: MatchEvent[] = [];
  readonly goals: GoalEvent[] = [];
  readonly cards: CardEvent[] = [];
  readonly injuries: { minute: number; clubId: number; playerId: number }[] = [];
  readonly subs: { minute: number; clubId: number; offId: number; onId: number }[] = [];
  pens?: { h: number; a: number };
  /** set when one of the user's players is injured: the viewer asks for a change */
  pendingUserInjury: OnPitch | null = null;
  /** the assistant makes the user's changes (skip to end / quick result) */
  autoUser = false;
  private restart: Restart = { kind: 'kickoff', team: 0, announce: 'kickoff' };
  private chain!: Chain;
  private broken = false;
  private lastPass: { from: OnPitch; to: OnPitch } | null = null;
  /** actions left in a counter-attack / break in behind (defence out of shape) */
  private counterLeft = 0;
  private pendingCounter: 0 | 1 | null = null;
  private stoppage = [0, 0, 0, 0, 0];
  /** average outfield attribute of the 22 starters: skill checks are relative to the level of the match */
  private base = 55;
  private positionsCache: { key: string; pos: [Map<number, Vec>, Map<number, Vec>] } | null = null;

  constructor(state: GameState, o: EngineOptions) {
    this.rng = Rng.fromSeed(o.seed);
    this.knockout = o.knockout;
    this.neutral = !!o.neutral;
    this.teams = [this.makeTeam(state, o.home, 0), this.makeTeam(state, o.away, 1)];
    const vals: number[] = [];
    for (const t of this.teams) for (const op of t.onPitch) if (op.p.position !== 'GK') for (const k of ['passing', 'dribbling', 'finishing', 'crossing', 'longShots', 'tackling'] as AttrKey[]) vals.push(op.p.attrs[k]);
    if (vals.length) this.base = vals.reduce((a, b) => a + b, 0) / vals.length;
    this.periodEnd = 45 * 60 + this.rng.int(20, 80);
  }

  private makeTeam(state: GameState, setup: TeamSetup, idx: 0 | 1): EngineTeam {
    const slots = FORMATIONS[setup.lineup.formation];
    const team: EngineTeam = {
      idx, setup, formation: setup.lineup.formation, instr: { ...setup.instructions }, lv: instructionLevels(setup.instructions),
      onPitch: [], all: [], bench: [...setup.lineup.bench].filter((id) => state.players[id]), subsUsed: 0, stats: emptyTStats(),
      goals: 0, possSec: 0, lastSubMinute: 0,
    };
    setup.lineup.starters.forEach((id, i) => {
      const p = state.players[id];
      if (!p) return;
      const op = this.makeOnPitch(p, slots[i], i, idx, 0);
      team.onPitch.push(op);
      team.all.push(op);
    });
    (this as unknown as { _players: Record<number, Player> })._players = state.players;
    return team;
  }

  private makeOnPitch(p: Player, slot: FormationSlot, slotIndex: number, team: 0 | 1, minute: number): OnPitch {
    const op: OnPitch = {
      pid: p.id, p, slot, slotIndex, cond: p.fitness, yellow: false, on: minute, off: null, mult: 1, st: emptyPStats(), rt: 0,
      injured: false, sentOff: false,
    };
    this.refreshMult(op, team);
    return op;
  }

  private refreshMult(op: OnPitch, team: 0 | 1) {
    const p = op.p;
    let fam: number = FAMILIARITY[familiarity(p, op.slot.pos)];
    if ((op.slot.pos === 'GK') !== (p.position === 'GK')) fam = 0.5;
    const morale = 0.97 + 0.06 * (p.morale / 100);
    const sharp = 0.96 + 0.04 * (p.sharpness / 100);
    const home = !this.neutral && team === 0 ? 1.035 : 1;
    op.mult = fam * morale * sharp * home * (op.injured ? 0.7 : 1);
  }

  // ---- helpers -------------------------------------------------------------

  private attr(op: OnPitch, k: AttrKey): number {
    const c = op.cond / 100;
    return op.p.attrs[k] * op.mult * (PHYS.has(k) ? 0.76 + 0.24 * c : 0.9 + 0.1 * c);
  }

  minuteNow(): number {
    const nominal = [0, 45, 90, 105, 120][this.period] ?? 120;
    return Math.min(nominal, Math.floor(this.clockSec / 60) + 1);
  }

  clock(): string {
    const nominal = [0, 45, 90, 105, 120][this.period] ?? 120;
    const m = Math.floor(this.clockSec / 60);
    if (m >= nominal) return `${nominal}+${m - nominal + 1}`;
    return `${m + 1}'`;
  }

  get score(): [number, number] { return [this.teams[0].goals, this.teams[1].goals]; }

  private name(op: OnPitch) { return op.p.last; }

  private event(kind: EventKind, text: string, extra: Partial<MatchEvent> = {}) {
    const e: MatchEvent = { t: this.t, clock: this.clock(), minute: this.minuteNow(), kind, text, score: this.score, ...extra };
    this.chain.events.push(e);
    this.events.push(e);
    return e;
  }

  private push(a: Omit<Action, 't'>) {
    const act: Action = { t: this.t, ...a };
    this.chain.actions.push(act);
    // the clock, possession and tiredness move on
    if (a.kind !== 'stop') {
      this.teams[a.team].possSec += a.dur;
      this.tire(a.dur);
    }
    this.t += a.dur;
    return act;
  }

  private tire(sec: number) {
    for (const team of this.teams) {
      const k = 1 + 0.22 * team.lv.press + 0.12 * team.lv.tempo + 0.05 * team.lv.m;
      for (const op of team.onPitch) {
        const rate = (0.0068 + (100 - op.p.attrs.stamina) * 0.00007) * k * (op.slot.pos === 'GK' ? 0.35 : 1);
        op.cond = Math.max(8, op.cond - rate * sec);
      }
    }
  }

  /** shape positions of both teams for the current ball/possession */
  positions(): [Map<number, Vec>, Map<number, Vec>] {
    const key = `${this.ball.x.toFixed(1)},${this.ball.y.toFixed(1)},${this.poss},${this.teams[0].onPitch.length},${this.teams[1].onPitch.length},${this.teams[0].lv.m},${this.teams[1].lv.m}`;
    if (this.positionsCache?.key === key) return this.positionsCache.pos;
    const pos = this.teams.map((team) => {
      const m = new Map<number, Vec>();
      for (const op of team.onPitch) m.set(op.pid, slotTarget(op.slot, team.idx, this.ball, { inPossession: team.idx === this.poss, mentality: team.lv.m, line: team.lv.line }));
      return m;
    }) as [Map<number, Vec>, Map<number, Vec>];
    this.positionsCache = { key, pos };
    return pos;
  }

  private nearest(team: EngineTeam, at: Vec, pos: Map<number, Vec>, exclude?: OnPitch): { op: OnPitch; d: number } | null {
    let best: OnPitch | null = null;
    let bd = Infinity;
    for (const op of team.onPitch) {
      if (op === exclude) continue;
      const v = pos.get(op.pid);
      if (!v) continue;
      const d = dist(v, at);
      if (d < bd) { bd = d; best = op; }
    }
    return best ? { op: best, d: bd } : null;
  }

  private gk(team: EngineTeam): OnPitch | undefined {
    return team.onPitch.find((o) => o.slot.pos === 'GK') ?? team.onPitch[0];
  }

  // ---- public control --------------------------------------------------------

  /** Simulate the next possession. Returns null once the match is over. */
  step(): Chain | null {
    if (this.finished) return null;
    this.chain = { actions: [], events: [], highlight: false, start: this.t, end: this.t };
    if (this.clockSec >= this.periodEnd + this.stoppage[this.period] * 22 && this.restart.kind !== 'kickoff') this.endPeriod();
    if (!this.finished) {
      this.broken = false;
      this.doRestart();
      let guard = 0;
      while (!this.broken && !this.finished && guard++ < 40) this.act();
      if (!this.broken) this.restart = { kind: 'open' };
      this.randomInjuries();
      for (const team of this.teams) if (!team.setup.user || this.autoUser) this.aiManage(team);
    }
    const c = this.chain;
    c.end = this.t;
    const HL = new Set<EventKind>(['goal', 'save', 'miss', 'blocked', 'penalty', 'red', 'yellow', 'injury', 'half', 'full', 'shootout']);
    c.highlight = c.highlight || c.events.some((e) => HL.has(e.kind));
    return c;
  }

  /** Play the rest of the match with no viewer (the assistant handles the user's team). */
  simulateToEnd(): void {
    this.autoUser = true;
    let guard = 0;
    while (!this.finished && guard++ < 5000) this.step();
  }

  canSub(team: 0 | 1) { return this.teams[team].subsUsed < MAX_SUBS && !this.finished; }

  substitute(team: 0 | 1, offPid: number, onPid: number): boolean {
    const T = this.teams[team];
    if (T.subsUsed >= MAX_SUBS) return false;
    const off = T.onPitch.find((o) => o.pid === offPid);
    const bi = T.bench.indexOf(onPid);
    const players = (this as unknown as { _players: Record<number, Player> })._players;
    const p = players[onPid];
    if (!off || bi < 0 || !p) return false;
    const minute = this.minuteNow();
    T.bench.splice(bi, 1);
    off.off = minute;
    const op = this.makeOnPitch(p, off.slot, off.slotIndex, team, minute);
    T.onPitch[T.onPitch.indexOf(off)] = op;
    T.all.push(op);
    T.subsUsed++;
    T.lastSubMinute = minute;
    this.subs.push({ minute, clubId: T.setup.clubId, offId: offPid, onId: onPid });
    if (this.pendingUserInjury === off) this.pendingUserInjury = null;
    this.positionsCache = null;
    if (this.chain) this.event('sub', line(this.rng, 'sub', { a: this.name(off), b: p.last, t: T.setup.name }), { team, pid: offPid, pid2: onPid });
    return true;
  }

  /** New formation; `assignment` = player id per slot (optional, else best fit). */
  setFormation(team: 0 | 1, formation: FormationId, assignment?: number[]) {
    const T = this.teams[team];
    const players = T.onPitch.map((o) => o.p);
    let slots = FORMATIONS[formation].map((s, i) => ({ s, i }));
    // short of players (red cards): drop attacking slots first
    const dropOrder: RoleGroup[] = ['ST', 'AM', 'W', 'CM', 'DM', 'FB', 'CB'];
    while (slots.length > players.length) {
      const k = dropOrder.find((g) => slots.some((x) => ROLE_OF[x.s.pos] === g));
      const j = slots.map((x) => ROLE_OF[x.s.pos]).lastIndexOf(k!);
      slots.splice(j, 1);
    }
    const ids = assignment && assignment.length === FORMATIONS[formation].length ? assignment : fitToFormation(players, formation);
    const placed = new Set<number>();
    for (const { s, i } of slots) {
      const op = T.onPitch.find((o) => o.pid === ids[i] && !placed.has(o.pid));
      if (op) { op.slot = s; op.slotIndex = i; placed.add(op.pid); }
    }
    // anyone not placed takes a remaining slot
    const free = slots.filter(({ i }) => !T.onPitch.some((o) => placed.has(o.pid) && o.slotIndex === i));
    for (const op of T.onPitch) {
      if (placed.has(op.pid)) continue;
      const f = free.shift();
      if (f) { op.slot = f.s; op.slotIndex = f.i; placed.add(op.pid); }
    }
    for (const op of T.onPitch) this.refreshMult(op, team);
    T.formation = formation;
    this.positionsCache = null;
    if (this.chain) this.event('info', line(this.rng, 'formation', { a: formation, t: T.setup.name }), { team });
  }

  setInstructions(team: 0 | 1, instr: TeamInstructions) {
    const T = this.teams[team];
    T.instr = { ...instr };
    T.lv = instructionLevels(instr);
    this.positionsCache = null;
  }

  setSetPieces(team: 0 | 1, sp: SetPieces) { this.teams[team].setup.setPieces = { ...sp }; }

  // ---- periods ---------------------------------------------------------------

  private endPeriod() {
    const [h, a] = this.score;
    if (this.period === 1) {
      this.event('half', `${line(this.rng, 'halftime')} ${this.teams[0].setup.name} ${h}-${a} ${this.teams[1].setup.name}.`);
      this.push({ kind: 'stop', team: this.poss, dur: 0, from: this.ball, to: { x: PITCH_L / 2, y: PITCH_W / 2 } });
      this.period = 2;
      this.offset = this.t - 45 * 60;
      this.periodEnd = 90 * 60 + this.rng.int(40, 120);
      this.restart = { kind: 'kickoff', team: 1, announce: 'secondHalf' };
      // half-time rest
      for (const team of this.teams) for (const op of team.onPitch) op.cond = Math.min(100, op.cond + 6);
      this.chain.highlight = true;
      return;
    }
    if (this.period === 2 && this.knockout && h === a) {
      this.event('info', line(this.rng, 'extraTime'));
      this.period = 3;
      this.offset = this.t - 90 * 60;
      this.periodEnd = 105 * 60 + this.rng.int(20, 60);
      this.restart = { kind: 'kickoff', team: 0, announce: 'secondHalf' };
      for (const team of this.teams) for (const op of team.onPitch) op.cond = Math.min(100, op.cond + 3);
      return;
    }
    if (this.period === 3) {
      this.period = 4;
      this.offset = this.t - 105 * 60;
      this.periodEnd = 120 * 60 + this.rng.int(20, 60);
      this.restart = { kind: 'kickoff', team: 1, announce: 'secondHalf' };
      return;
    }
    if (this.period === 4 && h === a) this.shootout();
    this.event('full', `${line(this.rng, 'fulltime')} ${this.teams[0].setup.name} ${h}-${a} ${this.teams[1].setup.name}${this.pens ? ` (${this.pens.h}-${this.pens.a} on penalties)` : ''}.`);
    this.chain.highlight = true;
    this.finished = true;
    const end = this.period >= 3 ? 120 : 90;
    for (const team of this.teams) for (const op of team.onPitch) if (op.off === null) op.off = end;
  }

  private shootout() {
    this.event('shootout', line(this.rng, 'shootout'));
    const order = (team: EngineTeam) => {
      const ps = [...team.onPitch].filter((o) => !o.sentOff);
      const first = team.setup.setPieces.penalties;
      ps.sort((a, b) => (b.pid === first ? 1e6 : 0) - (a.pid === first ? 1e6 : 0) + (this.attr(b, 'finishing') + this.attr(b, 'composure')) - (this.attr(a, 'finishing') + this.attr(a, 'composure')));
      return ps;
    };
    const takers = [order(this.teams[0]), order(this.teams[1])];
    const score = [0, 0];
    const kick = (ti: 0 | 1, n: number) => {
      const op = takers[ti][n % takers[ti].length];
      const keeper = this.gk(this.teams[1 - ti])!;
      const p = this.penaltyChance(op, keeper) - 0.02;
      const scored = this.rng.chance(p);
      if (scored) score[ti]++;
      this.event('shootout', line(this.rng, scored ? 'shootoutGoal' : 'shootoutMiss', { a: this.name(op), b: this.name(keeper) }) + ` (${score[0]}-${score[1]})`, { team: ti, pid: op.pid });
    };
    for (let n = 0; n < 5; n++) {
      kick(0, n);
      if (score[0] > score[1] + (5 - n)) break;
      kick(1, n);
      if (Math.abs(score[0] - score[1]) > 5 - n - 1) break;
    }
    let n = 5;
    while (score[0] === score[1] && n < 40) { kick(0, n); kick(1, n); n++; }
    this.pens = { h: score[0], a: score[1] };
  }

  // ---- restarts ----------------------------------------------------------------

  private setCarrier(team: 0 | 1, op: OnPitch | null | undefined) {
    this.poss = team;
    this.carrier = op ?? this.teams[team].onPitch[0];
    this.positionsCache = null;
  }

  private doRestart() {
    const r = this.restart;
    this.restart = { kind: 'open' };
    if (r.kind === 'open') {
      if (!this.carrier) this.setCarrier(this.poss, this.teams[this.poss].onPitch[0]);
      if (this.pendingCounter === this.poss) {
        this.counterLeft = 4;
        this.event('info', line(this.rng, 'counter', { t: this.teams[this.poss].setup.name }), { team: this.poss });
        this.chain.highlight = true;
      }
      this.pendingCounter = null;
      return;
    }
    if (r.kind === 'kickoff') {
      this.ball = { x: PITCH_L / 2, y: PITCH_W / 2 };
      this.poss = r.team;
      const T = this.teams[r.team];
      const taker = T.onPitch.find((o) => ROLE_OF[o.slot.pos] === 'ST') ?? T.onPitch.find((o) => o.slot.pos === 'CAM' || o.slot.pos === 'CM') ?? T.onPitch[0];
      this.setCarrier(r.team, taker);
      if (r.announce) { this.event('kickoff', line(this.rng, r.announce)); this.chain.highlight = true; }
      this.push({ kind: 'stop', team: r.team, dur: 2, from: this.ball, to: this.ball });
      return;
    }
    if (r.kind === 'throw') {
      this.ball = { x: clamp(r.at.x, 2, PITCH_L - 2), y: r.at.y < PITCH_W / 2 ? 0.5 : PITCH_W - 0.5 };
      this.poss = r.team;
      const [pa] = this.positionsFor(r.team);
      this.setCarrier(r.team, this.nearest(this.teams[r.team], this.ball, pa)?.op);
      this.push({ kind: 'stop', team: r.team, dur: 9, from: this.ball, to: this.ball });
      return;
    }
    if (r.kind === 'goalkick') {
      const x = r.team === 0 ? 5.5 : PITCH_L - 5.5;
      this.ball = { x, y: PITCH_W / 2 + (this.rng.chance(0.5) ? -8 : 8) };
      this.setCarrier(r.team, this.gk(this.teams[r.team]));
      this.push({ kind: 'stop', team: r.team, dur: 15, from: this.ball, to: this.ball });
      return;
    }
    if (r.kind === 'corner') {
      const x = r.team === 0 ? PITCH_L - 0.5 : 0.5;
      this.ball = { x, y: r.top ? 0.5 : PITCH_W - 0.5 };
      this.poss = r.team;
      const T = this.teams[r.team];
      const takerId = T.setup.setPieces.corners;
      const taker = T.onPitch.find((o) => o.pid === takerId) ?? [...T.onPitch].sort((a, b) => this.attr(b, 'crossing') - this.attr(a, 'crossing'))[0];
      this.setCarrier(r.team, taker);
      T.stats.corners++;
      this.chain.highlight = true;
      this.push({ kind: 'stop', team: r.team, dur: 20, from: this.ball, to: this.ball });
      this.cross(true);
      return;
    }
    if (r.kind === 'freekick') {
      this.ball = { ...r.at };
      this.poss = r.team;
      const T = this.teams[r.team];
      this.push({ kind: 'stop', team: r.team, dur: 18, from: this.ball, to: this.ball });
      const g = goalOf(r.team);
      const d = dist(this.ball, g);
      const prog = progress(r.team, this.ball.x);
      if (d < 31 && prog > 75 && Math.abs(this.ball.y - PITCH_W / 2) < 20) {
        const takerId = T.setup.setPieces.freeKicks;
        const taker = T.onPitch.find((o) => o.pid === takerId) ?? [...T.onPitch].sort((a, b) => this.fkSkill(b) - this.fkSkill(a))[0];
        this.setCarrier(r.team, taker);
        this.event('freekick', line(this.rng, 'freeKick', { t: T.setup.name }), { team: r.team });
        this.chain.highlight = true;
        this.shoot({ freeKick: true });
        return;
      }
      const [pa] = this.positionsFor(r.team);
      this.setCarrier(r.team, this.nearest(T, this.ball, pa)?.op);
      return;
    }
    if (r.kind === 'penalty') {
      const T = this.teams[r.team];
      this.ball = { x: r.team === 0 ? PITCH_L - 11 : 11, y: PITCH_W / 2 };
      this.poss = r.team;
      const takerId = T.setup.setPieces.penalties;
      const taker = T.onPitch.find((o) => o.pid === takerId) ?? [...T.onPitch].sort((a, b) => (this.attr(b, 'finishing') + this.attr(b, 'composure')) - (this.attr(a, 'finishing') + this.attr(a, 'composure')))[0];
      this.setCarrier(r.team, taker);
      this.push({ kind: 'stop', team: r.team, dur: 45, from: this.ball, to: this.ball });
      this.shoot({ penalty: true });
    }
  }

  private positionsFor(team: 0 | 1): [Map<number, Vec>, Map<number, Vec>] {
    const prev = this.poss;
    this.poss = team;
    this.positionsCache = null;
    const pos = this.positions();
    const out: [Map<number, Vec>, Map<number, Vec>] = [pos[team], pos[1 - team]];
    this.poss = prev;
    this.positionsCache = null;
    return out;
  }

  private fkSkill(op: OnPitch) { return this.attr(op, 'longShots') * 0.45 + this.attr(op, 'passing') * 0.2 + this.attr(op, 'composure') * 0.2 + this.attr(op, 'vision') * 0.15; }

  // ---- open play -----------------------------------------------------------------

  private act() {
    const A = this.teams[this.poss];
    const D = this.teams[1 - this.poss];
    const car = this.carrier!;
    const [pos, opp] = (() => { const p = this.positions(); return [p[this.poss], p[1 - this.poss]] as const; })();
    const prog = progress(this.poss, this.ball.x);
    const g = goalOf(this.poss);
    const dG = dist(this.ball, g);
    const nd = this.nearest(D, this.ball, opp);
    const dn = nd?.d ?? 20;
    const compact = prog > 60 ? -0.09 * D.lv.m : 0.07 * D.lv.m;
    const pressure = clamp((8.5 - dn) / 8.5 + D.lv.press * 0.1 + compact, 0, 1) * (this.counterLeft > 0 ? 0.35 : 1);
    if (this.counterLeft > 0) this.counterLeft--;
    const pos0 = car.slot.pos;
    const m = A.lv.m;

    if (pos0 === 'GK') { this.pass(pos, opp, pressure, true); return; }

    // the attacker arrives in the box: commentary for the viewer
    if (prog > 88 && Math.abs(this.ball.y - PITCH_W / 2) < 20 && !this.chain.events.some((e) => e.kind === 'chance')) {
      this.event('chance', line(this.rng, 'chance', { a: this.name(car) }), { team: this.poss, pid: car.pid });
    }

    const central = Math.abs(this.ball.y - PITCH_W / 2);
    const angleOk = central < 22;
    let shootW = 0;
    if (dG < 33 && angleOk) {
      const near = dG < 12 ? 4.2 : dG < 18 ? 1.5 : dG < 25 ? 0.38 : 0.12;
      const longSkill = dG > 18 ? (this.attr(car, 'longShots') / this.base) ** 2 : 1;
      shootW = 1.3 * near * SHOOT_POS[ROLE_OF[pos0]] * longSkill * (1 + 0.1 * m + 0.16 * D.lv.m) * (dG > 18 ? 1 - D.lv.line * 0.25 : 1);
    }
    const crossW = prog > 70 && (this.ball.y < 15 || this.ball.y > PITCH_W - 15) ? 1.6 * (this.attr(car, 'crossing') / this.base) * (1 + 0.1 * m) : 0;
    const dribbleW = (pressure > 0.25 ? 0.5 : 0.25) * DRIBBLE_POS[ROLE_OF[pos0]] * (this.attr(car, 'dribbling') / this.base) ** 2 * (prog > 55 ? 1.25 : 0.7);
    const carryW = pressure < 0.3 ? 1.1 + (prog < 80 ? 0.4 : 0) : 0.15;
    const passW = 2.4 + (pos0 === 'CB' || pos0 === 'CDM' || pos0 === 'CM' ? 0.9 : 0) + A.lv.pass * -0.3;
    const clearW = (prog < 24 && pressure > 0.55 && (pos0 === 'CB' || ROLE_OF[pos0] === 'FB' || pos0 === 'CDM') ? 1.4 + A.lv.pass * 0.6 : 0) + (m < 0 && prog < 36 && pos0 !== 'ST' ? -m * 0.9 : 0);

    const central0 = Math.abs(this.ball.y - PITCH_W / 2);
    // a challenge that goes wrong: pressing teams give away more fouls
    if (nd && pressure > 0.15 && !(nd.op.yellow && this.rng.chance(0.75)) && this.rng.chance((0.024 + 0.009 * D.lv.press) * (prog > 88 && central0 < 20 ? 0.25 : 1))) { this.foul(nd.op, car); return; }

    const opts: [string, number][] = [['shoot', shootW], ['cross', crossW], ['dribble', dribbleW], ['carry', carryW], ['pass', passW], ['clear', clearW]];
    const choice = this.rng.weighted(opts, opts.map((o) => Math.max(0, o[1])))[0];
    if (choice === 'shoot' && this.counterLeft === 0 && D.lv.m < 0 && this.rng.chance(-0.24 * D.lv.m)) {
      // a packed defence closes the space before the shot
      const def = nd?.op;
      this.push({ kind: 'tackle', team: this.poss, dur: 1.6, from: this.ball, to: this.ball, actor: car.pid, target: def?.pid });
      if (def) { def.st.tackles++; D.stats.tackles++; def.rt += 0.05; }
      this.turnover({ kind: 'open' }, def);
    } else if (choice === 'shoot') this.shoot({});
    else if (choice === 'cross') this.cross(false);
    else if (choice === 'dribble') this.dribble(nd?.op, pressure);
    else if (choice === 'carry') this.carry();
    else if (choice === 'clear') this.clear();
    else this.pass(pos, opp, pressure, false);
  }

  private tempoPause() { return [2.3, 1.6, 1.1][this.teams[this.poss].lv.tempo + 1]; }

  private pass(pos: Map<number, Vec>, opp: Map<number, Vec>, pressure: number, fromGk: boolean) {
    const A = this.teams[this.poss];
    const D = this.teams[1 - this.poss];
    const car = this.carrier!;
    const lv = A.lv;
    const pref = (fromGk ? [16, 28, 42] : [12, 18, 27])[lv.pass + 1] + Math.max(0, -lv.m) * 3;
    const myProg = progress(this.poss, this.ball.x);
    const cands: { op: OnPitch; v: Vec; d: number; fwd: number; open: number }[] = [];
    for (const op of A.onPitch) {
      if (op === car) continue;
      const v = pos.get(op.pid)!;
      const d = dist(v, this.ball);
      if (d < 4) continue;
      const fwd = progress(this.poss, v.x) - myProg;
      const near = this.nearest(D, v, opp);
      cands.push({ op, v, d, fwd, open: near?.d ?? 15 });
    }
    if (!cands.length) { this.carry(); return; }
    const weights = cands.map((c) => {
      let w = Math.exp(-(((c.d - pref) / (pref * 0.75)) ** 2));
      w *= 1 + Math.max(0, c.fwd) / 18 * (1 + 0.3 * lv.tempo + 0.22 * lv.m) * (lv.pass < 0 ? 0.6 : 1);
      if (c.fwd < -8) w *= 0.55 + 0.05 * lv.m;
      w *= clamp(c.open / 6, 0.2, 1.7);
      if (c.op.slot.pos === 'GK') w *= pressure > 0.6 ? 0.5 : 0.08;
      return Math.max(0.0001, w);
    });
    const c = this.rng.weighted(cands, weights);
    const receiverDef = this.nearest(D, c.v, opp);
    const passer = this.attr(car, 'passing') * 0.5 + this.attr(car, 'vision') * 0.25 + this.attr(car, 'decisions') * 0.25;
    const defSkill = receiverDef ? this.attr(receiverDef.op, 'positioning') * 0.45 + this.attr(receiverDef.op, 'marking') * 0.35 + this.attr(receiverDef.op, 'decisions') * 0.2 : 40;
    const base = clamp(0.93 - c.d * 0.0095, 0.35, 0.93);
    let lg = logit(base) + (passer - defSkill) * 0.042 - pressure * 0.55 - D.lv.press * 0.12 - lv.pass * 0.2 - lv.tempo * 0.1 - (c.open < 2.5 ? 0.45 : 0) - (c.fwd > 18 ? 0.35 : 0) + 0.25;
    if (fromGk) lg += 0.3;
    // short passing is risky against a press and needs good passers
    if (lv.pass < 0) lg -= 0.35 * pressure + 0.18 * Math.max(0, D.lv.press) + (this.base - passer) * 0.012;
    if (myProg > 55) lg += 0.06 * D.lv.m - 0.1 * lv.m;
    else lg -= 0.12 * D.lv.m;
    const p = clamp(sig(lg), 0.2, 0.975);
    const isLong = c.d > 28;
    const dur = this.tempoPause() + (lv.pass < 0 ? 0.4 : 0) + c.d / (isLong ? 13 : 9);
    car.st.passes++;
    A.stats.passes++;
    // offside: long balls in behind a high line
    if (c.fwd > 9 && progress(this.poss, c.v.x) > 64 && this.rng.chance([0.06, 0.15, 0.3][D.lv.line + 1])) {
      this.push({ kind: isLong ? 'long' : 'pass', team: this.poss, dur, from: this.ball, to: c.v, actor: car.pid, target: c.op.pid, lift: isLong ? 1 : 0 });
      A.stats.offsides++;
      car.rt -= 0.02;
      this.event('offside', line(this.rng, 'offside', { a: this.name(c.op) }), { team: this.poss, pid: c.op.pid });
      this.turnover({ kind: 'freekick', team: D.idx, at: { ...c.v } });
      return;
    }
    if (this.rng.chance(p)) {
      const to = { x: clamp(c.v.x + this.rng.normal(0, 1.2), 1, PITCH_L - 1), y: clamp(c.v.y + this.rng.normal(0, 1.2), 1, PITCH_W - 1) };
      this.push({ kind: isLong ? 'long' : 'pass', team: this.poss, dur, from: this.ball, to, actor: car.pid, target: c.op.pid, lift: isLong ? 1 : 0 });
      car.st.passesCompleted++;
      A.stats.passesCompleted++;
      car.rt += 0.012 + (c.fwd > 10 ? 0.01 : 0);
      // a ball in behind a high line
      if (c.fwd > 12 && progress(this.poss, c.v.x) > 62 && D.lv.line > -1 && this.rng.chance(0.18 + 0.2 * D.lv.line)) {
        this.counterLeft = 2;
        car.st.keyPasses += 0;
        this.event('info', line(this.rng, 'through', { a: this.name(car), b: this.name(c.op) }), { team: this.poss, pid: c.op.pid });
      }
      this.lastPass = { from: car, to: c.op };
      this.ball = to;
      this.carrier = c.op;
      this.positionsCache = null;
      return;
    }
    // failed pass
    car.rt -= 0.035;
    if (this.rng.chance(0.74) && receiverDef) {
      const t = 0.55 + this.rng.next() * 0.35;
      const at = { x: this.ball.x + (c.v.x - this.ball.x) * t, y: this.ball.y + (c.v.y - this.ball.y) * t };
      this.push({ kind: isLong ? 'long' : 'pass', team: this.poss, dur: dur * t, from: this.ball, to: at, actor: car.pid, target: receiverDef.op.pid, lift: isLong ? 1 : 0 });
      receiverDef.op.st.interceptions++;
      receiverDef.op.rt += 0.06;
      this.ball = at;
      this.turnover({ kind: 'open' }, receiverDef.op);
      return;
    }
    // out of play
    const over = { x: clamp(c.v.x + this.rng.normal(0, 6), 0, PITCH_L), y: this.rng.chance(0.5) ? -1 : PITCH_W + 1 };
    if (progress(this.poss, c.v.x) > 96) {
      this.push({ kind: 'long', team: this.poss, dur, from: this.ball, to: { x: goalOf(this.poss).x, y: c.v.y }, actor: car.pid, lift: 1 });
      this.turnover({ kind: 'goalkick', team: D.idx });
    } else {
      this.push({ kind: isLong ? 'long' : 'pass', team: this.poss, dur, from: this.ball, to: { x: over.x, y: clamp(over.y, -1, PITCH_W + 1) }, actor: car.pid, lift: isLong ? 1 : 0 });
      this.turnover({ kind: 'throw', team: D.idx, at: { x: over.x, y: over.y } });
    }
  }

  private carry() {
    const car = this.carrier!;
    const g = goalOf(this.poss);
    const prog = progress(this.poss, this.ball.x);
    const len = this.rng.range(5, 12) * (0.7 + this.attr(car, 'pace') / 160) * (this.counterLeft > 0 ? 1.8 : 1);
    const dirX = this.poss === 0 ? 1 : -1;
    const toCentre = prog > 70 ? (PITCH_W / 2 - this.ball.y) * 0.25 : this.rng.normal(0, 2);
    const to = { x: clamp(this.ball.x + dirX * len, 1, PITCH_L - 1), y: clamp(this.ball.y + toCentre, 1, PITCH_W - 1) };
    if (dist(to, g) < 6) to.x = g.x - dirX * 8;
    this.push({ kind: 'carry', team: this.poss, dur: len / 5.2 + 0.4, from: this.ball, to, actor: car.pid });
    this.ball = to;
    this.positionsCache = null;
  }

  private dribble(def: OnPitch | undefined, pressure: number) {
    const A = this.teams[this.poss];
    const D = this.teams[1 - this.poss];
    const car = this.carrier!;
    if (!def) { this.carry(); return; }
    const att = (this.attr(car, 'dribbling') * 0.45 + this.attr(car, 'agility') * 0.2 + this.attr(car, 'pace') * 0.2 + this.attr(car, 'acceleration') * 0.15) * (1 + 0.025 * A.lv.m);
    const dfn = (this.attr(def, 'tackling') * 0.5 + this.attr(def, 'positioning') * 0.25 + this.attr(def, 'pace') * 0.15 + this.attr(def, 'strength') * 0.1) * (1 - 0.025 * D.lv.m);
    const p = sig(0.05 + (att - dfn) * 0.045 - D.lv.press * 0.1 - pressure * 0.2);
    const dirX = this.poss === 0 ? 1 : -1;
    if (this.rng.chance(p)) {
      const len = this.rng.range(6, 11);
      const to = { x: clamp(this.ball.x + dirX * len, 1, PITCH_L - 1), y: clamp(this.ball.y + this.rng.normal(0, 3) + (PITCH_W / 2 - this.ball.y) * 0.15, 1, PITCH_W - 1) };
      this.push({ kind: 'dribble', team: this.poss, dur: 2.4, from: this.ball, to, actor: car.pid, target: def.pid });
      car.st.dribbles++;
      car.rt += 0.06;
      def.rt -= 0.03;
      this.ball = to;
      this.positionsCache = null;
      return;
    }
    // tackled: fair or foul
    const foulP = clamp(0.13 + (this.base - this.attr(def, 'tackling')) / 260 + D.lv.press * 0.045 + (progress(this.poss, this.ball.x) > 80 ? 0.04 : 0), 0.04, 0.4);
    if (this.rng.chance(foulP)) { this.foul(def, car); return; }
    const to = { x: this.ball.x + dirX * 1.5, y: this.ball.y };
    this.push({ kind: 'tackle', team: this.poss, dur: 1.8, from: this.ball, to, actor: car.pid, target: def.pid });
    def.st.tackles++;
    D.stats.tackles++;
    def.rt += 0.08;
    car.rt -= 0.04;
    this.ball = to;
    this.turnover({ kind: 'open' }, def);
  }

  private clear() {
    const car = this.carrier!;
    const A = this.teams[this.poss];
    const D = this.teams[1 - this.poss];
    const dirX = this.poss === 0 ? 1 : -1;
    const to = { x: clamp(this.ball.x + dirX * this.rng.range(28, 48), 2, PITCH_L - 2), y: clamp(this.ball.y + this.rng.normal(0, 12), -1, PITCH_W + 1) };
    this.push({ kind: 'clear', team: this.poss, dur: 3.2, from: this.ball, to, actor: car.pid, lift: 1 });
    this.ball = { x: to.x, y: clamp(to.y, 1, PITCH_W - 1) };
    if (to.y < 0 || to.y > PITCH_W) { this.turnover({ kind: 'throw', team: D.idx, at: to }); return; }
    const pos = this.positions();
    const mate = this.nearest(A, this.ball, pos[A.idx]);
    const foe = this.nearest(D, this.ball, pos[D.idx]);
    const win = mate && foe ? this.rng.chance(clamp(0.35 + (foe.d - mate.d) * 0.03, 0.15, 0.6)) : false;
    if (win && mate) { this.carrier = mate.op; this.positionsCache = null; this.broken = true; this.restart = { kind: 'open' }; }
    else this.turnover({ kind: 'open' }, foe?.op);
  }

  private cross(corner: boolean) {
    const A = this.teams[this.poss];
    const D = this.teams[1 - this.poss];
    const car = this.carrier!;
    const pos = this.positions();
    const g = goalOf(this.poss);
    const inBox = (v: Vec) => progress(this.poss, v.x) > 82 && Math.abs(v.y - PITCH_W / 2) < 22;
    const attackers = A.onPitch.filter((o) => o !== car && o.slot.pos !== 'GK' && (corner ? o.slot.pos === 'CB' || o.slot.pos === 'ST' || inBox(pos[A.idx].get(o.pid)!) : inBox(pos[A.idx].get(o.pid)!)));
    const defenders = D.onPitch.filter((o) => o.slot.pos !== 'GK' && inBox(pos[D.idx].get(o.pid)!));
    const target = { x: g.x - (this.poss === 0 ? 1 : -1) * this.rng.range(5, 12), y: PITCH_W / 2 + this.rng.normal(0, 5) };
    if (!corner) this.event('info', line(this.rng, 'cross', { a: this.name(car) }), { team: this.poss, pid: car.pid });
    const deliver = sig((corner ? 0.5 : 0.15) + (this.attr(car, 'crossing') - this.base) * 0.035);
    if (!attackers.length || !this.rng.chance(deliver)) {
      this.push({ kind: 'cross', team: this.poss, dur: 2.2, from: this.ball, to: target, actor: car.pid, lift: 1 });
      car.rt -= 0.02;
      this.afterClearance(D);
      return;
    }
    const header = (o: OnPitch) => this.attr(o, 'heading') * 0.55 + this.attr(o, 'strength') * 0.2 + this.attr(o, 'positioning') * 0.25;
    const att = this.rng.weighted(attackers, attackers.map((o) => header(o) ** 2));
    const def = defenders.length ? defenders.reduce((b, o) => (header(o) + this.attr(o, 'marking') * 0.3 > header(b) + this.attr(b, 'marking') * 0.3 ? o : b)) : null;
    const pWin = def ? sig((header(att) - (header(def) * 0.8 + this.attr(def, 'marking') * 0.2)) * 0.04 - (corner ? 0.55 : 0.4)) : 0.75;
    this.push({ kind: 'cross', team: this.poss, dur: 2.2, from: this.ball, to: target, actor: car.pid, target: att.pid, lift: 1 });
    this.ball = target;
    if (this.rng.chance(pWin)) {
      this.lastPass = { from: car, to: att };
      this.carrier = att;
      car.rt += 0.05;
      this.shoot({ header: true });
      return;
    }
    if (def) { def.rt += 0.05; def.st.tackles++; }
    this.afterClearance(D);
  }

  private afterClearance(D: EngineTeam) {
    this.event('info', line(this.rng, 'crossCleared'), { team: D.idx });
    if (this.rng.chance(0.18)) {
      this.turnover({ kind: 'corner', team: this.poss, top: this.ball.y < PITCH_W / 2 });
      return;
    }
    const prog = this.rng.range(15, 38);
    this.ball = { x: D.idx === 0 ? prog : PITCH_L - prog, y: clamp(PITCH_W / 2 + this.rng.normal(0, 15), 2, PITCH_W - 2) };
    const pos = this.positions();
    this.turnover({ kind: 'open' }, this.nearest(D, this.ball, pos[D.idx])?.op);
  }

  private foul(by: OnPitch, on: OnPitch) {
    const A = this.teams[this.poss];
    const D = this.teams[1 - this.poss];
    this.push({ kind: 'tackle', team: this.poss, dur: 1.5, from: this.ball, to: this.ball, actor: on.pid, target: by.pid });
    by.st.fouls++;
    D.stats.fouls++;
    by.rt -= 0.05;
    const prog = progress(this.poss, this.ball.x);
    const inBox = prog > 88.5 && Math.abs(this.ball.y - PITCH_W / 2) < 20;
    if (inBox) this.event('penalty', line(this.rng, 'penalty', { a: this.name(by), b: this.name(on) }), { team: this.poss, pid: by.pid, pid2: on.pid });
    else this.event('foul', line(this.rng, 'foul', { a: this.name(by), b: this.name(on) }), { team: D.idx, pid: by.pid, pid2: on.pid });
    // cards
    const danger = prog > 75 ? 0.12 : 0;
    const red = this.rng.chance(0.004 + (inBox ? 0.015 : 0));
    if (red) this.sendOff(by, false);
    else if (this.rng.chance((0.15 + danger + (inBox ? 0.1 : 0)) * (by.yellow ? 0.3 : 1))) {
      if (by.yellow) this.sendOff(by, true);
      else {
        by.yellow = true;
        by.rt -= 0.3;
        this.cards.push({ minute: this.minuteNow(), clubId: D.setup.clubId, playerId: by.pid, red: false });
        this.event('yellow', line(this.rng, 'yellow', { a: this.name(by) }), { team: D.idx, pid: by.pid });
        this.stoppage[this.period] += 1;
      }
    }
    if (this.rng.chance(0.02)) this.injure(on, A);
    this.stoppage[this.period] += 1;
    this.turnover(inBox ? { kind: 'penalty', team: A.idx } : { kind: 'freekick', team: A.idx, at: { ...this.ball } }, null, true);
  }

  private sendOff(op: OnPitch, second: boolean) {
    const team = this.teams.find((t) => t.onPitch.includes(op))!;
    op.rt -= 1.5;
    op.sentOff = true;
    op.off = this.minuteNow();
    this.cards.push({ minute: this.minuteNow(), clubId: team.setup.clubId, playerId: op.pid, red: true });
    this.event('red', line(this.rng, second ? 'secondYellow' : 'red', { a: this.name(op) }), { team: team.idx, pid: op.pid });
    team.onPitch = team.onPitch.filter((o) => o !== op);
    this.positionsCache = null;
    if (this.pendingUserInjury === op) this.pendingUserInjury = null;
    if (op.slot.pos === 'GK' && team.onPitch.length) {
      // an outfielder goes in goal unless a keeper comes on
      const players = (this as unknown as { _players: Record<number, Player> })._players;
      const benchGk = team.bench.find((id) => players[id]?.position === 'GK');
      const victim = [...team.onPitch].filter((o) => ['ST', 'AM', 'W'].includes(ROLE_OF[o.slot.pos])).pop();
      if (benchGk !== undefined && victim && team.subsUsed < MAX_SUBS && (!team.setup.user || this.autoUser)) {
        this.substitute(team.idx, victim.pid, benchGk);
        const gk = team.onPitch.find((o) => o.pid === benchGk);
        if (gk) { gk.slot = op.slot; this.refreshMult(gk, team.idx); }
      } else {
        const stand = team.onPitch.reduce((b, o) => (o.p.attrs.reflexes > b.p.attrs.reflexes ? o : b));
        stand.slot = op.slot;
        this.refreshMult(stand, team.idx);
      }
    }
  }

  private shotSkill(op: OnPitch, long: boolean, header: boolean) {
    if (header) return this.attr(op, 'heading') * 0.6 + this.attr(op, 'strength') * 0.15 + this.attr(op, 'composure') * 0.25;
    if (long) return this.attr(op, 'longShots') * 0.65 + this.attr(op, 'composure') * 0.2 + this.attr(op, 'firstTouch') * 0.15;
    return this.attr(op, 'finishing') * 0.6 + this.attr(op, 'composure') * 0.3 + this.attr(op, 'firstTouch') * 0.1;
  }

  private gkSkill(gk: OnPitch, close: boolean) {
    return this.attr(gk, 'reflexes') * 0.32 + this.attr(gk, 'diving') * 0.25 + this.attr(gk, 'handling') * 0.13 + this.attr(gk, 'positioning') * 0.1 + this.attr(gk, close ? 'oneOnOnes' : 'diving') * 0.2;
  }

  private penaltyChance(taker: OnPitch, gk: OnPitch) {
    const sk = this.attr(taker, 'finishing') * 0.5 + this.attr(taker, 'composure') * 0.5;
    const gs = this.attr(gk, 'diving') * 0.5 + this.attr(gk, 'reflexes') * 0.5;
    return clamp(0.77 * Math.exp((sk - gs) * 0.008), 0.55, 0.92);
  }

  private shoot(o: { header?: boolean; penalty?: boolean; freeKick?: boolean }) {
    const A = this.teams[this.poss];
    const D = this.teams[1 - this.poss];
    const car = this.carrier!;
    const g = goalOf(this.poss);
    const gk = this.gk(D);
    const d = dist(this.ball, g);
    const central = Math.abs(this.ball.y - PITCH_W / 2);
    const pos = this.positions();
    const nd = this.nearest(D, this.ball, pos[D.idx]);
    const pressure = o.penalty || o.freeKick ? 0 : clamp((7 - (nd?.d ?? 10)) / 7, 0, 1);
    let xg: number;
    if (o.penalty) xg = 0.76;
    else if (o.freeKick) xg = clamp(0.075 * Math.exp(-(d - 20) / 10), 0.02, 0.12);
    else {
      const angle = clamp(1 - Math.max(0, central - 6) / 26, 0.2, 1);
      xg = clamp(1.28 * Math.exp(-d / 7.4) * angle * (1 - 0.35 * pressure), 0.008, 0.7);
      if (o.header) xg *= 0.62;
      // attacking sides leave gaps at the back; defensive sides crowd the box
      xg *= 1 + (D.lv.m > 0 ? 0.26 : 0.09) * D.lv.m + 0.03 * A.lv.m;
      if (this.counterLeft > 0) xg *= 1.45;
    }
    A.stats.shots++;
    A.stats.xg += xg;
    car.st.shots++;
    if (this.lastPass && this.lastPass.to === car && this.lastPass.from !== car) { this.lastPass.from.st.keyPasses++; this.lastPass.from.rt += 0.12; }
    this.chain.highlight = true;
    const long = d > 19 && !o.header;
    if (long && !o.freeKick && !o.penalty) this.event('info', line(this.rng, 'longShot', { a: this.name(car) }), { team: this.poss, pid: car.pid });
    const to = { x: g.x, y: PITCH_W / 2 + this.rng.normal(0, 2.2) };
    const dur = 0.6 + d / 26;
    // blocked
    if (!o.penalty && !o.freeKick && d > 10 && this.rng.chance(0.14 + 0.2 * pressure)) {
      this.push({ kind: 'shot', team: this.poss, dur: dur * 0.4, from: this.ball, to: { x: this.ball.x + (to.x - this.ball.x) * 0.25, y: this.ball.y + (to.y - this.ball.y) * 0.25 }, actor: car.pid });
      this.event('blocked', line(this.rng, 'blocked', { a: this.name(car) }), { team: this.poss, pid: car.pid });
      if (nd) nd.op.rt += 0.06;
      if (this.rng.chance(0.25)) this.turnover({ kind: 'corner', team: this.poss, top: this.ball.y < PITCH_W / 2 });
      else this.turnover({ kind: 'open' }, nd?.op);
      return;
    }
    let pGoal: number;
    if (o.penalty) pGoal = gk ? this.penaltyChance(car, gk) : 0.95;
    else {
      const sk = this.shotSkill(car, long || !!o.freeKick, !!o.header);
      const gs = gk ? this.gkSkill(gk, d < 12) : 20;
      pGoal = clamp(xg * Math.exp((sk - gs) * 0.03), 0.003, 0.9);
    }
    if (this.rng.chance(pGoal)) {
      this.push({ kind: 'shot', team: this.poss, dur, from: this.ball, to, actor: car.pid, goal: true, lift: o.header ? 0.3 : 0 });
      A.stats.onTarget++;
      car.st.onTarget++;
      this.scoreGoal(car, o);
      return;
    }
    // saved or off target
    const onTargetShare = o.penalty ? 0.7 : clamp(0.42 + (this.shotSkill(car, long, !!o.header) - this.base) / 220, 0.28, 0.58);
    if (gk && this.rng.chance(onTargetShare)) {
      this.push({ kind: 'shot', team: this.poss, dur, from: this.ball, to: { x: g.x - (this.poss === 0 ? 1.2 : -1.2), y: to.y }, actor: car.pid, target: gk.pid });
      A.stats.onTarget++;
      D.stats.saves++;
      car.st.onTarget++;
      gk.st.saves++;
      gk.rt += 0.22;
      car.rt += 0.06;
      if (o.penalty) { this.event('save', line(this.rng, 'penaltyMiss', { a: this.name(car), b: this.name(gk) }), { team: this.poss, pid: car.pid, pid2: gk.pid }); car.rt -= 0.5; }
      if (this.rng.chance(0.22)) {
        if (!o.penalty) this.event('save', line(this.rng, 'saveCorner', { a: this.name(car), b: this.name(gk) }), { team: this.poss, pid: car.pid, pid2: gk.pid });
        this.turnover({ kind: 'corner', team: this.poss, top: this.ball.y < PITCH_W / 2 });
      } else {
        if (!o.penalty) this.event('save', line(this.rng, 'save', { a: this.name(car), b: this.name(gk) }), { team: this.poss, pid: car.pid, pid2: gk.pid });
        this.ball = { x: g.x - (this.poss === 0 ? 3 : -3), y: PITCH_W / 2 };
        this.turnover({ kind: 'open' }, gk);
      }
      return;
    }
    const wide = { x: g.x + (this.poss === 0 ? 2 : -2), y: PITCH_W / 2 + (this.rng.chance(0.5) ? 1 : -1) * this.rng.range(4.5, 9) };
    this.push({ kind: 'shot', team: this.poss, dur, from: this.ball, to: wide, actor: car.pid, lift: this.rng.chance(0.4) ? 1 : 0 });
    car.rt -= xg > 0.3 ? 0.25 : 0.04;
    this.event('miss', line(this.rng, o.penalty ? 'penaltyMiss' : xg > 0.32 ? 'bigMiss' : 'miss', { a: this.name(car), b: gk ? this.name(gk) : '' }), { team: this.poss, pid: car.pid });
    this.turnover({ kind: 'goalkick', team: D.idx });
  }

  private scoreGoal(scorer: OnPitch, o: { header?: boolean; penalty?: boolean; freeKick?: boolean }) {
    const A = this.teams[this.poss];
    const D = this.teams[1 - this.poss];
    A.goals++;
    const assist = !o.penalty && !o.freeKick && this.lastPass && this.lastPass.to === scorer && this.lastPass.from !== scorer ? this.lastPass.from : null;
    scorer.rt += 1.0;
    if (assist) assist.rt += 0.55;
    const gk = this.gk(D);
    if (gk) gk.rt -= 0.25;
    for (const op of D.onPitch) if (op.slot.pos === 'CB' || ROLE_OF[op.slot.pos] === 'FB') op.rt -= 0.08;
    this.goals.push({ minute: this.minuteNow(), clubId: A.setup.clubId, scorerId: scorer.pid, assistId: assist?.pid ?? null, penalty: o.penalty || undefined });
    const kind = o.penalty ? 'penaltyGoal' : o.freeKick ? 'freeKickGoal' : o.header ? 'header' : assist ? 'goalAssist' : 'goal';
    this.event('goal', line(this.rng, kind, { a: this.name(scorer), b: assist ? this.name(assist) : '', t: A.setup.name }), { team: A.idx, pid: scorer.pid, pid2: assist?.pid });
    this.push({ kind: 'stop', team: A.idx, dur: 55, from: goalOf(A.idx), to: goalOf(A.idx) });
    this.stoppage[this.period] += 1;
    this.turnover({ kind: 'kickoff', team: D.idx }, null, true);
  }

  /** Ends the chain: possession changes (or a stoppage for the same team). */
  private turnover(restart: Restart, newCarrier?: OnPitch | null, keepPoss = false) {
    this.broken = true;
    this.lastPass = null;
    this.restart = restart;
    this.counterLeft = 0;
    this.pendingCounter = null;
    if (restart.kind === 'open' && newCarrier) {
      const team = this.teams.find((t) => t.onPitch.includes(newCarrier))!;
      this.setCarrier(team.idx, newCarrier);
      // winning the ball against a side that has pushed men forward: counter-attack
      const loser = this.teams[1 - team.idx];
      const prog = progress(team.idx, this.ball.x);
      if (prog < 65 && this.rng.chance(clamp(0.1 + 0.15 * loser.lv.m + 0.06 * loser.lv.line + 0.03 * team.lv.tempo, 0.01, 0.4))) {
        this.pendingCounter = team.idx;
      }
    } else if (!keepPoss && 'team' in restart) {
      this.poss = restart.team;
      this.carrier = null;
    }
    this.positionsCache = null;
  }

  // ---- injuries & AI management -----------------------------------------------------

  private injure(op: OnPitch, team: EngineTeam) {
    if (op.injured) return;
    op.injured = true;
    op.rt -= 0.1;
    this.refreshMult(op, team.idx);
    this.injuries.push({ minute: this.minuteNow(), clubId: team.setup.clubId, playerId: op.pid });
    this.event('injury', line(this.rng, 'injury', { a: this.name(op) }), { team: team.idx, pid: op.pid });
    this.stoppage[this.period] += 2;
    if (team.setup.user && !this.autoUser && team.subsUsed < MAX_SUBS && team.bench.length) this.pendingUserInjury = op;
  }

  private randomInjuries() {
    const inPlay = this.chain.actions.filter((a) => a.kind !== 'stop').reduce((s, a) => s + a.dur, 0);
    for (const team of this.teams) {
      for (const op of team.onPitch) {
        const risk = 1.4e-6 * inPlay * (0.4 + op.p.injuryProneness / 60) * (op.cond < 50 ? 2 : 1);
        if (this.rng.chance(risk)) this.injure(op, team);
      }
    }
  }

  private bestFromBench(team: EngineTeam, pos: Position): Player | null {
    const players = (this as unknown as { _players: Record<number, Player> })._players;
    let best: Player | null = null;
    for (const id of team.bench) {
      const p = players[id];
      if (!p) continue;
      if ((pos === 'GK') !== (p.position === 'GK')) continue;
      if (!best || ratingAt(p, pos) > ratingAt(best, pos)) best = p;
    }
    return best;
  }

  /** The AI's (or the assistant's) substitutions and tactical tweaks. */
  private aiManage(team: EngineTeam) {
    if (this.finished) return;
    const minute = this.minuteNow();
    // injured players come off straight away
    for (const op of [...team.onPitch]) {
      if (op.injured && team.subsUsed < MAX_SUBS) {
        const sub = this.bestFromBench(team, op.slot.pos);
        if (sub) this.substitute(team.idx, op.pid, sub.id);
      }
    }
    if (this.period >= 2 && minute >= 58 && minute - team.lastSubMinute >= 6 && team.subsUsed < MAX_SUBS) {
      const tired = team.onPitch.filter((o) => o.slot.pos !== 'GK' && o.cond < 64 - (minute > 80 ? -6 : 0)).sort((a, b) => a.cond - b.cond);
      const n = Math.min(tired.length, minute < 70 ? 2 : 3, MAX_SUBS - team.subsUsed);
      for (let i = 0; i < n; i++) {
        const sub = this.bestFromBench(team, tired[i].slot.pos);
        if (sub) this.substitute(team.idx, tired[i].pid, sub.id);
      }
    }
    // chase or protect the game late on
    const [h, a] = this.score;
    const diff = team.idx === 0 ? h - a : a - h;
    const want = minute >= 70 && diff < 0 && diff >= -2 ? 'attacking' : minute >= 80 && diff > 0 && diff <= 1 ? 'cautious' : null;
    if (want && team.instr.mentality !== want && !team.setup.user) {
      this.setInstructions(team.idx, { ...team.instr, mentality: want, tempo: want === 'attacking' ? 'fast' : team.instr.tempo });
      this.event('info', line(this.rng, 'tactics', { a: want === 'attacking' ? 'all-out attack' : 'shutting up shop', t: team.setup.name }), { team: team.idx });
    }
  }

  // ---- result ------------------------------------------------------------------------

  result(): SimOutput {
    const [hg, ag] = this.score;
    const end = this.period >= 3 ? 120 : 90;
    const ratings: Record<number, number> = {};
    const participants: Participant[] = [];
    const playerStats: Record<number, PlayerMatchStats> = {};
    const total = this.teams[0].possSec + this.teams[1].possSec || 1;
    this.teams.forEach((team, i) => {
      team.stats.possession = Math.round((team.possSec / total) * 100);
      team.stats.xg = Math.round(team.stats.xg * 100) / 100;
      const gf = i === 0 ? hg : ag;
      const ga = i === 0 ? ag : hg;
      for (const op of team.all) {
        const mins = Math.max(0, (op.off ?? end) - op.on);
        participants.push({ playerId: op.pid, clubId: team.setup.clubId, pos: op.slot.pos, minutes: mins, started: op.on === 0 });
        playerStats[op.pid] = op.st;
        if (mins < 10 && op.on > 0) continue;
        let r = 6.1 + op.rt + clamp(gf - ga, -3, 3) * 0.15;
        if (ga === 0 && (op.slot.pos === 'GK' || op.slot.pos === 'CB' || ROLE_OF[op.slot.pos] === 'FB') && mins >= 60) r += 0.45;
        r += this.rng.normal(0, 0.2);
        ratings[op.pid] = Math.round(clamp(r, 3, 10) * 10) / 10;
      }
    });
    let motm: number | undefined;
    let best = -1;
    for (const [id, r] of Object.entries(ratings)) if (r > best) { best = r; motm = Number(id); }
    const result: MatchResult = {
      hg, ag,
      goals: [...this.goals],
      cards: [...this.cards],
      injuries: [...this.injuries],
      et: this.period >= 3 || undefined,
      pens: this.pens,
      motm,
      ratings,
      xg: { h: this.teams[0].stats.xg, a: this.teams[1].stats.xg },
      shots: { h: this.teams[0].stats.shots, a: this.teams[1].stats.shots },
      possession: this.teams[0].stats.possession,
      lineups: { home: this.teams[0].all.map((o) => o.pid), away: this.teams[1].all.map((o) => o.pid) },
      stats: { h: { ...this.teams[0].stats }, a: { ...this.teams[1].stats } },
      playerStats,
      subs: [...this.subs],
      engine: true,
    };
    return { result, participants };
  }
}
