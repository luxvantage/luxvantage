import { useSyncExternalStore } from 'react';
import type { GameState } from '../game/types';
import { saveGame } from '../storage/saves';

/**
 * The game state is large and mutated in place by the game modules, so the UI
 * subscribes to a version counter that is bumped after every change.
 */
class GameStore {
  state: GameState | null = null;
  slot: number | null = null;
  version = 0;
  saving = false;
  lastSaved: number | null = null;
  private listeners = new Set<() => void>();

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getVersion = () => this.version;

  set(state: GameState | null, slot: number | null) {
    this.state = state;
    this.slot = slot;
    this.bump();
  }

  bump() {
    this.version++;
    for (const l of this.listeners) l();
  }

  async save(slot = this.slot) {
    if (!this.state || slot === null) return;
    this.saving = true;
    this.bump();
    try {
      await saveGame(slot, this.state);
      this.slot = slot;
      this.lastSaved = Date.now();
    } finally {
      this.saving = false;
      this.bump();
    }
  }
}

export const store = new GameStore();

export function useGame(): GameState {
  useSyncExternalStore(store.subscribe, store.getVersion);
  return store.state!;
}

export function useStoreVersion() {
  return useSyncExternalStore(store.subscribe, store.getVersion);
}
