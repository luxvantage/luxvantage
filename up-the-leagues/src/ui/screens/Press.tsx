import { useMemo, useState } from 'react';
import { appearanceFromSeed, managerAppearance } from '../../game/appearance';
import { finishPress, pendingPress, pressQuestions, skipPress } from '../../game/press';
import { nextUserFixture, userFixtureToday } from '../../game/season';
import { LiveCharacters, Portrait } from '../fx/Characters';
import { useNav } from '../nav';
import { store, useGame } from '../store';

export function PressScreen() {
  const state = useGame();
  const nav = useNav();
  const f = pendingPress(state, userFixtureToday(state) ?? nextUserFixture(state));
  const qs = useMemo(() => (f ? pressQuestions(state, f) : []), [f?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [i, setI] = useState(0);
  const [choices, setChoices] = useState<number[]>([]);
  if (!f) return <div className="screen"><p className="empty">No press conference right now.</p></div>;
  const q = qs[i];
  const answer = (k: number) => {
    const next = [...choices, k];
    setChoices(next);
    if (i + 1 < qs.length) setI(i + 1);
    else { finishPress(state, f, next); store.bump(); void store.save(); nav.pop(); }
  };
  const seed = f.id * 13 + i;
  return (
    <div className="screen press">
      <div className="press-stage">
        <LiveCharacters specs={[{ appearance: managerAppearance(state.userManagerId), outfit: { kind: 'casual' } }]} framing="bust" className="press-3d" />
        <div className="press-mic">🎙</div>
      </div>
      <div className="press-q card">
        <div className="row-gap">
          <Portrait spec={{ appearance: appearanceFromSeed(900000 + seed), outfit: { kind: 'casual' } }} size={44} />
          <div><strong>{q.reporter}</strong><div className="muted tiny-text">{q.outlet} · question {i + 1} of {qs.length}</div></div>
        </div>
        <p className="press-text">“{q.text}”</p>
        <div className="press-answers">
          {q.answers.map((a, k) => (
            <button key={k} className={`btn press-a tone-${a.tone}`} onClick={() => answer(k)}>
              <span className="tone">{a.tone === 'bold' ? 'Bold' : a.tone === 'calm' ? 'Calm' : 'Deflect'}</span>
              {a.text}
            </button>
          ))}
        </div>
      </div>
      <button className="btn small ghost" onClick={() => { skipPress(state, f); store.bump(); nav.pop(); }}>Skip the press conference</button>
    </div>
  );
}
