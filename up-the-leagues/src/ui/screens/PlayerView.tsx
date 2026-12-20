import { formatMoney } from '../../game/economy';
import { ATTR_GROUPS, ATTR_LABELS, GK_GROUP, familiarity, ratingAt } from '../../game/ratings';
import { POSITIONS } from '../../game/types';
import { AttrBar, Bar, Card, ClubLink, Ovr, Pos, age } from '../components';
import { useState } from 'react';
import { attrRange, ensureTransfers, knowledgeOf, potentialRange, releaseCost, releasePlayer, scoutPlayer, setListed, endLoan, askingPrice, windowStatus } from '../../game/transfers';
import { useNav } from '../nav';
import { store, useGame } from '../store';
import { OvrGuess } from './Transfers';
import { Portrait } from '../fx/Characters';
import { appearanceFromSeed, moodFromMorale } from '../../game/appearance';
import { Rng } from '../../game/rng';
import { loanOutYouth, promoteYouth, releaseYouth, youthStars } from '../../game/youth';
import { staffEffects } from '../../game/staff';

export function PlayerScreen({ id }: { id: number }) {
  const state = useGame();
  const p = state.players[id];
  if (!p) return <div className="screen"><p className="empty">This player has retired.</p></div>;
  const groups = p.position === 'GK' ? [GK_GROUP, ...ATTR_GROUPS] : ATTR_GROUPS;
  const s = p.stats;
  const avg = s.rated ? (s.ratingSum / s.rated).toFixed(2) : '–';
  const isUser = p.clubId === state.userClubId;
  const known = knowledgeOf(state, p);
  const pot = potentialRange(state, p);
  return (
    <div className="screen player">
      <div className="player-head">
        <Portrait spec={{ appearance: appearanceFromSeed(p.id), outfit: { kind: 'casual' }, mood: moodFromMorale(p.morale) }} size={72} className="ph-portrait" />
        <div className="ph-main">
          <h2>{p.first} {p.last}</h2>
          <div className="ph-sub">
            <Pos pos={p.position} /> {p.secondary.map((x) => <Pos key={x} pos={x} dim />)}
            <span>{age(state, p)} years</span>
          </div>
          <div className="ph-club">{p.clubId !== null ? <ClubLink state={state} id={p.clubId} size={18} /> : <span className="muted">Free agent</span>}{p.youth && <span className="tag">Youth</span>}</div>
        </div>
        <OvrGuess p={p} />
      </div>
      <TransferActions id={p.id} />

      {p.injury && <div className="banner bad">✚ Injured: {p.injury.name} – about {Math.ceil(p.injury.days / 7)} week(s)</div>}
      {p.suspension > 0 && <div className="banner warn">Suspended for {p.suspension} match(es)</div>}

      {isUser && <DevelopmentCard id={p.id} />}
      {p.honours && p.honours.length > 0 && (
        <Card title="Honours">{p.honours.map((h) => <div key={h} className="small-text">🏅 {h}</div>)}</Card>
      )}
      <Card title="Profile">
        <div className="kv-grid">
          <span>Value</span><strong>{known >= 60 ? '' : '~'}{formatMoney(p.value)}</strong>
          <span>Personality</span><strong className="cap">{known >= 50 ? p.personality : 'Unknown'}</strong>
          <span>Potential</span><strong>{isUser ? potentialStars(p.potential) : pot === 'unknown' ? 'Unknown: scout him' : pot ? `${pot[0]}–${pot[1]}` : p.potential}</strong>
          <span>Injury proneness</span><strong>{p.injuryProneness >= 65 ? 'High' : p.injuryProneness >= 35 ? 'Average' : 'Low'}</strong>
          <span>Fitness</span><span className="bar-cell"><Bar value={p.fitness} /> {Math.round(p.fitness)}%</span>
          <span>Sharpness</span><span className="bar-cell"><Bar value={p.sharpness} /> {Math.round(p.sharpness)}%</span>
          <span>Morale</span><span className="bar-cell"><Bar value={p.morale} /> {moraleLabel(p.morale)}</span>
          <span>Form</span><strong>{p.form.length ? p.form.map((r) => r.toFixed(1)).join(' · ') : '–'}</strong>
        </div>
      </Card>

      {p.contract && (
        <Card title="Contract">
          <div className="kv-grid">
            <span>Wage</span><strong>{formatMoney(p.contract.wage)}/wk</strong>
            <span>Expires</span><strong>June {p.contract.expires + 1}</strong>
            <span>Release clause</span><strong>{p.contract.releaseClause ? formatMoney(p.contract.releaseClause) : 'None'}</strong>
            <span>Appearance bonus</span><strong>{formatMoney(p.contract.appBonus)}</strong>
            <span>Goal bonus</span><strong>{formatMoney(p.contract.goalBonus)}</strong>
          </div>
        </Card>
      )}

      {groups.map((g) => (
        <Card key={g.name} title={g.name}>
          {g.attrs.map((k) => <AttrBar key={k} label={ATTR_LABELS[k]} value={p.attrs[k]} range={attrRange(state, p, k) ?? undefined} />)}
        </Card>
      ))}

      <Card title="Positions">
        <div className="pos-ratings">
          {POSITIONS.map((pos) => {
            const fam = familiarity(p, pos);
            return (
              <div key={pos} className={`pos-rating fam-${fam}`}>
                <Pos pos={pos} dim={fam === 'unfamiliar'} />
                {known >= 60 ? <Ovr value={Math.max(1, ratingAt(p, pos))} small /> : <span className="muted tiny-text">?</span>}
              </div>
            );
          })}
        </div>
        <p className="muted tiny-text">Bright = natural, outlined = comfortable, faded = out of position.</p>
      </Card>

      <Card title="This season">
        <div className="stat-grid">
          <div><b>{s.apps}</b><span>Starts</span></div>
          <div><b>{s.subApps}</b><span>Sub</span></div>
          <div><b>{s.goals}</b><span>Goals</span></div>
          <div><b>{s.assists}</b><span>Assists</span></div>
          <div><b>{avg}</b><span>Avg rating</span></div>
          <div><b>{s.motm}</b><span>MotM</span></div>
          <div><b>{s.yellows}/{s.reds}</b><span>Cards</span></div>
          {p.position === 'GK' && <div><b>{s.cleanSheets}</b><span>Clean sheets</span></div>}
        </div>
      </Card>

      {p.career.length > 0 && (
        <Card title="Career">
          <table className="table">
            <thead><tr><th>Season</th><th className="club">Club</th><th>Apps</th><th>Gls</th><th>Ast</th><th>Avg</th></tr></thead>
            <tbody>
              {[...p.career].reverse().map((c, i) => (
                <tr key={i}><td>{c.season}</td><td className="club">{c.clubName}</td><td className="num">{c.apps}</td><td className="num">{c.goals}</td><td className="num">{c.assists}</td><td className="num">{c.avgRating ? c.avgRating.toFixed(2) : '–'}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

export function moraleLabel(m: number) {
  if (m >= 85) return 'Superb';
  if (m >= 70) return 'Good';
  if (m >= 50) return 'Okay';
  if (m >= 30) return 'Poor';
  return 'Very poor';
}

/** Coaches' estimate of potential, shown as stars (exact number stays hidden). */
export function potentialStars(pot: number) {
  const stars = Math.max(0.5, Math.min(5, Math.round(((pot - 30) / 60) * 10) / 2));
  const full = Math.floor(stars);
  return '★'.repeat(full) + (stars % 1 ? '½' : '') + ` (${stars}/5)`;
}

export { ATTR_LABELS };

function TransferActions({ id }: { id: number }) {
  const state = useGame();
  const nav = useNav();
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmRelease, setConfirmRelease] = useState(false);
  const p = state.players[id];
  const t = ensureTransfers(state);
  const mine = p.clubId === state.userClubId;
  const commit = (m: string | null) => { setMsg(m); store.bump(); void store.save(); };
  if (p.youth && !mine) return null;
  if (mine && p.youth) {
    const w = windowStatus(state);
    return (
      <Card title="Youth team">
        <p className="small-text">Head of youth: {'★'.repeat(youthStars(state, p))}{'☆'.repeat(5 - youthStars(state, p))}{p.ystats ? ` · ${p.ystats.apps} youth games, ${p.ystats.goals} goals` : ''}</p>
        <div className="row-gap wrap">
          <button className="btn small primary" onClick={() => commit(promoteYouth(state, p.id) ?? 'He has joined the first-team squad.')}>Promote to first team</button>
          <button className="btn small" onClick={() => commit(loanOutYouth(state, p.id, new Rng(state), w.open) ?? 'He is off on loan.')}>Send on loan</button>
          <button className="btn small ghost" onClick={() => { const e = releaseYouth(state, p.id); commit(e); if (!e) nav.pop(); }}>Release</button>
        </div>
        {msg && <p className="small-text">{msg}</p>}
      </Card>
    );
  }
  if (mine && p.loan) {
    return (
      <Card title="On loan with us">
        <p className="small-text">From {state.clubs[p.loan.parentClubId].name} until the end of the season. We pay {Math.round(p.loan.wageShare * 100)}% of his wages.</p>
        <button className="btn small" onClick={() => { endLoan(state, p.id); commit('He has gone back to his parent club.'); nav.pop(); }}>Send him back early</button>
      </Card>
    );
  }
  if (mine) {
    const expiring = p.contract && p.contract.expires <= state.season;
    return (
      <Card title="Contract & transfer status" className={expiring ? 'warn-card' : ''}>
        {expiring && <p className="small-text">⚠ His contract runs out this summer: he'll leave for nothing unless we offer a new deal.</p>}
        <div className="row-gap wrap">
          <button className="btn small primary" onClick={() => nav.push({ type: 'deal', playerId: p.id })}>Offer new contract</button>
          {p.listed !== 'transfer' && <button className="btn small" onClick={() => { setListed(state, p.id, 'transfer'); commit('Transfer listed: clubs will start making offers.'); }}>Transfer list</button>}
          {p.listed !== 'loan' && <button className="btn small" onClick={() => { setListed(state, p.id, 'loan'); commit('Available for loan.'); }}>Offer for loan</button>}
          {p.listed && <button className="btn small" onClick={() => { setListed(state, p.id, undefined); commit('Taken off the list.'); }}>Unlist</button>}
          {!confirmRelease ? <button className="btn small ghost" onClick={() => setConfirmRelease(true)}>Release…</button>
            : <button className="btn small neg-btn" onClick={() => { const e = releasePlayer(state, p.id); setConfirmRelease(false); commit(e); if (!e) nav.pop(); }}>Release for {formatMoney(releaseCost(state, p))}?</button>}
        </div>
        {p.listed && <p className="muted tiny-text">{p.listed === 'transfer' ? 'Transfer listed' : 'Available for loan'}: offers appear in Transfers → Offers.</p>}
        {msg && <p className="small-text">{msg}</p>}
      </Card>
    );
  }
  const k = knowledgeOf(state, p);
  const short = t.shortlist.includes(p.id);
  const scouting = t.scouts.some((s) => s.playerId === p.id);
  const w = windowStatus(state);
  return (
    <Card title="Transfer">
      <div className="row-between small-text"><span>Scouting knowledge</span><span className="mini-bar wide"><i className={k >= 75 ? 'good' : k >= 45 ? 'ok' : 'warn'} style={{ width: `${k}%` }} /></span></div>
      {p.clubId !== null && k >= 60 && <div className="row-between small-text"><span>Asking price (estimate)</span><b>{formatMoney(askingPrice(state, p))}</b></div>}
      {p.contract && <div className="row-between small-text"><span>Contract</span><span>until June {p.contract.expires + 1}{p.contract.releaseClause ? ` · clause ${formatMoney(p.contract.releaseClause)}` : ''}</span></div>}
      <div className="row-gap wrap">
        <button className="btn small primary" onClick={() => nav.push({ type: 'deal', playerId: p.id })}>{p.clubId === null ? 'Offer contract' : 'Make an offer'}</button>
        <button className="btn small" onClick={() => { if (short) t.shortlist = t.shortlist.filter((x) => x !== p.id); else t.shortlist.push(p.id); commit(null); }}>{short ? '★ Shortlisted' : '☆ Shortlist'}</button>
        {k < 90 && <button className="btn small" disabled={scouting} onClick={() => commit(scoutPlayer(state, p.id) ?? 'A scout will watch him for a week.')}>{scouting ? 'Being scouted' : 'Scout him'}</button>}
      </div>
      {p.clubId !== null && !w.open && <p className="muted tiny-text">Window closed: {w.name.toLowerCase()} opens in {w.opensIn} days.</p>}
      {msg && <p className="small-text">{msg}</p>}
    </Card>
  );
}

function DevelopmentCard({ id }: { id: number }) {
  const state = useGame();
  const p = state.players[id];
  const start = p.ovrStart ?? p.ovr;
  const diff = Math.round((p.ovr - start) * 10) / 10;
  const a = age(state, p);
  const club = p.clubId !== null ? state.clubs[p.clubId] : null;
  const fx = club ? staffEffects(state, club.id) : null;
  const room = p.potential - p.ovr;
  const s = p.stats;
  const games = p.youth ? p.ystats?.apps ?? 0 : s.apps + s.subApps;
  let report: string;
  if (a >= 30) report = a >= 33 ? 'He is past his best and losing pace. Retirement may not be far away.' : 'He is starting to lose a little pace, but experience keeps him going.';
  else if (room <= 1) report = 'He has reached his ceiling: he will not get much better.';
  else if (p.personality === 'lazy') report = 'Talented, but he does not work hard enough in training.';
  else if (games < 5 && state.day > 120) report = 'He needs more games to keep improving.';
  else if (room > 12 && a <= 21) report = 'Plenty of room to grow. Regular football and good coaching will bring him on.';
  else report = 'He is still improving steadily.';
  return (
    <Card title="Development">
      <div className="kv-grid">
        <span>This season</span><strong className={`dev-change ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}`}>{diff > 0 ? '+' : ''}{diff.toFixed(1)} ({Math.round(start)} → {Math.round(p.ovr)})</strong>
        <span>Personality</span><strong className="cap">{p.personality}</strong>
        {fx && <><span>Coaching / training</span><strong>{fx.coaching} / level {club!.facilities.training}</strong></>}
      </div>
      <p className="small-text muted">Coach: “{report}”</p>
    </Card>
  );
}
