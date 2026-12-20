import { ask } from '../ask';
import { useEffect, useMemo, useRef, useState } from 'react';
import { appearanceFromSeed, managerAppearance } from '../../game/appearance';
import { careerSummary, hallOfFameEntry, type CareerSummary, type HallOfFameEntry } from '../../game/career';
import { TIER_NAMES } from '../../game/config';
import { formatMoney } from '../../game/economy';
import type { Club } from '../../game/types';
import { addHallOfFame, listHallOfFame, removeHallOfFame } from '../../storage/saves';
import { TrophyShelf, type TrophyKind } from '../../three/trophies';
import { Card } from '../components';
import { Crest } from '../Crest';
import { LiveCharacters, Portrait } from '../fx/Characters';
import { store, useGame } from '../store';

const asClub = (c: CareerSummary['lastClub']) => ({ name: c.name, colors: c.colors, crest: c.crest, customBadge: c.customBadge }) as unknown as Club;
const seasonLbl = (s: number) => `${s}/${String((s + 1) % 100).padStart(2, '0')}`;

function PositionChart({ s }: { s: CareerSummary }) {
  const pts = s.positions;
  if (pts.length < 1) return <p className="muted small-text">Not a single full season in charge.</p>;
  // overall rank in the pyramid: 1 = top of the Top Flight, 100 = bottom of the National Division
  const rank = (p: { tier: number; position: number }) => p.tier * 20 + p.position;
  const w = 320, h = 150, pad = 14, left = 92;
  const x = (i: number) => left + (pts.length === 1 ? (w - left - pad) / 2 : (i / (pts.length - 1)) * (w - left - pad));
  const y = (r: number) => pad + ((r - 1) / 99) * (h - 2 * pad);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="co-chart" role="img" aria-label="League position each season">
      {[0, 1, 2, 3, 4].map((t) => (
        <g key={t}>
          <rect x={left - 6} y={y(t * 20 + 1)} width={w - left - pad + 12} height={(h - 2 * pad) / 5} fill={t % 2 ? 'rgba(243,241,231,0.03)' : 'rgba(243,241,231,0.07)'} />
           <text x={left - 10} y={y(t * 20 + 1) + 14} fontSize="9" textAnchor="end" fill="rgba(243,241,231,0.45)">{TIER_NAMES[t]}</text>
        </g>
      ))}
      <polyline points={pts.map((p, i) => `${x(i)},${y(rank(p))}`).join(' ')} fill="none" stroke="#c6f432" strokeWidth="2.5" strokeLinejoin="round" className="co-line" />
      {pts.map((p, i) => <circle key={i} cx={x(i)} cy={y(rank(p))} r="4" fill="#c6f432" stroke="#0f4a2c" strokeWidth="2"><title>{seasonLbl(p.season)}: {p.position} in {TIER_NAMES[p.tier]}</title></circle>)}
    </svg>
  );
}

function Shelf({ kinds }: { kinds: TrophyKind[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ref.current || !kinds.length) return;
    const s = new TrophyShelf(ref.current, kinds);
    return () => s.dispose();
  }, [kinds.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!kinds.length) return <p className="muted center">The trophy cabinet stayed empty.</p>;
  return <canvas ref={ref} className="co-shelf" />;
}

export function CareerOverScreen() {
  const state = useGame();
  const s = useMemo(() => careerSummary(state, formatMoney), [state]);
  const [step, setStep] = useState(0);
  const [saved, setSaved] = useState(false);
  const kinds: TrophyKind[] = s.trophies.map((t) => (t.name.includes('Cup') ? 'cup' : t.name.includes('play-off') ? 'playoff' : 'league'));
  const steps = 6;
  const reason = state.careerOver?.reason;
  const heading = reason === 'bankrupt' ? 'Administration' : reason === 'retired' ? 'Retirement' : 'Career over';
  const next = () => setStep((x) => Math.min(steps - 1, x + 1));
  return (
    <div className="overlay career-over" onClick={step < steps - 1 ? next : undefined}>
      <div className="co-inner" key={step}>
        {step === 0 && (
          <div className="co-step">
            <div className="co-badge"><Crest club={asClub(s.lastClub)} size={96} /></div>
            <h1>{heading}</h1>
            <p>{s.reason}</p>
            <div className="co-big"><b>{s.seasonsInCharge}</b><span>season{s.seasonsInCharge === 1 ? '' : 's'} in charge</span></div>
            <div className="co-big"><b>{TIER_NAMES[s.highestTier]}</b><span>highest league reached</span></div>
            <p className="muted small-text">{s.clubs.join(' → ')}</p>
            <PositionChart s={s} />
          </div>
        )}
        {step === 1 && (
          <div className="co-step">
            <h2>Trophies</h2>
            <Shelf kinds={kinds} />
            {s.trophies.map((t, i) => <div key={i} className="co-line-item" style={{ animationDelay: `${i * 0.15}s` }}>🏆 {t.name} <span className="muted">({seasonLbl(t.season)}, {t.clubName})</span></div>)}
          </div>
        )}
        {step === 2 && (
          <div className="co-step">
            <h2>Records</h2>
            {s.records.map((r, i) => <div key={r.label} className="co-record" style={{ animationDelay: `${i * 0.2}s` }}><span className="muted">{r.label}</span><b>{r.value}</b></div>)}
          </div>
        )}
        {step === 3 && (
          <div className="co-step">
            <h2>The players</h2>
            <div className="co-people">
              {s.people.map((p, i) => (
                <div key={p.label} className="co-person" style={{ animationDelay: `${i * 0.15}s` }}>
                  <Portrait spec={{ appearance: appearanceFromSeed(p.seed), outfit: { kind: 'kit', primary: s.lastClub.colors.primary, secondary: s.lastClub.colors.secondary } }} size={64} />
                  <div><span className="muted tiny-text">{p.label}</span><br /><b>{p.name}</b><br /><span className="tiny-text">{p.detail}</span></div>
                </div>
              ))}
              {s.people.length === 0 && <p className="muted">No one stood out.</p>}
            </div>
          </div>
        )}
        {step === 4 && (
          <div className="co-step">
            <h2>By the numbers</h2>
            {s.totals.map((t, i) => <div key={t.label} className="co-record" style={{ animationDelay: `${i * 0.12}s` }}><span className="muted">{t.label}</span><b>{t.value}</b></div>)}
          </div>
        )}
        {step === 5 && (
          <div className="co-step" onClick={(e) => e.stopPropagation()}>
            <LiveCharacters specs={[{ appearance: managerAppearance(state.userManagerId), outfit: { kind: 'casual' }, mood: s.rating >= 50 ? 'happy' : 'neutral' }]} framing="bust" pose={s.rating >= 50 ? 'wave' : undefined} className="co-3d" />
            <div className="co-rating"><b>{s.rating}</b><span>manager rating</span></div>
            <h1 className="co-title">{s.title}</h1>
            <p className="muted">{s.managerName}</p>
            <div className="co-buttons">
              <button className="btn primary big" disabled={saved} onClick={async () => { await addHallOfFame(hallOfFameEntry(s)); setSaved(true); }}>{saved ? '✔ Saved to the Hall of Fame' : 'Save this career to the Hall of Fame'}</button>
              <button className="btn big" onClick={() => store.set(null, null)}>Start a new career</button>
            </div>
          </div>
        )}
        {step < steps - 1 && <p className="co-tap muted tiny-text">Tap to continue · {step + 1}/{steps}</p>}
      </div>
    </div>
  );
}

export function HallOfFame({ onBack }: { onBack: () => void }) {
  const [list, setList] = useState<HallOfFameEntry[] | null>(null);
  const refresh = () => { void listHallOfFame().then(setList); };
  useEffect(refresh, []);
  return (
    <div className="start hof">
      <div className="row-between"><button className="btn ghost small" onClick={onBack}>‹ Back</button><h2>Hall of Fame</h2><span /></div>
      {list === null && <p className="muted center">Loading…</p>}
      {list?.length === 0 && <p className="muted center">No careers saved yet. When a career ends, save it here.</p>}
      {list?.map((e, i) => (
        <Card key={e.id}>
          <div className="hof-row">
            <span className="hof-rank">{i + 1}</span>
            <Crest club={asClub(e.club)} size={40} />
            <div className="grow">
              <strong>{e.managerName}</strong> <span className="muted tiny-text">· {e.club.name}</span>
              <div className="tiny-text"><b className="accent">{e.title}</b> · {e.seasons} season{e.seasons === 1 ? '' : 's'} · {e.trophies} troph{e.trophies === 1 ? 'y' : 'ies'}</div>
              <div className="muted tiny-text">{e.best.join(' · ')}</div>
            </div>
            <div className="hof-rating"><b>{e.rating}</b></div>
          </div>
          <button className="link tiny-text" onClick={async () => { if (ask('Remove this career from the Hall of Fame?')) { await removeHallOfFame(e.id); refresh(); } }}>Remove</button>
        </Card>
      ))}
    </div>
  );
}
