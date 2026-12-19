import { useEffect, useRef, useState } from 'react';
import { TIER_NAMES, TIER_SHORT } from '../game/config';
import { formatMoney } from '../game/economy';
import {
  ALL_PARTS, advanceBuilds, grassrootsStadium, stadiumEffects, startBuild, type PartId, type Stadium,
} from '../game/stadium';
import type { Club } from '../game/types';
import type { StadiumView } from '../three/stadium';
import { StadiumBuilder } from '../ui/stadium/StadiumBuilder';

const KEY = 'utl.lab.stadium';
const CASH_KEY = 'utl.lab.cash';
const THEN_KEY = 'utl.lab.stadiumThen';
const START_CASH = 250_000;

function load(club: Club): Stadium {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Stadium | null;
    if (s && s.levels) {
      // parts added later default to level 0
      for (const p of ALL_PARTS) s.levels[p] ??= 0;
      return s;
    }
  } catch { /* fall through */ }
  return grassrootsStadium(club.name);
}

type Preset = 'grassroots' | 'lower' | 'big';
function preset(club: Club, kind: Preset): Stadium {
  const s = grassrootsStadium(club.name);
  if (kind === 'lower') {
    Object.assign(s.levels, { pitch: 2, north: 4, south: 3, east: 2, west: 1, floodlights: 1, carPark: 1, changing: 1, dugouts: 1, tunnel: 1, roofBadge: 1, food: 1, shop: 1, screen: 1, turnstiles: 1, ticketOffice: 1 });
  } else if (kind === 'big') {
    Object.assign(s.levels, {
      pitch: 4, north: 6, south: 5, east: 5, west: 5, corner_ne: 1, corner_nw: 1, corner_se: 1, corner_sw: 1, floodlights: 3, carPark: 2,
      changing: 2, dugouts: 2, tunnel: 1, directorsBox: 1, roofBadge: 1, shop: 2, food: 2, screen: 2, ticketOffice: 1, turnstiles: 1, offices: 1, trophyRoom: 1,
    });
    s.name = `${club.name.replace(/ FC$/, '')} Arena`;
  }
  return s;
}

export function StadiumLab({ club, badgeUrl }: { club: Club; badgeUrl: string }) {
  const [stadium, setStadium] = useState(() => load(club));
  const [version, setVersion] = useState(0);
  const [cash, setCash] = useState(() => Number(localStorage.getItem(CASH_KEY) ?? START_CASH));
  const [tier, setTier] = useState(4);
  const [matchday, setMatchday] = useState(false);
  const [crowdPct, setCrowdPct] = useState(85);
  const [ceremonies, setCeremonies] = useState<PartId[]>([]);
  const [then, setThen] = useState<string | null>(() => localStorage.getItem(THEN_KEY));
  const [now, setNow] = useState<string | null>(null);
  const view = useRef<StadiumView | null>(null);
  const bump = () => setVersion((v) => v + 1);

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(stadium)); }, [stadium, version]);
  useEffect(() => { localStorage.setItem(CASH_KEY, String(cash)); }, [cash]);

  const capacity = stadiumEffects(stadium).capacity;
  const attendance = matchday ? Math.round(capacity * crowdPct / 100) : null;

  const pass = (days: number) => {
    const done = advanceBuilds(stadium, days);
    bump();
    if (done.length) setCeremonies((q) => [...q, ...done.map((b) => b.part)]);
  };

  const photo = () => view.current?.snapshot() ?? null;

  // day-one photo of the muddy field, taken once
  const takeThen = (delay = 900) => setTimeout(() => {
    const url = photo();
    if (url) { localStorage.setItem(THEN_KEY, url); setThen(url); }
  }, delay);
  useEffect(() => {
    if (!then && stadium.log.length === 0 && stadium.builds.length === 0 && stadium.levels.north === 0) {
      const t = takeThen(1400);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const apply = (s: Stadium, resetThen = false) => {
    setStadium(s);
    setCeremonies([]);
    bump();
    setNow(null);
    if (resetThen) { localStorage.removeItem(THEN_KEY); setThen(null); takeThen(); }
  };

  return (
    <>
      <div className="card">
        <p className="small-text">
          Your club starts at a grassroots ground. Tap <b>🔧 Edit</b>, then tap the pitch, a side of the ground or a <b>+</b> marker to upgrade it.
          Use the test controls to skip time so the work finishes, and watch the opening ceremony.
        </p>
      </div>
      <StadiumBuilder
        stadium={stadium}
        version={version}
        tier={tier}
        balance={cash}
        ticketPrice={[38, 26, 18, 13, 9][tier]}
        attendance={attendance}
        view={{ primary: club.colors.primary, secondary: club.colors.secondary, badgeUrl, training: 2, academy: 2, trophies: 3 }}
        ceremonies={ceremonies}
        onCeremonyDone={() => setCeremonies((q) => q.slice(1))}
        onBuild={(part) => {
          const r = startBuild(stadium, part, tier, cash);
          if (!r.ok) return r.error;
          setCash((c) => c - r.cost);
          bump();
          return null;
        }}
        onRename={(n) => { stadium.name = n; bump(); }}
        onRenameStand={(side, n) => { stadium.standNames[side] = n; bump(); }}
        onView={(v) => { view.current = v; (window as unknown as { __stadium?: unknown }).__stadium = v; }}
      >
        <div className="card">
          <div className="card-head"><h3>Test controls</h3><span className="muted tiny-text">lab only</span></div>
          <div className="row-between small-text">
            <span>Club money: <b>{formatMoney(cash)}</b></span>
            <span className="bd-row">
              <button className="btn tiny" onClick={() => setCash((c) => c + 1_000_000)}>+£1m</button>
              <button className="btn tiny" onClick={() => setCash((c) => c + 25_000_000)}>+£25m</button>
            </span>
          </div>
          <div className="small-text muted" style={{ marginTop: 8 }}>League (for the rules and what you're allowed to build)</div>
          <div className="seg" style={{ marginTop: 4 }}>
            {TIER_SHORT.map((t, i) => <button key={t} className={tier === i ? 'on' : ''} title={TIER_NAMES[i]} onClick={() => setTier(i)}>{t}</button>)}
          </div>
          <div className="small-text muted" style={{ marginTop: 10 }}>Pass time (building work moves on)</div>
          <div className="bd-row" style={{ marginTop: 4 }}>
            <button className="btn small" onClick={() => pass(7)}>+7 days</button>
            <button className="btn small" onClick={() => pass(30)}>+30 days</button>
            <button className="btn small" disabled={!stadium.builds.length} onClick={() => pass(9999)}>Finish all work</button>
          </div>
          <div className="row-between" style={{ marginTop: 10 }}>
            <label className="chip"><input type="checkbox" checked={matchday} onChange={(e) => setMatchday(e.target.checked)} /> Match day (fans in)</label>
            {matchday && <input type="range" min={5} max={100} value={crowdPct} onChange={(e) => setCrowdPct(Number(e.target.value))} style={{ flex: 1, marginLeft: 10 }} />}
          </div>
          {matchday && <div className="tiny-text muted">Crowd: {attendance?.toLocaleString()} ({crowdPct}% full)</div>}
          <div className="small-text muted" style={{ marginTop: 10 }}>Jump to</div>
          <div className="bd-row" style={{ marginTop: 4 }}>
            <button className="btn small ghost" onClick={() => { apply(preset(club, 'grassroots'), true); setCash(START_CASH); }}>Reset to grassroots</button>
            <button className="btn small ghost" onClick={() => apply(preset(club, 'lower'))}>Lower-league ground</button>
            <button className="btn small ghost" onClick={() => { apply(preset(club, 'big')); setTier(0); }}>Top-flight stadium</button>
          </div>
        </div>
      </StadiumBuilder>
      <div className="card">
        <div className="card-head"><h3>Then and now</h3><span className="muted tiny-text">for the career-over screen</span></div>
        <div className="sb-thennow">
          <figure>{then ? <img src={then} alt="Day one" /> : <div className="ph" />}<figcaption>Day one</figcaption></figure>
          <figure>{now ? <img src={now} alt="Now" /> : <div className="ph" />}<figcaption>Now</figcaption></figure>
        </div>
        <button className="btn small" style={{ marginTop: 8 }} onClick={() => setNow(photo())}>📸 Take the “now” photo</button>
      </div>
    </>
  );
}
