import { useMemo, useState } from 'react';
import { formatMoney } from '../../game/economy';
import {
  FACILITY_INFO, MAX_FACILITY, buildGroundPart, canUpgradeFacility, estimateCrowd, expansionOptions, facilityCost, facilityDays,
  facilityLevelUpkeep, fin, groundStats, startExpansion, upgradeFacility,
} from '../../game/finance';
import type { Facilities } from '../../game/types';
import { Card } from '../components';
import { crestDataUrl } from '../crestImage';
import { useNav } from '../nav';
import { StadiumBuilder } from '../stadium/StadiumBuilder';
import { store, useGame } from '../store';
import './finances.css';

const ORDER: (keyof Facilities)[] = ['training', 'academy', 'youthRecruitment', 'medical', 'stadium'];

export function FacilitiesScreen() {
  const state = useGame();
  const nav = useNav();
  const club = state.clubs[state.userClubId];
  const f = fin(state, club.id);
  const [confirm, setConfirm] = useState<keyof Facilities | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const keys = ORDER.filter((k) => !(k === 'stadium' && club.ground));
  return (
    <div className="screen facilities">
      <Card className="fin-head">
        <div className="row-between">
          <div><span className="muted tiny-text">Balance</span><br /><b>{formatMoney(club.balance)}</b></div>
          <button className="btn" onClick={() => nav.push({ type: 'stadium' })}>🏟 {club.ground ? 'Stadium builder' : 'Stadium'}</button>
        </div>
        <p className="muted tiny-text">Two projects can run at once. Higher levels cost more to build and to run each week.</p>
      </Card>
      {msg && <div className="banner warn small-text" onClick={() => setMsg(null)}>{msg}</div>}
      {keys.map((k) => {
        const lvl = club.facilities[k];
        const build = f.builds.find((b) => b.facility === k);
        const err = canUpgradeFacility(state, club.id, k);
        const next = lvl + 1;
        return (
          <Card key={k} title={FACILITY_INFO[k].label} right={<b className="small-text">Level {lvl}</b>}>
            <div className="fac-levels" aria-label={`Level ${lvl} of ${MAX_FACILITY}`}>
              {Array.from({ length: MAX_FACILITY }, (_, i) => <i key={i} className={i < lvl ? 'on' : build && i === lvl ? 'building' : ''} />)}
            </div>
            <p className="small-text">{FACILITY_INFO[k].effect}</p>
            {k !== 'stadium' && <p className="muted tiny-text">Upkeep {formatMoney(facilityLevelUpkeep(lvl))} a week</p>}
            {build ? (
              <>
                <div className="progress"><i style={{ width: `${(1 - build.daysLeft / build.days) * 100}%` }} /></div>
                <span className="muted tiny-text">Level {build.level} ready in {build.daysLeft} days</span>
              </>
            ) : lvl >= MAX_FACILITY ? <span className="muted tiny-text">Top level.</span> : confirm === k ? (
              <div className="row-gap wrap">
                <button className="btn small primary" onClick={() => { setMsg(upgradeFacility(state, club.id, k)); setConfirm(null); store.bump(); void store.save(); }}>Pay {formatMoney(facilityCost(next))}</button>
                <button className="btn small" onClick={() => setConfirm(null)}>Cancel</button>
              </div>
            ) : (
              <div className="row-between">
                <span className="tiny-text muted">Level {next}: {formatMoney(facilityCost(next))} · {facilityDays(next)} days{k !== 'stadium' ? ` · upkeep ${formatMoney(facilityLevelUpkeep(next))}/wk` : ''}</span>
                <button className="btn small" disabled={!!err && err !== 'Not enough money.'} onClick={() => (err ? setMsg(err) : setConfirm(k))}>Upgrade</button>
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}

export function StadiumScreen() {
  const state = useGame();
  const club = state.clubs[state.userClubId];
  const f = fin(state, club.id);
  const [msg, setMsg] = useState<string | null>(null);
  const viewOpts = useMemo(() => ({
    primary: club.colors.primary, secondary: club.colors.secondary, badgeUrl: club.customBadge ?? crestDataUrl(club, 256),
    training: club.facilities.training, academy: club.facilities.academy, trophies: club.trophies.length,
  }), [club, club.customBadge]);
  const g = groundStats(club);

  if (club.ground) {
    const est = estimateCrowd(state, club, null, 'league');
    const rise = Math.max(0, (f.ticketPrice / f.priceAtStart - 1) * 100);
    return (
      <div className="screen stadium-screen">
        <StadiumBuilder
          stadium={club.ground}
          version={store.version}
          tier={club.tier}
          balance={club.balance}
          ticketPrice={f.ticketPrice}
          attendance={est.attendance}
          view={viewOpts}
          ceremonies={f.ceremonies ?? []}
          onCeremonyDone={() => { f.ceremonies = (f.ceremonies ?? []).slice(1); store.bump(); }}
          priceRisePct={rise}
          onBuild={(part) => { const e = buildGroundPart(state, part); store.bump(); if (!e) void store.save(); return e; }}
          onRename={(n) => { club.ground!.name = n; club.stadium.name = n; store.bump(); }}
          onRenameStand={(side, n) => { club.ground!.standNames[side] = n; store.bump(); }}
        >
          <p className="muted tiny-text center">Building costs come out of the club balance ({formatMoney(club.balance)}). Ground upkeep is {formatMoney(g.upkeepWeekly)} a week.</p>
        </StadiumBuilder>
      </div>
    );
  }

  const opts = expansionOptions(club);
  const exp = f.expansion;
  return (
    <div className="screen">
      <Card title={club.stadium.name}>
        <div className="kv-grid">
          <span>Capacity</span><strong>{club.stadium.capacity.toLocaleString()}</strong>
          <span>Average crowd last season</span><strong>{f.lastAvgCrowd ? f.lastAvgCrowd.toLocaleString() : '–'}</strong>
          <span>Upkeep</span><strong>{formatMoney(g.upkeepWeekly)} a week</strong>
        </div>
      </Card>
      <Card title="Add seats">
        {exp ? (
          <>
            <p className="small-text">{exp.seats.toLocaleString()} new seats are being built.</p>
            <div className="progress"><i style={{ width: `${(1 - exp.daysLeft / exp.days) * 100}%` }} /></div>
            <span className="muted tiny-text">Opens in {exp.daysLeft} days</span>
          </>
        ) : opts.map((o, i) => (
          <div key={i} className="row-between loan-opt">
            <span className="small-text"><b>{o.label}</b><br /><span className="muted">+{o.seats.toLocaleString()} seats · {formatMoney(o.cost)} · {o.days} days</span></span>
            <button className="btn small" onClick={() => { setMsg(startExpansion(state, club.id, i)); store.bump(); void store.save(); }}>Build</button>
          </div>
        ))}
        {msg && <p className="neg small-text">{msg}</p>}
        <p className="muted tiny-text">Only worth it if the ground is often full: check the crowds in Finances → Tickets.</p>
      </Card>
    </div>
  );
}
