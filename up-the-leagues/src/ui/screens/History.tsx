import { TIER_NAMES } from '../../game/config';
import { seasonLabel } from '../../game/fixtures';
import { CUP_NAME } from '../../game/season';
import { Card, ClubLink, Empty } from '../components';
import { useNav } from '../nav';
import { useGame } from '../store';
import { useState } from 'react';
import { AwardsBlock } from './Awards';
import { ensureCareer } from '../../game/career';
import { ordinal } from '../../game/season';

export function HistoryScreen() {
  const state = useGame();
  const nav = useNav();
  const seasons = [...state.history].reverse();
  const [tab, setTab] = useState<'seasons' | 'awards' | 'career'>('seasons');
  const mostTitles = [...state.clubs].map((c) => ({ c, n: c.trophies.length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 10);
  return (
    <div className="screen">
      <div className="seg">
        <button className={tab === 'seasons' ? 'on' : ''} onClick={() => setTab('seasons')}>Seasons</button>
        <button className={tab === 'awards' ? 'on' : ''} onClick={() => setTab('awards')}>Awards</button>
        <button className={tab === 'career' ? 'on' : ''} onClick={() => setTab('career')}>My career</button>
      </div>
      {tab === 'awards' && <AwardsTab />}
      {tab === 'career' && <CareerTab />}
      {tab === 'seasons' && seasons.length === 0 && <Empty>History is written at the end of each season.</Empty>}
      {tab === 'seasons' && seasons.map((h) => (
        <Card key={h.season} title={seasonLabel(h.season)} right={<button className="link" onClick={() => nav.push({ type: 'seasonReview', season: h.season })}>Review ›</button>}>
          <div className="kv-grid">
            {h.champions.map((c) => (
              <span key={c.tier} style={{ display: 'contents' }}>
                <span>{TIER_NAMES[c.tier]}</span><strong><ClubLink state={state} id={c.clubId} size={16} /></strong>
              </span>
            ))}
            {h.cupWinner && <><span>{CUP_NAME}</span><strong><ClubLink state={state} id={h.cupWinner.clubId} size={16} /></strong></>}
          </div>
        </Card>
      ))}
      {tab === 'seasons' && mostTitles.length > 0 && (
        <Card title="Most trophies">
          {mostTitles.map(({ c, n }) => <div key={c.id} className="row-between"><ClubLink state={state} id={c.id} size={16} /><strong>{n}</strong></div>)}
        </Card>
      )}
    </div>
  );
}

function AwardsTab() {
  const state = useGame();
  const seasons = [...state.history].reverse().filter((h) => h.awards?.length);
  if (!seasons.length) return <Empty>Awards are handed out at the end of each season.</Empty>;
  return (
    <>
      {seasons.map((h) => (
        <Card key={h.season} title={seasonLabel(h.season)}>
          {h.awards!.map((a) => <AwardsBlock key={a.tier} a={a} userClubId={h.userClubId} />)}
        </Card>
      ))}
    </>
  );
}

function CareerTab() {
  const state = useGame();
  const c = ensureCareer(state);
  const g = c.games;
  return (
    <>
      <Card title={c.managerName}>
        <div className="kv-grid">
          <span>Clubs</span><strong>{c.clubs.map((x) => x.name).join(' → ')}</strong>
          <span>Games</span><strong>{g.p} (W{g.w} D{g.d} L{g.l})</strong>
          <span>Win rate</span><strong>{g.p ? Math.round((g.w / g.p) * 100) : 0}%</strong>
          <span>Unbeaten record</span><strong>{c.unbeaten.best} games</strong>
          {c.biggestWin && <><span>Biggest win</span><strong>{c.biggestWin.text}</strong></>}
        </div>
      </Card>
      <Card title="Season by season">
        {c.seasons.length === 0 && <p className="muted small-text">Your first season is under way.</p>}
        {[...c.seasons].reverse().map((s) => (
          <div key={s.season} className="row-between career-season">
            <span>{seasonLabel(s.season)} · {s.clubName}</span>
            <span>{ordinal(s.position)} {TIER_NAMES[s.tier]} {s.champion ? '🏆' : s.promoted ? '▲' : s.relegated ? '▼' : ''}</span>
          </div>
        ))}
      </Card>
      {c.trophies.length > 0 && (
        <Card title="Trophies">
          {c.trophies.map((t, i) => <div key={i}>🏆 {t.name} <span className="muted">{seasonLabel(t.season)} · {t.clubName}</span></div>)}
        </Card>
      )}
      {c.awards.length > 0 && (
        <Card title="Personal awards">
          {c.awards.map((a, i) => <div key={i} className="small-text">🏅 {a}</div>)}
        </Card>
      )}
    </>
  );
}
