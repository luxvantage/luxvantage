import { useState } from 'react';
import { formatDate, formatShortDate } from '../../game/fixtures';
import { Rng } from '../../game/rng';
import { staffEffects, clubStaff } from '../../game/staff';
import { windowStatus } from '../../game/transfers';
import { intakeDay, loanOutYouth, promoteYouth, releaseYouth, youthOf, youthStars, youthTable, YOUTH_MAX_AGE } from '../../game/youth';
import type { Player } from '../../game/types';
import { Card, ClubLink, Ovr, Pos, age } from '../components';
import { useNav } from '../nav';
import { store, useGame } from '../store';

type View = 'squad' | 'league' | 'academy';

export function YouthScreen() {
  const state = useGame();
  const [view, setView] = useState<View>('squad');
  const club = state.clubs[state.userClubId];
  const kids = youthOf(state, club.id).sort((a, b) => youthStars(state, b) - youthStars(state, a) || b.ovr - a.ovr);
  return (
    <div className="screen youth">
      <div className="seg">
        <button className={view === 'squad' ? 'on' : ''} onClick={() => setView('squad')}>Youth team ({kids.length})</button>
        <button className={view === 'league' ? 'on' : ''} onClick={() => setView('league')}>League</button>
        <button className={view === 'academy' ? 'on' : ''} onClick={() => setView('academy')}>Academy</button>
      </div>
      {view === 'squad' && <YouthSquad kids={kids} />}
      {view === 'league' && <YouthLeagueView />}
      {view === 'academy' && <AcademyView />}
    </div>
  );
}

function YouthSquad({ kids }: { kids: Player[] }) {
  const state = useGame();
  const [open, setOpen] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const w = windowStatus(state);
  const act = (m: string | null, ok: string) => { setMsg(m ?? ok); setOpen(null); store.bump(); void store.save(); };
  return (
    <>
      <p className="muted tiny-text pad">Stars are your head of youth's guess at how good each youngster could become. Youngsters must be promoted before they turn {YOUTH_MAX_AGE + 1} or they leave.</p>
      {msg && <div className="banner small-text" onClick={() => setMsg(null)}>{msg}</div>}
      <div className="list">
        {kids.map((p) => {
          const a = age(state, p);
          const old = state.season + 1 - p.born >= YOUTH_MAX_AGE + 1;
          return (
            <div key={p.id} className="youth-item">
              <div className="player-row" onClick={() => setOpen(open === p.id ? null : p.id)}>
                <Pos pos={p.position} />
                <div className="pr-name">
                  <strong>{p.first} {p.last}</strong>
                  <span className="muted">{a}y · <span className="stars">{'★'.repeat(youthStars(state, p))}<span className="dim">{'★'.repeat(5 - youthStars(state, p))}</span></span>
                    {p.ystats ? ` · ${p.ystats.apps} apps, ${p.ystats.goals} gls` : ''}
                    {old && <b className="tag sus"> must decide</b>}
                    {p.injury && <b className="tag inj"> ✚ {p.injury.days}d</b>}
                  </span>
                </div>
                <Ovr value={p.ovr} />
              </div>
              {open === p.id && (
                <div className="youth-actions row-gap wrap">
                  <button className="btn small primary" onClick={() => act(promoteYouth(state, p.id), `${p.last} joins the first team.`)}>Promote to first team</button>
                  <button className="btn small" onClick={() => act(loanOutYouth(state, p.id, new Rng(state), w.open), `${p.last} goes out on loan.`)}>Send on loan</button>
                  <ProfileButton id={p.id} />
                  <button className="btn small ghost" onClick={() => act(releaseYouth(state, p.id), `${p.first} ${p.last} has been released.`)}>Release</button>
                </div>
              )}
            </div>
          );
        })}
        {kids.length === 0 && <p className="empty">No youngsters at the moment. The next intake arrives on 15 March.</p>}
      </div>
    </>
  );
}

function ProfileButton({ id }: { id: number }) {
  const nav = useNav();
  return <button className="btn small" onClick={() => nav.push({ type: 'player', id })}>Profile</button>;
}

function YouthLeagueView() {
  const state = useGame();
  const yl = state.youthLeague;
  const rows = youthTable(state);
  if (!yl) return <p className="empty">The youth league starts with the new season.</p>;
  const mine = yl.fixtures.filter((f) => f.home === state.userClubId || f.away === state.userClubId);
  const played = mine.filter((f) => f.hg !== undefined).slice(-5).reverse();
  const next = mine.filter((f) => f.hg === undefined).slice(0, 3);
  const name = (id: number) => state.players[id] ? `${state.players[id].first[0]}. ${state.players[id].last}` : 'unknown';
  return (
    <>
      <Card title="Under-19 league">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>#</th><th className="club">Club</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.clubId} className={r.clubId === state.userClubId ? 'hl' : ''}>
                  <td>{i + 1}</td><td className="club"><ClubLink state={state} id={r.clubId} size={16} short /></td>
                  <td>{r.p}</td><td>{r.w}</td><td>{r.d}</td><td>{r.l}</td><td>{r.gf - r.ga}</td><td><b>{r.pts}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {played.length > 0 && (
        <Card title="Recent youth results">
          {played.map((f) => (
            <div key={f.id} className="yfix">
              <div className="row-between small-text">
                <span className="muted">{formatShortDate(state.season, f.day)}</span>
                <span><ClubLink state={state} id={f.home} size={14} short /> <b>{f.hg}–{f.ag}</b> <ClubLink state={state} id={f.away} size={14} short /></span>
              </div>
              {f.scorers && f.scorers.length > 0 && <div className="muted tiny-text">⚽ {f.scorers.map(name).join(', ')}</div>}
            </div>
          ))}
        </Card>
      )}
      {next.length > 0 && (
        <Card title="Coming up">
          {next.map((f) => (
            <div key={f.id} className="row-between small-text yfix">
              <span className="muted">{formatShortDate(state.season, f.day)}</span>
              <span><ClubLink state={state} id={f.home} size={14} short /> v <ClubLink state={state} id={f.away} size={14} short /></span>
            </div>
          ))}
        </Card>
      )}
      <p className="muted tiny-text pad">The youth team plays on Sundays. Your assistant picks the side; regular games help youngsters develop.</p>
    </>
  );
}

function AcademyView() {
  const state = useGame();
  const nav = useNav();
  const club = state.clubs[state.userClubId];
  const fx = staffEffects(state, club.id);
  const head = clubStaff(state, club.id).find((s) => s.role === 'youth');
  const day = intakeDay(state.season);
  const next = state.day <= day ? formatDate(state.season, day, true) : formatDate(state.season + 1, intakeDay(state.season + 1), true);
  return (
    <>
      <Card title="Next youth intake">
        <p><b>{next}</b></p>
        <p className="small-text muted">6–10 youngsters (aged 15–16) join every spring. Their quality depends on:</p>
        <div className="kv-grid">
          <span>Youth academy</span><strong>Level {club.facilities.academy} / 10</strong>
          <span>Youth recruitment</span><strong>Level {club.facilities.youthRecruitment} / 10</strong>
          <span>Head of youth development</span><strong>{head ? `${head.first} ${head.last} (${head.rating})` : 'None!'}</strong>
          <span>Assistant (youth team)</span><strong>{fx.assistant}</strong>
        </div>
        <p className="tiny-text muted">The academy sets how good they are now, recruitment how good they could become. The head of youth helps both and judges their stars.</p>
        <div className="row-gap wrap">
          <button className="btn small" onClick={() => nav.push({ type: 'facilities' })}>Facilities</button>
          <button className="btn small" onClick={() => nav.push({ type: 'staff' })}>Staff</button>
        </div>
      </Card>
      <Graduates />
    </>
  );
}

function Graduates() {
  const state = useGame();
  const grads = Object.values(state.players).filter((p) => p.academy === state.userClubId && !p.youth).sort((a, b) => b.ovr - a.ovr).slice(0, 10);
  if (!grads.length) return null;
  return (
    <Card title="Academy graduates">
      {grads.map((p) => (
        <div key={p.id} className="row-between small-text">
          <span><Pos pos={p.position} /> {p.first} {p.last}</span>
          <span className="muted">{p.clubId === null ? 'free agent' : p.clubId === state.userClubId ? 'our squad' : state.clubs[p.clubId].short} · <b>{p.ovr}</b></span>
        </div>
      ))}
    </Card>
  );
}
