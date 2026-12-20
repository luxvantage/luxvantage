import { TIER_NAMES } from '../../game/config';
import { formatDate } from '../../game/fixtures';
import { formatMoney } from '../../game/economy';
import { CUP_NAME, CUP_ROUNDS } from '../../game/season';
import type { Fixture, GameState } from '../../game/types';
import { Card, ClubLink, FixtureRow, Ovr } from '../components';
import { Crest } from '../Crest';
import { useNav } from '../nav';
import { useGame } from '../store';
import { compLabel } from './Home';

function groupLabel(f: Fixture) {
  if (f.comp === 'league') return TIER_NAMES[f.tier];
  if (f.comp === 'cup') return `${CUP_NAME} – ${CUP_ROUNDS[f.round]}`;
  return `${TIER_NAMES[f.tier]} play-offs`;
}

export function ResultsScreen({ day }: { day: number }) {
  const state = useGame();
  const nav = useNav();
  const fixtures = state.fixtures.filter((f) => f.day === day && f.result);
  const mine = fixtures.find((f) => f.home === state.userClubId || f.away === state.userClubId);
  const groups = new Map<string, Fixture[]>();
  const order = (f: Fixture) => (f.comp === 'league' ? f.tier : f.comp === 'playoff' ? 10 + f.tier : 20);
  for (const f of [...fixtures].sort((a, b) => order(a) - order(b))) {
    const k = groupLabel(f);
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(f);
  }
  return (
    <div className="screen">
      <p className="muted center">{formatDate(state.season, day, true)}</p>
      {mine && <MatchReport state={state} f={mine} />}
      {[...groups.entries()].map(([label, list]) => (
        <Card key={label} title={label}>
          {list.map((f) => <FixtureRow key={f.id} state={state} f={f} onClick={() => nav.push({ type: 'fixture', id: f.id })} />)}
        </Card>
      ))}
      <button className="btn primary big" onClick={() => nav.reset()}>Done</button>
    </div>
  );
}

export function FixtureScreen({ id }: { id: number }) {
  const state = useGame();
  const f = state.fixtures.find((x) => x.id === id);
  if (!f) return <div className="screen"><p className="empty">Match not found (it may be from an earlier season).</p></div>;
  return <div className="screen"><MatchReport state={state} f={f} /></div>;
}

export function MatchReport({ state, f }: { state: GameState; f: Fixture }) {
  const r = f.result;
  const home = state.clubs[f.home];
  const away = state.clubs[f.away];
  if (!r) return null;
  const name = (pid: number) => { const p = state.players[pid]; return p ? `${p.first[0]}. ${p.last}` : 'Retired player'; };
  const motm = r.motm !== undefined ? state.players[r.motm] : undefined;
  const lineup = (ids: number[] | undefined) => (ids ?? []).map((pid) => state.players[pid]).filter(Boolean);
  return (
    <>
      <Card className="report" title={compLabel(state, f)}>
        <div className="rep-score">
          <div className="rep-team"><Crest club={home} size={48} /><ClubLink state={state} id={home.id} size={0} /></div>
          <div className="rep-num">{r.hg} – {r.ag}{r.pens && <small>{r.pens.h}–{r.pens.a} pens</small>}{r.et && !r.pens && <small>after extra time</small>}</div>
          <div className="rep-team"><Crest club={away} size={48} /><ClubLink state={state} id={away.id} size={0} /></div>
        </div>
        <div className="rep-events">
          <div>{r.goals.filter((g) => g.clubId === f.home).map((g, i) => <div key={i}>⚽ {name(g.scorerId)} {g.minute}'{g.penalty ? ' (p)' : ''}{g.ownGoal ? ' (og)' : ''}</div>)}</div>
          <div className="right">{r.goals.filter((g) => g.clubId === f.away).map((g, i) => <div key={i}>{name(g.scorerId)} {g.minute}'{g.penalty ? ' (p)' : ''}{g.ownGoal ? ' (og)' : ''} ⚽</div>)}</div>
        </div>
        {r.cards.length > 0 && (
          <div className="rep-events cards">
            <div>{r.cards.filter((c) => c.clubId === f.home).map((c, i) => <div key={i}><i className={c.red ? 'card red' : 'card'} /> {name(c.playerId)} {c.minute}'</div>)}</div>
            <div className="right">{r.cards.filter((c) => c.clubId === f.away).map((c, i) => <div key={i}>{name(c.playerId)} {c.minute}' <i className={c.red ? 'card red' : 'card'} /></div>)}</div>
          </div>
        )}
        {motm && <div className="motm">⭐ Player of the match: <strong>{motm.first} {motm.last}</strong> ({r.ratings?.[motm.id]?.toFixed(1)})</div>}
      </Card>
      {r.stats ? (
        <Card title="Match stats">
          <StatLine label="Possession" h={r.stats.h.possession} a={r.stats.a.possession} suffix="%" />
          <StatLine label="Shots" h={r.stats.h.shots} a={r.stats.a.shots} />
          <StatLine label="On target" h={r.stats.h.onTarget} a={r.stats.a.onTarget} />
          <StatLine label="xG" h={r.stats.h.xg} a={r.stats.a.xg} decimals={2} />
          <StatLine label="Passes" h={r.stats.h.passes} a={r.stats.a.passes} />
          <StatLine label="Pass accuracy" h={Math.round((r.stats.h.passesCompleted / Math.max(1, r.stats.h.passes)) * 100)} a={Math.round((r.stats.a.passesCompleted / Math.max(1, r.stats.a.passes)) * 100)} suffix="%" />
          <StatLine label="Tackles" h={r.stats.h.tackles} a={r.stats.a.tackles} />
          <StatLine label="Saves" h={r.stats.h.saves} a={r.stats.a.saves} />
          <StatLine label="Fouls" h={r.stats.h.fouls} a={r.stats.a.fouls} />
          <StatLine label="Corners" h={r.stats.h.corners} a={r.stats.a.corners} />
          <StatLine label="Offsides" h={r.stats.h.offsides} a={r.stats.a.offsides} />
          {r.attendance !== undefined && <p className="muted center tiny-text">Attendance {r.attendance.toLocaleString()}{r.gate !== undefined && f.home === state.userClubId ? ` · ticket money ${formatMoney(r.gate)}` : ''}</p>}
        </Card>
      ) : r.xg && (
        <Card title="Match stats">
          <StatLine label="Possession" h={r.possession ?? 50} a={100 - (r.possession ?? 50)} suffix="%" />
          {r.shots && <StatLine label="Shots" h={r.shots.h} a={r.shots.a} />}
          <StatLine label="xG" h={r.xg.h} a={r.xg.a} decimals={2} />
          {r.attendance !== undefined && <p className="muted center tiny-text">Attendance {r.attendance.toLocaleString()}{r.gate !== undefined && f.home === state.userClubId ? ` · ticket money ${formatMoney(r.gate)}` : ''}</p>}
        </Card>
      )}
      {r.subs && r.subs.length > 0 && (
        <Card title="Substitutions">
          <div className="rep-events">
            <div>{r.subs.filter((x) => x.clubId === f.home).map((x, i) => <div key={i} className="small-text">⇄ {x.minute}' {name(x.onId)} for {name(x.offId)}</div>)}</div>
            <div className="right">{r.subs.filter((x) => x.clubId === f.away).map((x, i) => <div key={i} className="small-text">{name(x.onId)} for {name(x.offId)} {x.minute}' ⇄</div>)}</div>
          </div>
        </Card>
      )}
      {r.lineups && r.ratings && (
        <Card title="Player ratings">
          <div className="ratings-cols">
            {[lineup(r.lineups.home), lineup(r.lineups.away)].map((ps, side) => (
              <div key={side}>
                {ps.map((p) => {
                  const ps2 = r.playerStats?.[p.id];
                  const goals = r.goals.filter((g) => g.scorerId === p.id && !g.ownGoal).length;
                  const assists = r.goals.filter((g) => g.assistId === p.id).length;
                  return (
                    <div key={p.id} className={`rating-line ${r.motm === p.id ? 'is-motm' : ''}`} title={ps2 ? `Passes ${ps2.passesCompleted}/${ps2.passes} · shots ${ps2.shots} · tackles ${ps2.tackles}` : ''}>
                      <span>{r.subs?.some((x) => x.onId === p.id) ? '↑ ' : ''}{p.first[0]}. {p.last}{goals > 0 && <i className="rl-g"> {'⚽'.repeat(goals)}</i>}{assists > 0 && <i className="rl-a"> {'🅰'.repeat(assists)}</i>}</span>
                      {r.ratings![p.id] !== undefined ? <Ovr value={r.ratings![p.id] * 10} small /> : <span className="muted">–</span>}
                      <b>{r.ratings![p.id]?.toFixed(1) ?? ''}</b>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </Card>
      )}
    </>
  );
}

export function StatLine({ label, h, a, suffix = '', decimals = 0 }: { label: string; h: number; a: number; suffix?: string; decimals?: number }) {
  const total = h + a || 1;
  return (
    <div className="stat-line">
      <span>{h.toFixed(decimals)}{suffix}</span>
      <div className="sl-mid">
        <small>{label}</small>
        <div className="sl-bar"><i style={{ width: `${(h / total) * 100}%` }} /></div>
      </div>
      <span>{a.toFixed(decimals)}{suffix}</span>
    </div>
  );
}
