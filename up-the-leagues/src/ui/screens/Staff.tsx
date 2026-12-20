import { useState } from 'react';
import { appearanceFromSeed } from '../../game/appearance';
import { formatMoney } from '../../game/economy';
import { addMoney } from '../../game/finance';
import { ROLE_INFO, STAFF_ROLES, STAFF_SLOTS, clubStaff, freeSlots, hireStaff, releaseStaff, releaseStaffCost, staffEffects, staffPool, willJoin, type StaffMember, type StaffRole } from '../../game/staff';
import { Card } from '../components';
import { Portrait } from '../fx/Characters';
import { store, useGame } from '../store';

export const staffSpec = (s: StaffMember) => ({ appearance: appearanceFromSeed(500000 + s.id), outfit: { kind: 'casual' as const } });

function Rating({ v }: { v: number }) {
  const cls = v >= 75 ? 'r-elite' : v >= 60 ? 'r-good' : v >= 45 ? 'r-ok' : v >= 30 ? 'r-poor' : 'r-bad';
  return <span className={`staff-rating ${cls}`}>{v}</span>;
}

export function StaffScreen() {
  const state = useGame();
  const [hiring, setHiring] = useState<StaffRole | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  const club = state.clubs[state.userClubId];
  const mine = clubStaff(state, club.id);
  const fx = staffEffects(state, club.id);
  const bill = mine.reduce((a, s) => a + s.wage, 0);
  const commit = (m: string | null) => { setMsg(m); store.bump(); void store.save(); };

  if (hiring) return <HireList role={hiring} onBack={(m) => { setHiring(null); setMsg(m); }} />;

  return (
    <div className="screen staff">
      <Card className="fin-head">
        <div className="row-between">
          <div><span className="muted tiny-text">Staff wages</span><br /><b>{formatMoney(bill)} a week</b></div>
          <div className="right"><span className="muted tiny-text">Coaching quality</span><br /><b>{fx.coaching}</b></div>
        </div>
        <p className="muted tiny-text">Staff are rated 1–100. Better staff cost more and want bigger clubs.</p>
      </Card>
      {msg && <div className="banner small-text" onClick={() => setMsg(null)}>{msg}</div>}
      {STAFF_ROLES.map((role) => {
        const list = mine.filter((s) => s.role === role).sort((a, b) => b.rating - a.rating);
        const free = STAFF_SLOTS[role] - list.length;
        return (
          <Card key={role} title={ROLE_INFO[role].plural} right={<span className="muted tiny-text">{list.length}/{STAFF_SLOTS[role]}</span>}>
            <p className="tiny-text muted">{ROLE_INFO[role].effect}</p>
            {list.map((s) => (
              <div key={s.id} className="staff-row">
                <Portrait spec={staffSpec(s)} size={44} />
                <div className="sr-name">
                  <strong>{s.first} {s.last}</strong>
                  <span className="muted tiny-text">{state.season - s.born}y · {formatMoney(s.wage)}/wk · until June {s.expires + 1}</span>
                </div>
                <Rating v={s.rating} />
                {confirm === s.id
                  ? <button className="btn tiny neg-btn" onClick={() => { commit(releaseStaff(state, s.id, (amt) => addMoney(state, club.id, 'out', 'staff', amt)) ?? `${s.first} ${s.last} has left the club.`); setConfirm(null); }}>Pay {formatMoney(releaseStaffCost(state, s))}?</button>
                  : <button className="btn tiny ghost" onClick={() => setConfirm(s.id)}>Release</button>}
              </div>
            ))}
            {free > 0 && <button className="btn small" onClick={() => setHiring(role)}>+ Hire {ROLE_INFO[role].label.toLowerCase()}{free > 1 ? ` (${free} spaces)` : ''}</button>}
          </Card>
        );
      })}
    </div>
  );
}

function HireList({ role, onBack }: { role: StaffRole; onBack: (msg: string | null) => void }) {
  const state = useGame();
  const [msg, setMsg] = useState<string | null>(null);
  const pool = staffPool(state, role).slice(0, 30);
  const club = state.clubs[state.userClubId];
  const space = freeSlots(state, club.id, role);
  return (
    <div className="screen staff">
      <div className="row-between pad">
        <button className="btn small" onClick={() => onBack(null)}>‹ Staff</button>
        <span className="muted small-text">{ROLE_INFO[role].plural}: {space} space{space === 1 ? '' : 's'}</span>
      </div>
      {msg && <div className="banner warn small-text" onClick={() => setMsg(null)}>{msg}</div>}
      <Card title={`Available: ${ROLE_INFO[role].plural.toLowerCase()}`}>
        <p className="tiny-text muted">They sign a two-year contract. Wages are paid weekly with the staff bill.</p>
        {pool.map((s) => {
          const j = willJoin(state, s, club.id);
          return (
            <div key={s.id} className={`staff-row ${j.ok ? '' : 'dim'}`}>
              <Portrait spec={staffSpec(s)} size={44} />
              <div className="sr-name">
                <strong>{s.first} {s.last}</strong>
                <span className="muted tiny-text">{state.season - s.born}y · {formatMoney(s.wage)}/wk{j.ok ? '' : ' · not interested'}</span>
              </div>
              <Rating v={s.rating} />
              <button className="btn tiny primary" disabled={!j.ok || space <= 0} onClick={() => {
                const e = hireStaff(state, s.id);
                store.bump(); void store.save();
                if (e) setMsg(e); else onBack(`${s.first} ${s.last} has joined as ${ROLE_INFO[role].label.toLowerCase()}.`);
              }}>Hire</button>
            </div>
          );
        })}
        {pool.length === 0 && <p className="empty">Nobody available right now. More staff look for work each summer.</p>}
      </Card>
    </div>
  );
}
