// Plays the engine's possession chains back in (scaled) real time for the 2D viewer:
// works out where the ball and the 22 dots are at any moment.

import type { Action, Chain, MatchEngine, MatchEvent } from '../../game/engine/engine';
import { PITCH_L, PITCH_W, slotTarget, type Vec } from '../../game/engine/shape';

export type Speed = 1 | 2 | 4;

/** game seconds per real second, before pacing (relative feel: chances slow, quiet spells fast) */
const RATE = {
  highlight: 12,
  stopHighlight: 48,
  goalStop: 54,
  quiet: 144,
};

/** A watched 90 minutes (≈6000 game seconds with stoppage time) lasts about this many real seconds at 1x. */
export const MATCH_REAL_SECONDS = 90;
const GAME_PER_REAL = 6000 / MATCH_REAL_SECONDS;

export interface DotState { pid: number; team: 0 | 1; num: number; gk: boolean; pos: Vec; hasBall: boolean }

export class Playback {
  vt = 0;
  chain: Chain | null = null;
  feed: MatchEvent[] = [];
  score: [number, number] = [0, 0];
  clock = "0'";
  ball: Vec = { x: PITCH_L / 2, y: PITCH_W / 2 };
  ballH = 0;
  possTeam: 0 | 1 = 0;
  private holder: number | null = null;
  private disp = new Map<number, Vec>();
  private evIdx = 0;
  done = false;
  /** real seconds watched, multiplied by the speed setting */
  private watched = 0;
  private vtStart = 0;

  constructor(readonly engine: MatchEngine) {
    this.next();
    this.vtStart = this.vt;
  }

  /** Speeds play up when behind the 90-second schedule and slows it when ahead. */
  private pace() {
    const target = this.vtStart + this.watched * GAME_PER_REAL;
    return Math.min(40, Math.max(0.35, 2 ** ((target - this.vt) / 240)));
  }

  private next() {
    const c = this.engine.step();
    if (!c) { this.done = true; return; }
    this.chain = c;
    this.evIdx = 0;
    if (c.start > this.vt) this.vt = c.start;
  }

  get fullTime() { return this.done; }

  private actionAt(t: number): Action | null {
    const c = this.chain;
    if (!c || !c.actions.length) return null;
    for (let i = c.actions.length - 1; i >= 0; i--) if (c.actions[i].t <= t) return c.actions[i];
    return c.actions[0];
  }

  /** Advance by `dt` real seconds. Returns the events that happened. */
  update(dt: number, speed: Speed): MatchEvent[] {
    const out: MatchEvent[] = [];
    let budget = Math.min(dt, 0.25);
    let guard = 0;
    while (budget > 0 && !this.done && guard++ < 200) {
      const c = this.chain!;
      const a = this.actionAt(this.vt);
      const rate = this.rateFor(c, a) * speed * this.pace();
      const end = a ? Math.min(c.end, a.t + a.dur) : c.end;
      const need = (end - this.vt) / rate;
      const step = Math.min(budget, Math.max(need, 0));
      const dtSim = step * rate;
      this.vt += dtSim;
      budget -= step;
      this.watched += step * speed;
      this.moveDots(dtSim);
      // events up to now
      while (this.evIdx < c.events.length && c.events[this.evIdx].t <= this.vt + 1e-6) {
        const e = c.events[this.evIdx++];
        this.feed.push(e);
        this.score = e.score;
        this.clock = e.clock;
        out.push(e);
      }
      if (this.vt >= c.end - 1e-6) {
        while (this.evIdx < c.events.length) { const e = c.events[this.evIdx++]; this.feed.push(e); this.score = e.score; out.push(e); }
        this.next();
      }
      if (need <= 0 && step === 0) budget -= 0.001;
    }
    this.updateBall();
    this.clock = this.engine.finished && this.done ? 'FT' : this.clockAt(this.vt);
    return out;
  }

  /** Jump to the end of the match (the assistant makes the user's changes). */
  skipToEnd(): MatchEvent[] {
    const out: MatchEvent[] = [];
    const c = this.chain;
    if (c) while (this.evIdx < c.events.length) out.push(c.events[this.evIdx++]);
    const before = this.engine.events.length;
    this.engine.simulateToEnd();
    out.push(...this.engine.events.slice(before));
    this.feed.push(...out);
    this.score = this.engine.score;
    this.done = true;
    this.clock = 'FT';
    return out;
  }

  private clockAt(t: number) {
    const e = this.engine;
    const secs = t - e.offset;
    const period = e.period;
    const nominal = [0, 45, 90, 105, 120][period] ?? 120;
    const m = Math.max(0, Math.floor(secs / 60));
    if (m >= nominal) return `${nominal}+${m - nominal + 1}'`;
    return `${m + 1}'`;
  }

  private rateFor(c: Chain, a: Action | null) {
    if (!c.highlight) return RATE.quiet;
    if (a?.kind === 'stop') return c.events.some((e) => e.kind === 'goal') ? RATE.goalStop : RATE.stopHighlight;
    return RATE.highlight;
  }

  private updateBall() {
    const a = this.actionAt(this.vt);
    if (!a) return;
    const u = a.dur > 0 ? Math.min(1, Math.max(0, (this.vt - a.t) / a.dur)) : 1;
    const e = a.kind === 'pass' || a.kind === 'long' || a.kind === 'cross' || a.kind === 'clear' || a.kind === 'shot' ? u : u;
    this.ball = { x: a.from.x + (a.to.x - a.from.x) * e, y: a.from.y + (a.to.y - a.from.y) * e };
    const d = Math.hypot(a.to.x - a.from.x, a.to.y - a.from.y);
    this.ballH = (a.lift ?? 0) * 4 * u * (1 - u) * Math.min(1.5, d / 25);
    this.possTeam = a.team;
    if (a.kind === 'carry' || a.kind === 'dribble' || a.kind === 'stop' || a.kind === 'tackle') this.holder = a.actor ?? this.holder;
    else if (u >= 0.98) this.holder = a.target ?? null;
    else this.holder = null;
  }

  private moveDots(dtSim: number) {
    const a = this.actionAt(this.vt);
    const maxStep = Math.max(0.4, 7.5 * dtSim);
    this.updateBall();
    for (const team of this.engine.teams) {
      const opts = { inPossession: team.idx === this.possTeam, mentality: team.lv.m, line: team.lv.line };
      for (const op of team.onPitch) {
        let target = slotTarget(op.slot, team.idx, this.ball, opts);
        if (a && op.pid === a.target && (a.kind === 'pass' || a.kind === 'long' || a.kind === 'cross')) target = a.to;
        if (op.pid === this.holder || (a && op.pid === a.actor && (a.kind === 'carry' || a.kind === 'dribble'))) target = this.ball;
        const cur = this.disp.get(op.pid);
        if (!cur) { this.disp.set(op.pid, { ...target }); continue; }
        const dx = target.x - cur.x, dy = target.y - cur.y;
        const d = Math.hypot(dx, dy);
        if (d <= maxStep) { cur.x = target.x; cur.y = target.y; }
        else { cur.x += (dx / d) * maxStep; cur.y += (dy / d) * maxStep; }
      }
    }
  }

  dots(): DotState[] {
    const out: DotState[] = [];
    for (const team of this.engine.teams) {
      for (const op of team.onPitch) {
        const pos = this.disp.get(op.pid) ?? slotTarget(op.slot, team.idx, this.ball, { inPossession: false, mentality: 0, line: 0 });
        out.push({ pid: op.pid, team: team.idx, num: op.p.squadNumber, gk: op.slot.pos === 'GK', pos, hasBall: op.pid === this.holder });
      }
    }
    return out;
  }
}
