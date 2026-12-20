import type { GameState, InboxMessage } from './types';

export function addMessage(state: GameState, m: Omit<InboxMessage, 'id' | 'day' | 'season' | 'read'>) {
  if (state.careerOver) return;
  state.inbox.unshift({ ...m, id: state.nextIds.message++, day: state.day, season: state.season, read: false });
  if (state.inbox.length > 300) state.inbox.length = 300;
}

export const unreadCount = (state: GameState) => state.inbox.reduce((n, m) => n + (m.read ? 0 : 1), 0);
