// Backroom staff: assistant, coaches, scouts, physio and head of youth development.
// Each is rated 1-100 and paid a weekly wage. Ratings feed development, scouting,
// injuries and the youth intake.

import { TIER_COUNT } from './config';
import { formatMoney } from './economy';
import { addMessage } from './inbox';
import { personName } from './names';
import { Rng, clamp } from './rng';
import type { Club, GameState } from './types';

export type StaffRole = 'assistant' | 'coach' | 'scout' | 'physio' | 'youth';
export const STAFF_ROLES: StaffRole[] = ['assistant', 'coach', 'scout', 'physio', 'youth'];

export interface StaffMember {
  id: number;
  first: string;
  last: string;
  role: StaffRole;
  rating: number; // 1-100
  wage: number; // per week
  born: number;
  clubId: number | null;
  /** contract runs to the end of this season (season start year) */
  expires: number;
}

export const STAFF_SLOTS: Record<StaffRole, number> = { assistant: 1, coach: 3, scout: 2, physio: 1, youth: 1 };

export const ROLE_INFO: Record<StaffRole, { label: string; plural: string; effect: string }> = {
  assistant: { label: 'Assistant manager', plural: 'Assistant manager', effect: 'Helps with training, picks the team when you are away and runs the youth team.' },
  coach: { label: 'Coach', plural: 'Coaches', effect: 'Better coaches make players improve faster. Three coaches cover everything.' },
  scout: { label: 'Scout', plural: 'Scouts', effect: 'Scouting reports come back faster and are more accurate.' },
  physio: { label: 'Physio', plural: 'Physio', effect: 'Injured players recover sooner and get fit again faster.' },
  youth: { label: 'Head of youth development', plural: 'Head of youth development', effect: 'Brings in better youngsters at the spring intake.' },
};

/** typical staff rating per tier (top first) */
const TIER_STAFF = [78, 64, 50, 38, 26];
/** coaches / scouts a club of each tier usually employs */
const TIER_COACHES = [3, 3, 2, 2, 1];
const TIER_SCOUTS = [2, 2, 1, 1, 1];

export function staffWage(rating: number): number {
  const w = 30 * Math.pow(1.06, rating);
  return w < 1000 ? Math.round(w / 5) * 5 : Math.round(w / 50) * 50;
}

export function ensureStaff(state: GameState): Record<number, StaffMember> {
  if (state.staff) return state.staff;
  state.staff = {};
  state.nextIds.staff ??= 1;
  const rng = new Rng(state);
  for (const club of state.clubs) staffClub(state, rng, club);
  refreshStaffPool(state, rng);
  return state.staff;
}

function newStaff(state: GameState, rng: Rng, role: StaffRole, rating: number, clubId: number | null): StaffMember {
  const id = state.nextIds.staff ?? 1;
  state.nextIds.staff = id + 1;
  const r = Math.round(clamp(rating, 5, 97));
  const m: StaffMember = {
    ...personName(rng), id, role, rating: r, wage: staffWage(r),
    born: state.season - rng.int(32, 64), clubId, expires: state.season + rng.int(0, 2),
  };
  state.staff![id] = m;
  return m;
}

function staffClub(state: GameState, rng: Rng, club: Club) {
  const base = TIER_STAFF[club.tier] + (club.reputation - 50) * 0.15;
  const want: Record<StaffRole, number> = { assistant: 1, coach: TIER_COACHES[club.tier], scout: TIER_SCOUTS[club.tier], physio: 1, youth: 1 };
  for (const role of STAFF_ROLES) for (let i = 0; i < want[role]; i++) newStaff(state, rng, role, base + rng.normal(0, 7), club.id);
}

/** Unemployed staff, refreshed every summer. */
export function refreshStaffPool(state: GameState, rng: Rng) {
  const staff = state.staff!;
  const pool = Object.values(staff).filter((s) => s.clubId === null);
  // old or long-unemployed staff drift away
  for (const s of pool) if (state.season - s.born > 66 || rng.chance(0.3)) delete staff[s.id];
  let count = Object.values(staff).filter((s) => s.clubId === null).length;
  while (count < 70) {
    const role = rng.weighted(STAFF_ROLES, [2, 4, 3, 2, 2]);
    const tier = rng.weighted([0, 1, 2, 3, 4], [1, 2, 3, 3, 3]);
    newStaff(state, rng, role, TIER_STAFF[tier] + rng.normal(0, 9), null);
    count++;
  }
}

export function clubStaff(state: GameState, clubId: number): StaffMember[] {
  return Object.values(ensureStaff(state)).filter((s) => s.clubId === clubId);
}

export function staffPool(state: GameState, role?: StaffRole): StaffMember[] {
  return Object.values(ensureStaff(state)).filter((s) => s.clubId === null && (!role || s.role === role)).sort((a, b) => b.rating - a.rating);
}

function best(list: StaffMember[], role: StaffRole): number {
  return list.filter((s) => s.role === role).reduce((m, s) => Math.max(m, s.rating), 0);
}

export interface StaffEffects {
  /** 1-100 coaching quality used for development */
  coaching: number;
  scouting: number;
  physio: number;
  youth: number;
  assistant: number;
}

const effectCache = new WeakMap<GameState, { key: string; map: Map<number, StaffEffects> }>();

function computeEffects(list: StaffMember[]): StaffEffects {
  const coaches = list.filter((s) => s.role === 'coach').map((s) => s.rating).sort((a, b) => b - a).slice(0, 3);
  while (coaches.length < 3) coaches.push(8);
  const assistant = best(list, 'assistant');
  return {
    coaching: Math.round((coaches[0] + coaches[1] + coaches[2]) / 3 * 0.8 + (assistant || 10) * 0.2),
    scouting: best(list, 'scout') || 10,
    physio: best(list, 'physio') || 10,
    youth: best(list, 'youth') || 10,
    assistant: assistant || 10,
  };
}

/** Staff quality for a club. Empty slots count as very poor. */
export function staffEffects(state: GameState, clubId: number): StaffEffects {
  const staff = ensureStaff(state);
  const key = `${state.season}:${state.day}`;
  let cache = effectCache.get(state);
  if (!cache || cache.key !== key) {
    const byClub = new Map<number, StaffMember[]>();
    for (const id in staff) {
      const s = staff[id];
      if (s.clubId === null) continue;
      (byClub.get(s.clubId) ?? byClub.set(s.clubId, []).get(s.clubId)!).push(s);
    }
    const map = new Map<number, StaffEffects>();
    for (const c of state.clubs) map.set(c.id, computeEffects(byClub.get(c.id) ?? []));
    cache = { key, map };
    effectCache.set(state, cache);
  }
  return cache.map.get(clubId) ?? computeEffects([]);
}

export function invalidateStaff(state: GameState) { effectCache.delete(state); }

export function staffWageBill(state: GameState, clubId: number): number {
  return clubStaff(state, clubId).reduce((a, s) => a + s.wage, 0);
}

/** Would this person join the club? */
export function willJoin(state: GameState, s: StaffMember, clubId: number): { ok: boolean; reason?: string } {
  const club = state.clubs[clubId];
  const ceiling = TIER_STAFF[club.tier] + 18 + (club.reputation - 50) * 0.2;
  if (s.rating > ceiling) return { ok: false, reason: `${s.first} ${s.last} thinks the job is too small for him.` };
  return { ok: true };
}

export function freeSlots(state: GameState, clubId: number, role: StaffRole): number {
  return STAFF_SLOTS[role] - clubStaff(state, clubId).filter((s) => s.role === role).length;
}

export function hireStaff(state: GameState, staffId: number, clubId = state.userClubId): string | null {
  const s = ensureStaff(state)[staffId];
  if (!s || s.clubId !== null) return 'He is not available.';
  if (freeSlots(state, clubId, s.role) <= 0) return `No room: release one of your ${ROLE_INFO[s.role].plural.toLowerCase()} first.`;
  const j = willJoin(state, s, clubId);
  if (!j.ok) return j.reason!;
  s.clubId = clubId;
  s.expires = state.season + 2;
  invalidateStaff(state);
  if (clubId === state.userClubId) addMessage(state, { from: 'Club Secretary', category: 'staff', subject: `${s.first} ${s.last} joins the staff`, body: `${s.first} ${s.last} (${ROLE_INFO[s.role].label}, rated ${s.rating}) has signed a contract until the end of the ${state.season + 2}/${String(state.season + 3).slice(2)} season on ${formatMoney(s.wage)} a week.` });
  return null;
}

/** Pay-off for ending a contract early: up to half a year's wages. */
export function releaseStaffCost(state: GameState, s: StaffMember): number {
  const weeksLeft = Math.max(4, (s.expires - state.season) * 52 + 26);
  return Math.round(s.wage * Math.min(26, weeksLeft));
}

export function releaseStaff(state: GameState, staffId: number, pay: (amount: number) => void): string | null {
  const s = ensureStaff(state)[staffId];
  if (!s || s.clubId !== state.userClubId) return 'He does not work for us.';
  pay(releaseStaffCost(state, s));
  s.clubId = null;
  invalidateStaff(state);
  return null;
}

/** Summer: contracts run out, AI clubs fill their gaps, the pool refreshes, the user's staff renew. */
export function seasonEndStaff(state: GameState, rng: Rng) {
  const staff = ensureStaff(state);
  for (const s of Object.values(staff)) {
    if (s.clubId === null) continue;
    const age = state.season - s.born;
    if (age >= 67) {
      if (s.clubId === state.userClubId) addMessage(state, { from: 'Club Secretary', category: 'staff', subject: `${s.first} ${s.last} retires`, body: `Our ${ROLE_INFO[s.role].label.toLowerCase()} ${s.first} ${s.last} has retired. Find a replacement on the Staff screen.` });
      delete staff[s.id];
      continue;
    }
    // a small drift in ability each year
    s.rating = Math.round(clamp(s.rating + (age < 45 ? rng.normal(1, 2) : rng.normal(-0.5, 2)), 5, 97));
    if (s.expires > state.season) continue;
    if (s.clubId === state.userClubId) {
      s.expires = state.season + 2;
      s.wage = Math.max(s.wage, Math.round(staffWage(s.rating) * 1.05));
      addMessage(state, { from: 'Club Secretary', category: 'staff', subject: `${s.first} ${s.last} signs a new deal`, body: `${s.first} ${s.last} has renewed for two more seasons on ${formatMoney(s.wage)} a week. You can let him go from the Staff screen.` });
    } else if (rng.chance(0.65)) {
      s.expires = state.season + rng.int(1, 3);
      s.wage = staffWage(s.rating);
    } else {
      s.clubId = null;
    }
  }
  refreshStaffPool(state, rng);
  // AI clubs fill empty roles from the pool
  for (const club of state.clubs) {
    if (club.id === state.userClubId) continue;
    const want: Record<StaffRole, number> = { assistant: 1, coach: TIER_COACHES[club.tier], scout: TIER_SCOUTS[club.tier], physio: 1, youth: 1 };
    const mine = clubStaff(state, club.id);
    for (const role of STAFF_ROLES) {
      let have = mine.filter((s) => s.role === role).length;
      while (have < want[role]) {
        const target = TIER_STAFF[club.tier] + (club.reputation - 50) * 0.15;
        const cand = staffPool(state, role).filter((s) => willJoin(state, s, club.id).ok && s.rating <= target + 10)[0];
        const s = cand ?? newStaff(state, rng, role, target + rng.normal(-3, 6), null);
        s.clubId = club.id;
        s.expires = state.season + rng.int(1, 3);
        have++;
      }
    }
  }
  invalidateStaff(state);
}

/** used by the balance script and tests */
export const STAFF_TIERS = TIER_COUNT;
