import { migrateState } from '../game/migrate';
import type { GameState } from '../game/types';
import type { HallOfFameEntry } from '../game/career';
import { TIER_NAMES } from '../game/config';
import { formatDate } from '../game/fixtures';

export const SLOT_COUNT = 5;
const DB_NAME = 'up-the-leagues';
const DB_VERSION = 2;

export interface SlotMeta {
  slot: number;
  managerName: string;
  clubName: string;
  clubId: number;
  tierName: string;
  dateLabel: string;
  season: number;
  savedAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'slot' });
      if (!db.objectStoreNames.contains('state')) db.createObjectStore('state');
      if (!db.objectStoreNames.contains('hof')) db.createObjectStore('hof', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let result: T | undefined;
    const req = fn(t);
    if (req) req.onsuccess = () => { result = req.result; };
    t.oncomplete = () => { db.close(); resolve(result); };
    t.onerror = () => { db.close(); reject(t.error); };
    t.onabort = () => { db.close(); reject(t.error); };
  }));
}

export function metaFor(slot: number, state: GameState): SlotMeta {
  const club = state.clubs[state.userClubId];
  return {
    slot,
    managerName: state.managers[state.userManagerId]?.name ?? 'Manager',
    clubName: club.name,
    clubId: club.id,
    tierName: TIER_NAMES[club.tier],
    dateLabel: formatDate(state.season, state.day),
    season: state.season,
    savedAt: Date.now(),
  };
}

export async function listSlots(): Promise<(SlotMeta | null)[]> {
  const all = (await tx<SlotMeta[]>(['meta'], 'readonly', (t) => t.objectStore('meta').getAll())) ?? [];
  return Array.from({ length: SLOT_COUNT }, (_, i) => all.find((m) => m.slot === i + 1) ?? null);
}

export async function saveGame(slot: number, state: GameState): Promise<void> {
  const meta = metaFor(slot, state);
  await tx(['meta', 'state'], 'readwrite', (t) => {
    t.objectStore('state').put(state, slot);
    t.objectStore('meta').put(meta);
  });
}

export async function loadGame(slot: number): Promise<GameState | null> {
  const s = await tx<GameState>(['state'], 'readonly', (t) => t.objectStore('state').get(slot));
  return s ? migrateState(s) : null;
}

export async function deleteSlot(slot: number): Promise<void> {
  await tx(['meta', 'state'], 'readwrite', (t) => {
    t.objectStore('state').delete(slot);
    t.objectStore('meta').delete(slot);
  });
}

export async function listHallOfFame(): Promise<HallOfFameEntry[]> {
  const all = (await tx<HallOfFameEntry[]>(['hof'], 'readonly', (t) => t.objectStore('hof').getAll())) ?? [];
  return all.sort((a, b) => b.rating - a.rating || b.savedAt - a.savedAt);
}

export async function addHallOfFame(e: HallOfFameEntry): Promise<void> {
  await tx(['hof'], 'readwrite', (t) => { t.objectStore('hof').put(e); });
}

export async function removeHallOfFame(id: number): Promise<void> {
  await tx(['hof'], 'readwrite', (t) => { t.objectStore('hof').delete(id); });
}
