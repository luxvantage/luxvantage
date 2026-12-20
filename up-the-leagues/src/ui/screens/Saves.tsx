import { ask } from '../ask';
import { useEffect, useState } from 'react';
import { listSlots, type SlotMeta } from '../../storage/saves';
import { Card } from '../components';
import { store } from '../store';

export function SavesScreen() {
  const [slots, setSlots] = useState<(SlotMeta | null)[]>([]);
  const [msg, setMsg] = useState('');
  const refresh = () => listSlots().then(setSlots);
  useEffect(() => { refresh(); }, []);
  const saveTo = async (slot: number) => {
    if (slots[slot - 1] && slot !== store.slot && !ask(`Overwrite slot ${slot} (${slots[slot - 1]!.clubName})?`)) return;
    await store.save(slot);
    setMsg(`Saved to slot ${slot}.`);
    refresh();
  };
  return (
    <div className="screen">
      <Card title="Save game">
        <p className="muted small-text">The game autosaves to slot {store.slot} after every matchday. You can also save a copy to another slot.</p>
        {slots.map((m, i) => (
          <div key={i} className="slot">
            <div className="slot-num">{i + 1}</div>
            <div className="slot-info">
              {m ? <><strong>{m.clubName}{store.slot === i + 1 ? ' (current)' : ''}</strong><span className="muted">{m.dateLabel}</span></> : <span className="muted">Empty</span>}
            </div>
            <button className="btn small" onClick={() => saveTo(i + 1)}>Save here</button>
          </div>
        ))}
        {msg && <p className="good">{msg}</p>}
      </Card>
      <button className="btn big" onClick={async () => { await store.save(); store.set(null, null); }}>Save & quit to main menu</button>
    </div>
  );
}
