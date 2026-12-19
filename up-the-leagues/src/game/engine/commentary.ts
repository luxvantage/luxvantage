// Short live-commentary lines. {a} = main player, {b} = second player, {t} = team.

import type { Rng } from '../rng';

const LINES: Record<string, string[]> = {
  kickoff: ['We\u2019re under way!', 'The referee blows and off we go.', 'Kick-off. Here we go!'],
  secondHalf: ['The second half is under way.', 'Back out for the second half.'],
  halftime: ['Half-time.', 'The referee blows for half-time.'],
  fulltime: ['Full-time!', 'That\u2019s it, the final whistle goes.'],
  extraTime: ['We\u2019re going to extra time.'],
  goal: ['GOAL! {a} scores for {t}!', 'GOAL! {a} finds the net!', 'GOAL! {a} makes no mistake!', 'GOAL! What a finish from {a}!'],
  goalAssist: ['GOAL! {b} sets it up and {a} finishes!', 'GOAL! {a} scores from {b}\u2019s pass!'],
  header: ['GOAL! {a} rises highest and heads it in!', 'GOAL! A towering header from {a}!'],
  penaltyGoal: ['GOAL! {a} sends the keeper the wrong way from the spot.', 'GOAL! {a} smashes the penalty home.'],
  penaltyMiss: ['{a}\u2019s penalty is saved by {b}!', '{a} misses the penalty!'],
  ownGoal: ['OWN GOAL! {a} turns it into his own net.'],
  freeKickGoal: ['GOAL! {a} curls the free kick into the top corner!'],
  save: ['{b} saves well from {a}.', 'Good stop by {b} to deny {a}.', '{a} forces a save from {b}.'],
  saveCorner: ['{b} tips {a}\u2019s effort round the post.', 'Great save by {b}! Corner.'],
  miss: ['{a} shoots wide.', '{a} drags it wide of the post.', '{a} fires over the bar.', 'Off target from {a}.'],
  bigMiss: ['What a chance! {a} somehow misses!', '{a} should have scored there!'],
  blocked: ['{a}\u2019s shot is blocked.', 'Blocked! {a} can\u2019t get it through.'],
  longShot: ['{a} tries his luck from distance\u2026'],
  corner: ['Corner to {t}.'],
  cross: ['{a} whips in a cross\u2026', '{a} swings it into the box\u2026'],
  crossCleared: ['Headed clear.', 'The defence deals with it.'],
  foul: ['Foul by {a} on {b}.', '{a} brings down {b}.', 'Free kick: {a} catches {b}.'],
  freeKick: ['Free kick to {t} in a dangerous position.'],
  penalty: ['PENALTY! {a} brings down {b} in the box!'],
  yellow: ['Yellow card for {a}.', '{a} goes into the book.'],
  secondYellow: ['Second yellow! {a} is sent off!'],
  red: ['RED CARD! {a} is sent off!'],
  injury: ['{a} is down injured.', '{a} pulls up and needs treatment.'],
  sub: ['Substitution for {t}: {b} comes on for {a}.'],
  offside: ['Offside against {a}.', 'The flag is up: {a} was offside.'],
  chance: ['{a} breaks into the box\u2026', 'Danger here, {a} has space\u2026'],
  tackle: ['Strong tackle from {a}.', 'Good challenge by {a}.'],
  through: ['{a} slides {b} in behind!', 'A lovely ball over the top from {a} for {b}…'],
  counter: ['{t} break forward quickly!'],
  formation: ['{t} change shape: {a}.'],
  tactics: ['{t} change their approach: {a}.'],
  shootout: ['We\u2019re going to penalties!'],
  shootoutGoal: ['{a} scores.', '{a} tucks it away.'],
  shootoutMiss: ['{a} misses!', '{b} saves from {a}!'],
};

export function line(rng: Rng, kind: string, vars: { a?: string; b?: string; t?: string } = {}): string {
  const options = LINES[kind] ?? [kind];
  return rng.pick(options).replace('{a}', vars.a ?? '').replace('{b}', vars.b ?? '').replace('{t}', vars.t ?? '');
}
