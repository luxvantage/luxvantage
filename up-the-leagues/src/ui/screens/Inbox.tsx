import { formatShortDate, seasonLabel } from '../../game/fixtures';
import { Card, Empty } from '../components';
import { useState } from 'react';
import { useNav, type Screen } from '../nav';
import { store, useGame } from '../store';

const ICONS: Record<string, string> = { news: '📰', board: '🏛', transfer: '⇄', injury: '✚', scout: '🔭', finance: '£', youth: '🌱', staff: '👔', match: '⚽' };

export function InboxScreen() {
  const state = useGame();
  const nav = useNav();
  const [cat, setCat] = useState<string>('all');
  const cats = ['all', ...Array.from(new Set(state.inbox.map((m) => m.category)))];
  const list = cat === 'all' ? state.inbox : state.inbox.filter((m) => m.category === cat);
  return (
    <div className="screen">
      <div className="chips scroll-x">
        {cats.map((c) => <button key={c} className={`chip ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>{c === 'all' ? 'All' : `${ICONS[c] ?? ''} ${c[0].toUpperCase()}${c.slice(1)}`}</button>)}
      </div>
      <div className="row-between">
        <span className="muted">{state.inbox.length} messages</span>
        <button className="link" onClick={() => { state.inbox.forEach((m) => (m.read = true)); store.bump(); }}>Mark all read</button>
      </div>
      {list.length === 0 && <Empty>No messages.</Empty>}
      <div className="list">
        {list.map((m) => (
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
  const nav = useNav();
  const m = state.inbox.find((x) => x.id === id);
  if (!m) return <div className="screen"><Empty>Message deleted.</Empty></div>;
  return (
    <div className="screen">
      <Card title={m.subject} right={<span className="muted">{formatShortDate(m.season, m.day)} {seasonLabel(m.season)}</span>}>
        <p className="muted">From: {m.from}</p>
        <p className="msg-body">{m.body}</p>
        {m.link && <button className="btn primary" onClick={() => nav.push(m.link as unknown as Screen)}>Open ›</button>}
      </Card>
    </div>
  );
}
