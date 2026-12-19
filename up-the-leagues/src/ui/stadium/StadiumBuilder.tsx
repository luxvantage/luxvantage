import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { TIER_NAMES } from '../../game/config';
import { formatMoney } from '../../game/economy';
import {
  ALL_PARTS, COMPLIANCE_DEADLINE_DAYS, PART_INFO, buildFor, buildProgress, complianceIssues, isCorner, isSide, levelInfo,
  maxLevel, openingHappiness, partName, stadiumEffects, upgradeOption, type PartId, type SideId, type Stadium,
} from '../../game/stadium';
import { StadiumView, type StadiumViewOptions, type Weather } from '../../three/stadium';
import './stadium.css';

export interface StadiumBuilderProps {
  stadium: Stadium;
  /** bumps whenever the stadium object was changed in place */
  version: number;
  tier: number;
  balance: number;
  view: StadiumViewOptions;
  /** average ticket price, for the income estimate */
  ticketPrice: number;
  /** today's crowd, or null when there's no home game */
  attendance: number | null;
  onBuild: (part: PartId) => string | null;
  onRename: (name: string) => void;
  onRenameStand: (side: SideId, name: string) => void;
  /** finished upgrades waiting for their opening ceremony */
  ceremonies: PartId[];
  onCeremonyDone: () => void;
  /** a ticket price rise this season (%), which eats into the opening goodwill */
  priceRisePct?: number;
  children?: ReactNode;
  /** receives the 3D view once it exists (for snapshots) */
  onView?: (v: StadiumView | null) => void;
}

export function StadiumBuilder(p: StadiumBuilderProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<StadiumView | null>(null);
  const [weather, setWeather] = useState<Weather>('sunny');
  const [edit, setEdit] = useState(false);
  const [selected, setSelected] = useState<PartId | null>(null);
  const [flying, setFlying] = useState(false);
  const [banner, setBanner] = useState<{ title: string; sub: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const s = p.stadium;
  const fx = useMemo(() => stadiumEffects(s), [s, p.version]);
  const issues = useMemo(() => complianceIssues(s, p.tier), [s, p.version, p.tier]);
  const evening = s.levels.floodlights > 0;

  useEffect(() => {
    const v = new StadiumView(canvas.current!, p.view);
    view.current = v;
    v.onPick = (part) => { setSelected(part); v.select(part); setError(null); };
    p.onView?.(v);
    return () => { p.onView?.(null); v.dispose(); view.current = null; };
    // the view is created once; options changes (badge) need a remount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.view.badgeUrl, p.view.primary]);

  useEffect(() => { view.current?.setStadium(s); }, [s, p.version, p.view.badgeUrl]);
  useEffect(() => { view.current?.setWeather(weather); }, [weather]);
  useEffect(() => { if (weather === 'evening' && !evening) setWeather('sunny'); }, [evening, weather]);
  useEffect(() => { view.current?.setCrowd(p.attendance); }, [p.attendance, p.version]);
  useEffect(() => { view.current?.setEditMode(edit); if (!edit) setSelected(null); }, [edit]);

  // opening ceremonies, one at a time
  const playing = useRef(false);
  const latest = useRef(p);
  latest.current = p;
  const nextCeremony = p.ceremonies[0];
  useEffect(() => {
    const v = view.current;
    if (!v || playing.current || !nextCeremony) return;
    const cur = latest.current;
    const st = cur.stadium;
    playing.current = true;
    setEdit(false);
    const lvl = st.levels[nextCeremony];
    const happy = openingHappiness(nextCeremony, lvl, cur.priceRisePct ?? 0);
    setBanner({
      title: `${partName(st, nextCeremony)} now open`,
      sub: `${levelInfo(st, nextCeremony, lvl)?.name ?? ''} · fan happiness ${happy >= 0 ? '+' : ''}${happy}`,
    });
    // let the rebuilt scene render once before the camera moves
    setTimeout(() => {
      v.onAnimEnd = () => {
        v.onAnimEnd = undefined;
        playing.current = false;
        setBanner(null);
        latest.current.onCeremonyDone();
      };
      v.ceremony(nextCeremony);
    }, 120);
  }, [nextCeremony, p.ceremonies.length]);

  const opt = selected ? upgradeOption(s, selected, p.tier) : null;
  const build = selected ? buildFor(s, selected) : undefined;

  const doBuild = () => {
    if (!selected) return;
    const err = p.onBuild(selected);
    setError(err);
  };

  return (
    <div className="sb">
      <div className="sb-stage">
        <canvas ref={canvas} className="sb-canvas" />
        <div className="sb-top">
          <div className="sb-weather">
            <button className={weather === 'drizzle' ? 'on' : ''} onClick={() => setWeather('drizzle')} title="Grey drizzle">🌧</button>
            <button className={weather === 'sunny' ? 'on' : ''} onClick={() => setWeather('sunny')} title="Sunny afternoon">☀️</button>
            <button className={weather === 'evening' ? 'on' : ''} disabled={!evening} onClick={() => setWeather('evening')} title={evening ? 'Evening under the lights' : 'Build floodlights for evening games'}>🌙</button>
          </div>
          <div className="sb-actions">
            <button className={`btn small ${edit ? 'primary' : ''}`} onClick={() => setEdit((e) => !e)}>{edit ? '✓ Done' : '🔧 Edit'}</button>
            <button className="btn small" onClick={() => {
              if (flying) { view.current?.stopAnimation(); return; }
              const v = view.current;
              if (!v) return;
              setFlying(true);
              v.onAnimEnd = () => { v.onAnimEnd = undefined; setFlying(false); };
              v.flyover();
            }}>{flying ? '■ Stop' : '🎥 Flyover'}</button>
          </div>
        </div>
        {edit && !selected && <div className="sb-hint">Tap any part of the ground to upgrade it</div>}
        {!edit && !banner && !flying && <div className="sb-hint dim">Drag to rotate · pinch to zoom · two fingers to move</div>}
        {flying && <div className="sb-hint dim">Tap the ground to stop the tour</div>}
        {banner && (
          <div className="sb-banner" onClick={() => view.current?.stopAnimation()}>
            <span className="sb-ribbon">✂ GRAND OPENING</span>
            <strong>{banner.title}</strong>
            <span>{banner.sub}</span>
            <small>Tap to skip</small>
          </div>
        )}
        {p.attendance !== null && !banner && (
          <div className="sb-crowd">👥 {p.attendance.toLocaleString()} / {fx.capacity.toLocaleString()}</div>
        )}
      </div>

      {edit && selected && opt && (
        <div className="card sb-sheet">
          <div className="row-between">
            <div>
              <div className="muted tiny-text">{PART_INFO[selected].group}</div>
              <h3 className="sb-part">{partName(s, selected)}</h3>
            </div>
            <button className="btn tiny ghost" onClick={() => { setSelected(null); view.current?.select(null); }}>✕</button>
          </div>
          {isSide(selected) && (
            <NameEditor value={s.standNames[selected]} label="Stand name" onSave={(n) => p.onRenameStand(selected, n)} />
          )}
          <Ladder s={s} part={selected} />
          {build ? (
            <div className="sb-progress">
              <div className="row-between small-text"><span>🏗 Building: {levelInfo(s, selected, build.level)?.name}</span><span>{build.daysLeft} days left</span></div>
              <div className="sb-bar"><i style={{ width: `${Math.round(buildProgress(build) * 100)}%` }} /></div>
              {(isSide(selected) || isCorner(selected)) && <div className="muted tiny-text">Part of this side is closed during the work (capacity reduced).</div>}
            </div>
          ) : opt.to ? (
            <div className="sb-next">
              <div className="sb-next-title">Next: <b>{opt.to.name}</b></div>
              <p className="small-text muted">{opt.to.effect}</p>
              <div className="sb-stats">
                <Stat label="Cost" value={formatMoney(opt.to.cost)} warn={opt.to.cost > p.balance} />
                <Stat label="Build time" value={`${opt.to.days} days`} />
                {opt.capacityGain !== 0 && <Stat label="Capacity" value={`+${opt.capacityGain.toLocaleString()}`} good />}
                {opt.incomeGain > 0 && <Stat label="Income / home game" value={`+${formatMoney(opt.incomeGain)}`} good />}
                <Stat label="Upkeep / week" value={`+${formatMoney(opt.upkeepGain)}`} />
              </div>
              {opt.locked ? <div className="sb-lock">🔒 {opt.locked}</div> : (
                <button className="btn primary big" disabled={opt.to.cost > p.balance} onClick={doBuild}>
                  Build for {formatMoney(opt.to.cost)}
                </button>
              )}
              {error && <div className="sb-lock">{error}</div>}
            </div>
          ) : <p className="small-text muted">Fully upgraded. 🏆</p>}
        </div>
      )}

      {edit && <PartList s={s} tier={p.tier} onPick={(part) => { setSelected(part); view.current?.select(part); view.current?.focus(part); }} />}

      {s.builds.length > 0 && (
        <div className="card">
          <div className="card-head"><h3>Building work</h3><span className="muted tiny-text">{s.builds.length}/3 crews busy</span></div>
          {s.builds.map((b) => (
            <div key={b.part} className="sb-progress">
              <div className="row-between small-text"><span>{partName(s, b.part)} → {levelInfo(s, b.part, b.level)?.name}</span><span>{b.daysLeft}d</span></div>
              <div className="sb-bar"><i style={{ width: `${Math.round(buildProgress(b) * 100)}%` }} /></div>
            </div>
          ))}
        </div>
      )}

      {p.children}

      <div className="card">
        <div className="card-head"><h3>{s.name}</h3></div>
        <NameEditor value={s.name} label="Stadium name" onSave={p.onRename} />
        <div className="sb-stats" style={{ marginTop: 10 }}>
          <Stat label="Capacity" value={fx.capacity.toLocaleString()} />
          <Stat label="Seated" value={fx.seated.toLocaleString()} />
          <Stat label="Full-house gate" value={formatMoney(Math.round(fx.capacity * p.ticketPrice * fx.gateMult))} />
          <Stat label="Extra spend / fan" value={`£${fx.spendPerFan.toFixed(2)}`} />
          <Stat label="Other match income" value={formatMoney(fx.perMatchIncome)} />
          <Stat label="Upkeep / week" value={formatMoney(fx.upkeepWeekly)} />
          <Stat label="Injury risk" value={`${fx.injuryMod > 1 ? '+' : ''}${Math.round((fx.injuryMod - 1) * 100)}%`} warn={fx.injuryMod > 1} good={fx.injuryMod < 1} />
          <Stat label="Passing" value={`${fx.passingMod >= 0 ? '+' : ''}${Math.round(fx.passingMod * 100)}%`} warn={fx.passingMod < 0} good={fx.passingMod > 0} />
          <Stat label="Player morale" value={`+${fx.moraleBonus}`} />
          <Stat label="Attendance" value={`+${Math.round((fx.attendanceMult - 1) * 100)}%`} />
          <Stat label="Evening games" value={fx.eveningGames ? 'Yes' : 'No'} />
          <Stat label="TV ready" value={fx.tvReady ? 'Yes' : 'No'} />
        </div>
        <div className="sb-appeal"><span className="small-text">Ground appeal</span><div className="sb-bar"><i style={{ width: `${fx.appeal}%` }} /></div><b>{fx.appeal}</b></div>
      </div>

      <div className={`card ${issues.length ? 'sb-warn' : ''}`}>
        <div className="card-head"><h3>{TIER_NAMES[p.tier]} ground rules</h3></div>
        {issues.length === 0 ? <p className="small-text">✅ Your ground meets the league's rules.</p> : (
          <>
            <p className="small-text"><b>Board warning:</b> fix these within {COMPLIANCE_DEADLINE_DAYS} days of promotion or face a points deduction.</p>
            <ul className="sb-issues">{issues.map((i) => <li key={i}>{i}</li>)}</ul>
          </>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, good, warn }: { label: string; value: string; good?: boolean; warn?: boolean }) {
  return <div className={`sb-stat ${good ? 'good' : ''} ${warn ? 'warn' : ''}`}><span>{label}</span><b>{value}</b></div>;
}

function NameEditor({ value, label, onSave }: { value: string; label: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <div className="sb-name">
      <input aria-label={label} value={v} maxLength={32} onChange={(e) => setV(e.target.value)} />
      <button className="btn small" disabled={!v.trim() || v.trim() === value} onClick={() => onSave(v.trim())}>Rename</button>
    </div>
  );
}

function Ladder({ s, part }: { s: Stadium; part: PartId }) {
  const max = maxLevel(part);
  const cur = s.levels[part];
  const items = [];
  for (let l = 0; l <= max; l++) {
    const info = levelInfo(s, part, l);
    items.push(
      <div key={l} className={`sb-step ${l <= cur ? 'done' : ''} ${l === cur ? 'cur' : ''}`}>
        <i>{l < cur ? '✓' : l === cur ? '●' : ''}</i>
        <span>{info?.name ?? (isCorner(part) ? 'Filled-in corner' : '—')}</span>
        {l > cur && info && <small>{formatMoney(info.cost)}{info.minTier !== undefined ? ` · ${TIER_NAMES[info.minTier]}+` : ''}</small>}
      </div>,
    );
  }
  return <div className="sb-ladder">{items}</div>;
}

function PartList({ s, tier, onPick }: { s: Stadium; tier: number; onPick: (p: PartId) => void }) {
  const groups = new Map<string, PartId[]>();
  for (const part of ALL_PARTS) {
    const g = PART_INFO[part].group;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(part);
  }
  return (
    <div className="card">
      <div className="card-head"><h3>All parts of the ground</h3></div>
      {[...groups].map(([g, parts]) => (
        <div key={g} className="sb-group">
          <div className="muted tiny-text">{g}</div>
          <div className="sb-chips">
            {parts.map((part) => {
              const o = upgradeOption(s, part, tier);
              const busy = !!buildFor(s, part);
              return (
                <button key={part} className={`sb-chip ${busy ? 'busy' : o.locked && o.to ? 'locked' : ''}`} onClick={() => onPick(part)}>
                  {busy ? '🏗 ' : o.locked && o.to ? '🔒 ' : ''}{partName(s, part)}
                  <small>{levelInfo(s, part, s.levels[part])?.name ?? 'Open corner'}</small>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
