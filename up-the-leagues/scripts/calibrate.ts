/** Engine calibration: plays many league fixtures through the event engine and prints averages. */
import { createMatchEngine } from '../src/game/engine/setup';
import { newGame } from '../src/game/world';
import { getLineup } from '../src/game/season';
import { teamStrength } from '../src/game/squad';

const n = Number(process.argv[2] ?? 400);
const state = newGame({ seed: 77, managerName: 'Cal' });
const fixtures = state.fixtures.filter((f) => f.comp === 'league').filter((_, i) => i % 7 === 0).slice(0, n);
let yel2 = 0; let goals = 0, hw = 0, dr = 0, shots = 0, sot = 0, xg = 0, pass = 0, passC = 0, fouls = 0, yel = 0, red = 0, corners = 0, off = 0, chains = 0, inj = 0, subs = 0, pens = 0;
const tierShots = [0,0,0,0,0], tierSot = [0,0,0,0,0], tierPass = [0,0,0,0,0], tierPc = [0,0,0,0,0];
let favWins = 0, favGames = 0, tierGoals: number[] = [0,0,0,0,0], tierN: number[] = [0,0,0,0,0];
const t0 = Date.now();
for (const f of fixtures) {
  const e = createMatchEngine(state, f);
  while (!e.finished) { e.step(); chains++; }
  const r = e.result().result;
  goals += r.hg + r.ag; tierGoals[f.tier] += r.hg + r.ag; tierN[f.tier]++;
  if (r.hg > r.ag) hw++; else if (r.hg === r.ag) dr++;
  const s = r.stats!;
  for (const t of [s.h, s.a]) { tierShots[f.tier] += t.shots; tierSot[f.tier] += t.onTarget; tierPass[f.tier] += t.passes; tierPc[f.tier] += t.passesCompleted; shots += t.shots; sot += t.onTarget; xg += t.xg; pass += t.passes; passC += t.passesCompleted; fouls += t.fouls; corners += t.corners; off += t.offsides; }
  yel2 += e.events.filter((x) => x.kind === 'red' && /Second/.test(x.text)).length; yel += r.cards.filter((c) => !c.red).length; red += r.cards.filter((c) => c.red).length;
  inj += r.injuries.length; subs += r.subs!.length; pens += r.goals.filter((g) => g.penalty).length;
  const ho = teamStrength(state, getLineup(state, f.home)).avg, ao = teamStrength(state, getLineup(state, f.away)).avg;
  if (Math.abs(ho - ao) > 3) { favGames++; if ((ho > ao && r.hg > r.ag) || (ao > ho && r.ag > r.hg)) favWins++; }
}
const g = fixtures.length;
const f2 = (x: number) => (x / g).toFixed(2);
console.log(`${g} matches in ${Date.now() - t0}ms`);
console.log(`goals/g ${f2(goals)}  home ${(hw / g * 100).toFixed(0)}% draw ${(dr / g * 100).toFixed(0)}% away ${((g - hw - dr) / g * 100).toFixed(0)}%`);
console.log(`shots/g ${f2(shots)} onT ${f2(sot)} xg ${f2(xg)}  passes ${f2(pass)} comp ${(passC / pass * 100).toFixed(0)}%`);
console.log(`fouls ${f2(fouls)} yellows ${f2(yel)} reds ${f2(red)} corners ${f2(corners)} offsides ${f2(off)} pens ${f2(pens)} inj ${f2(inj)} subs ${f2(subs)} chains ${f2(chains)}`);
console.log(`favourite wins ${(favWins / Math.max(1, favGames) * 100).toFixed(0)}% of ${favGames}`);
console.log('tier goals', tierGoals.map((x, i) => (x / Math.max(1, tierN[i])).toFixed(2)).join(' '));
console.log('tier shots', tierShots.map((x, i) => (x / Math.max(1, tierN[i])).toFixed(1)).join(' '), ' sot', tierSot.map((x, i) => (x / Math.max(1, tierN[i])).toFixed(1)).join(' '), ' pass%', tierPc.map((x, i) => (x / Math.max(1, tierPass[i]) * 100).toFixed(0)).join(' '));
console.log('second yellows', (yel2 / g).toFixed(2));
