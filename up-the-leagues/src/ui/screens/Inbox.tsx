import { formatShortDate, seasonLabel } from '../../game/fixtures';
import { Card, Empty } from '../components';
import { useNav } from '../nav';
import { store, useGame } from '../store';

const ICONS: Record<string, string> = { news: '📰', board: '🏛', transfer: '⇄', injury: '✚', scout: '🔭', finance: '£', youth: '🌱', staff: '👔', match: '⚽' };

export function InboxScreen() {
  const state = useGame();
  const nav = useNav();
  return (
    <div className="screen">
      <div className="row-between">
        <span className="muted">{state.inbox.length} messages</span>
        <button className="link" onClick={() => { state.inbox.forEach((m) => (m.read = true)); store.bump(); }}>Mark all read</button>
      </div>
      {state.inbox.length === 0 && <Empty>No messages.</Empty>}
      <div className="list">
        {state.inbox.map((m) => (
          <div key={m.id} className={`msg ${m.read ? '' : 'unread'}`} onClick={() => { m.read = true; store.bump(); nav.push({ type: 'message', id: m.id }); }}>
            <span className="msg-icon">{ICONS[m.category] ?? '•'}</span>
            <div className="msg-main">
              <strong>{m.subject}</strong>
              <span className="muted">{m.from} · {formatShortDate(m.season, m.day)}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function MessageScreen({ id }: { id: number }) {
  const state = useGame();
  const m = state.inbox.find((x) => x.id === id);
  if (!m) return <div className="screen"><Empty>Message deleted.</Empty></div>;
  return (
    <div className="screen">
      <Card title={m.subject} right={<span className="muted">{formatShortDate(m.season, m.day)} {seasonLabel(m.season)}</span>}>
        <p className="muted">From: {m.from}</p>
        <p className="msg-body">{m.body}</p>
      </Card>
    </div>
  );
}
