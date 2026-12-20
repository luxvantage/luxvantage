// Short press conferences before big games. Answers change squad morale, the fans'
// mood and (a little) the board.

import { fanEvent, squadPower } from './board';
import { TIER_NAMES } from './config';
import { addMessage } from './inbox';
import { clamp } from './rng';
import { leagueTable } from './table';
import type { Fixture, GameState } from './types';

export type Tone = 'bold' | 'calm' | 'deflect';
export interface PressAnswer { tone: Tone; text: string; morale: number; fans: number }
export interface PressQuestion { reporter: string; outlet: string; text: string; answers: PressAnswer[] }
export interface PressState { fixtureId: number; done: boolean; bold?: boolean; skipped?: boolean }

const OUTLETS = ['Evening Post', 'Football Weekly', 'The Terrace', 'Radio Sport', 'Matchday Mag', 'Local Echo'];
const REPORTERS = ['Dave Harper', 'Sue Lomax', 'Rob Tierney', 'Jo Kemble', 'Phil Stannard', 'Amy Corrigan'];

const ROUND_NAMES = ['preliminary round', 'round of 64', 'round of 32', 'round of 16', 'quarter-final', 'semi-final', 'final'];

/** Is this one of the user's big games? Returns a reason, or null. */
export function bigGameReason(state: GameState, f: Fixture): string | null {
  const uid = state.userClubId;
  if (f.home !== uid && f.away !== uid) return null;
  const opp = state.clubs[f.home === uid ? f.away : f.home];
  const me = state.clubs[uid];
  if (f.comp === 'playoff') return f.round === 1 ? 'the play-off final' : 'the play-off semi-final';
  if (f.comp === 'cup') {
    if (f.round >= 3) return `the cup ${ROUND_NAMES[f.round]}`;
    if (opp.tier < me.tier) return `a cup tie against ${TIER_NAMES[opp.tier]} opposition`;
    return null;
  }
  const table = leagueTable(state, me.tier);
  const myPos = table.findIndex((r) => r.clubId === uid) + 1;
  const oppPos = table.findIndex((r) => r.clubId === opp.id) + 1;
  if (f.round >= 6 && myPos <= 6 && oppPos <= 6) return 'a top-of-the-table clash';
  if (f.round >= 32 && (myPos <= 7 || (myPos >= 16 && me.tier < 4))) return 'a vital game in the run-in';
  if (f.round === 1) return 'the opening day of the season';
  return null;
}

/** The next fixture that has a press conference waiting (today or the next match). */
export function pendingPress(state: GameState, f: Fixture | undefined): Fixture | null {
  if (!f || f.result || state.careerOver) return null;
  if (state.press?.fixtureId === f.id && (state.press.done || state.press.skipped)) return null;
  if (f.day - state.day > 3) return null;
  return bigGameReason(state, f) ? f : null;
}

function pick<T>(arr: T[], seed: number): T { return arr[Math.abs(seed) % arr.length]; }

export function pressQuestions(state: GameState, f: Fixture): PressQuestion[] {
  const uid = state.userClubId;
  const opp = state.clubs[f.home === uid ? f.away : f.home];
  const reason = bigGameReason(state, f) ?? 'this game';
  const stronger = squadPower(state, opp.id) > squadPower(state, uid) + 2;
  const row = leagueTable(state, state.clubs[uid].tier).find((r) => r.clubId === uid);
  const form = row?.form.slice(-5) ?? [];
  const wins = form.filter((x) => x === 'W').length, losses = form.filter((x) => x === 'L').length;
  const seed = f.id * 31 + state.season;
  const who = (i: number) => ({ reporter: pick(REPORTERS, seed + i * 7), outlet: pick(OUTLETS, seed + i * 3) });
  const qs: PressQuestion[] = [];
  qs.push({
    ...who(0),
    text: stronger ? `${opp.name} are the favourites for ${reason}. Can your side really get anything?` : `You go into ${reason} as favourites against ${opp.name}. Is that pressure?`,
    answers: stronger ? [
      { tone: 'bold', text: 'We fear nobody. We are going there to win.', morale: 4, fans: 3 },
      { tone: 'calm', text: 'They are a good side, but on our day we can match anyone.', morale: 2, fans: 1 },
      { tone: 'deflect', text: 'All the pressure is on them. We will just enjoy it.', morale: 1, fans: 0 },
    ] : [
      { tone: 'bold', text: 'We expect to win, simple as that.', morale: 3, fans: 3 },
      { tone: 'calm', text: 'There are no easy games. We will respect them.', morale: 1, fans: 1 },
      { tone: 'deflect', text: 'Favourites? I do not pay attention to that.', morale: 0, fans: 0 },
    ],
  });
  qs.push({
    ...who(1),
    text: wins >= 3 ? 'Your team is flying at the moment. What has changed?' : losses >= 3 ? 'That is a poor run of results. Are the players still with you?' : 'How would you sum up your season so far?',
    answers: wins >= 3 ? [
      { tone: 'bold', text: 'This is just the start. We can go all the way.', morale: 3, fans: 4 },
      { tone: 'calm', text: 'Hard work on the training ground. Credit to the players.', morale: 4, fans: 1 },
      { tone: 'deflect', text: 'We will not get carried away.', morale: 1, fans: 0 },
    ] : losses >= 3 ? [
      { tone: 'bold', text: 'Some of them need to look in the mirror.', morale: -5, fans: 2 },
      { tone: 'calm', text: 'Completely. We will turn it around together.', morale: 4, fans: 1 },
      { tone: 'deflect', text: 'I am not going to talk about the past.', morale: 0, fans: -2 },
    ] : [
      { tone: 'bold', text: 'Not good enough yet. I want more from everyone.', morale: -1, fans: 2 },
      { tone: 'calm', text: 'Steady progress. I am happy with the effort.', morale: 3, fans: 0 },
      { tone: 'deflect', text: 'Ask me again in May.', morale: 0, fans: -1 },
    ],
  });
  qs.push({
    ...who(2),
    text: 'What would you say to the supporters before this one?',
    answers: [
      { tone: 'bold', text: 'Get behind us and we will give you a day to remember.', morale: 2, fans: 4 },
      { tone: 'calm', text: 'Thank you for your support, as always. We need you.', morale: 1, fans: 3 },
      { tone: 'deflect', text: 'They know what to do. I will focus on my team.', morale: 1, fans: -1 },
    ],
  });
  return qs;
}

/** Apply the answers (index per question). */
export function finishPress(state: GameState, f: Fixture, choices: number[]) {
  const qs = pressQuestions(state, f);
  let morale = 0, fans = 0, bold = 0;
  qs.forEach((q, i) => { const a = q.answers[choices[i] ?? 1]; morale += a.morale; fans += a.fans; if (a.tone === 'bold') bold++; });
  for (const id in state.players) {
    const p = state.players[id];
    if (p.clubId === state.userClubId && !p.youth) p.morale = clamp(p.morale + morale * (p.personality === 'ambitious' ? 1.2 : 1), 0, 100);
  }
  if (fans) fanEvent(state, state.userClubId, fans, 'Press conference');
  state.press = { fixtureId: f.id, done: true, bold: bold >= 2 };
  const opp = state.clubs[f.home === state.userClubId ? f.away : f.home];
  addMessage(state, {
    from: 'Press Office', category: 'news', subject: bold >= 2 ? `Manager: "We will beat ${opp.short}"` : `Manager previews ${opp.name} game`,
    body: `${bold >= 2 ? 'Bold words from the dugout before the game. The fans loved it, but there will be questions if we lose.' : 'A measured performance in front of the press.'} Squad morale ${morale >= 0 ? '+' : ''}${morale}, fans ${fans >= 0 ? '+' : ''}${fans}.`,
  });
}

export function skipPress(state: GameState, f: Fixture) {
  state.press = { fixtureId: f.id, done: false, skipped: true };
  fanEvent(state, state.userClubId, -1, 'Skipped a press conference');
}

/** After the match: bold talk is punished by defeat and rewarded by victory. */
export function pressAfterMatch(state: GameState, f: Fixture) {
  const ps = state.press;
  if (!ps || ps.fixtureId !== f.id || !ps.bold || !f.result) return;
  const home = f.home === state.userClubId;
  const gf = home ? f.result.hg : f.result.ag, ga = home ? f.result.ag : f.result.hg;
  if (gf > ga) fanEvent(state, state.userClubId, 3, 'Backed up the bold talk');
  else if (gf < ga) {
    fanEvent(state, state.userClubId, -4, 'Big words, no win');
    for (const id in state.players) { const p = state.players[id]; if (p.clubId === state.userClubId && !p.youth) p.morale = clamp(p.morale - 3, 0, 100); }
  }
  ps.bold = false;
}
