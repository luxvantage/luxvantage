import { formatMoney } from '../../game/economy';
import { ATTR_GROUPS, ATTR_LABELS, GK_GROUP, familiarity, ratingAt } from '../../game/ratings';
import { POSITIONS } from '../../game/types';
import { AttrBar, Bar, Card, ClubLink, Ovr, Pos, age } from '../components';
import { useGame } from '../store';

export function PlayerScreen({ id }: { id: number }) {
  const state = useGame();
  const p = state.players[id];
  if (!p) return <div className="screen"><p className="empty">This player has retired.</p></div>;
  const groups = p.position === 'GK' ? [GK_GROUP, ...ATTR_GROUPS] : ATTR_GROUPS;
  const s = p.stats;
  const avg = s.rated ? (s.ratingSum / s.rated).toFixed(2) : '–';
  const isUser = p.clubId === state.userClubId;
  return (
    <div className="screen player">
      <div className="player-head">
        <div className="ph-num">{p.squadNumber || '–'}</div>
        <div className="ph-main">
          <h2>{p.first} {p.last}</h2>
          <div className="ph-sub">
            <Pos pos={p.position} /> {p.secondary.map((x) => <Pos key={x} pos={x} dim />)}
            <span>{age(state, p)} years</span>
          </div>
          <div className="ph-club">{p.clubId !== null ? <ClubLink state={state} id={p.clubId} size={18} /> : <span className="muted">Free agent</span>}{p.youth && <span className="tag">Youth</span>}</div>
        </div>
        <Ovr value={p.ovr} />
      </div>

      {p.injury && <div className="banner bad">✚ Injured: {p.injury.name} – about {Math.ceil(p.injury.days / 7)} week(s)</div>}
      {p.suspension > 0 && <div className="banner warn">Suspended for {p.suspension} match(es)</div>}

      <Card title="Profile">
        <div className="kv-grid">
          <span>Value</span><strong>{formatMoney(p.value)}</strong>
          <span>Personality</span><strong className="cap">{p.personality}</strong>
          <span>Potential</span><strong>{isUser ? potentialStars(p.potential) : 'Unknown'}</strong>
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
          {g.attrs.map((k) => <AttrBar key={k} label={ATTR_LABELS[k]} value={p.attrs[k]} />)}
        </Card>
      ))}

      <Card title="Positions">
        <div className="pos-ratings">
          {POSITIONS.map((pos) => {
            const fam = familiarity(p, pos);
            return (
              <div key={pos} className={`pos-rating fam-${fam}`}>
                <Pos pos={pos} dim={fam === 'unfamiliar'} />
                <Ovr value={Math.max(1, ratingAt(p, pos))} small />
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
