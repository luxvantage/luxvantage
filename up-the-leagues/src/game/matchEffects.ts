import { addMessage } from './inbox';
import { randomInjury, type SimOutput } from './quicksim';
import { clamp, type Rng } from './rng';
import { clubPlayers } from './squad';
import type { Fixture, GameState } from './types';

/** Apply the consequences of a played match to players and the fixture list. */
export function applyMatchResult(state: GameState, rng: Rng, fixture: Fixture, sim: SimOutput) {
  const { result, participants } = sim;
  fixture.result = result;

  // serve suspensions for both clubs
  for (const clubId of [fixture.home, fixture.away]) {
    for (const p of clubPlayers(state, clubId, true)) if (p.suspension > 0) p.suspension--;
  }

  const homeWin = result.hg > result.ag || (result.pens && result.pens.h > result.pens.a);
  const awayWin = result.ag > result.hg || (result.pens && result.pens.a > result.pens.h);

  for (const part of participants) {
    const p = state.players[part.playerId];
    if (!p) continue;
    const s = p.stats;
    if (part.started) s.apps++;
    else if (part.minutes > 0) s.subApps++;
    const r = result.ratings?.[p.id];
    if (r !== undefined) {
      s.ratingSum += r;
      s.rated++;
      p.form.push(r);
      if (p.form.length > 5) p.form.shift();
    }
    if (result.motm === p.id) s.motm++;
    const isHome = part.clubId === fixture.home;
    const conceded = isHome ? result.ag : result.hg;
    if (conceded === 0 && part.pos === 'GK' && part.started) s.cleanSheets++;
    // physical load
    const load = (part.minutes / 90) * (20 + (100 - p.attrs.stamina) * 0.13);
    p.fitness = clamp(p.fitness - load, 20, 100);
    p.sharpness = clamp(p.sharpness + (part.minutes / 90) * 9, 0, 100);
    // morale
    const won = isHome ? homeWin : awayWin;
    const lost = isHome ? awayWin : homeWin;
    p.morale = clamp(p.morale + (won ? 3 : lost ? -3 : 0) + (r !== undefined ? (r - 6.5) * 1.5 : 0), 5, 100);
  }

  for (const g of result.goals) {
    if (g.ownGoal) continue;
    const p = state.players[g.scorerId];
    if (p) { p.stats.goals++; if (fixture.comp === 'league') p.stats.leagueGoals++; }
    if (g.assistId !== null) { const a = state.players[g.assistId]; if (a) a.stats.assists++; }
  }

  const redFrom = new Set<number>();
  for (const c of result.cards) {
    const p = state.players[c.playerId];
    if (!p) continue;
    if (c.red) {
      p.stats.reds++;
      const hadYellow = result.cards.some((y) => !y.red && y.playerId === p.id);
      p.suspension += hadYellow ? 1 : 3;
      redFrom.add(p.id);
    } else {
      p.stats.yellows++;
      p.yellowAccum++;
      if (p.yellowAccum >= 5 && !redFrom.has(p.id)) {
        p.yellowAccum = 0;
        p.suspension += 1;
      }
    }
  }

  for (const inj of result.injuries) {
    const p = state.players[inj.playerId];
    if (!p) continue;
    const club = state.clubs[inj.clubId];
    p.injury = randomInjury(rng, club.facilities.medical);
    p.fitness = Math.min(p.fitness, 60);
    if (inj.clubId === state.userClubId) {
      addMessage(state, {
        from: 'Physio',
        category: 'injury',
        subject: `${p.first} ${p.last} injured`,
        body: `${p.first} ${p.last} picked up an injury (${p.injury.name}) and is expected to be out for about ${Math.max(1, Math.round(p.injury.days / 7))} week(s).`,
      });
    }
  }
}
