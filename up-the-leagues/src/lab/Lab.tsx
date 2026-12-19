import { useEffect, useMemo, useState } from 'react';
import { appearanceFromSeed, managerAppearance, moodFromMorale, type Mood } from '../game/appearance';
import { formatMoney } from '../game/economy';
import type { Club, Player } from '../game/types';
import { createWorld } from '../game/world';
import type { Outfit, Pose } from '../three/character';
import { portraits, type CharacterSpec } from '../three/stage';
import { BadgeDesigner, type BadgeDesign } from '../ui/badge/BadgeDesigner';
import { Crest } from '../ui/Crest';
import { crestDataUrl } from '../ui/crestImage';
import { GoalPopup, LiveCharacters, Portrait } from '../ui/fx/Characters';
import { SigningAnimation, type SigningInfo } from '../ui/fx/SigningAnimation';
import { StadiumLab } from './StadiumLab';

type Tab = 'characters' | 'signing' | 'badge' | 'stadium';
const BADGE_KEY = 'utl.lab.badge';
const DESIGN_KEY = 'utl.lab.badgeDesign';

export function Lab() {
  const [tab, setTab] = useState<Tab>(() => (location.hash.slice(1) as Tab) || 'characters');
  const [seed, setSeed] = useState(2026);
  const world = useMemo(() => createWorld({ seed: 4242 }), []);
  const baseClub = world.clubs[world.leagues[2].clubIds[3]];
  const [badge, setBadge] = useState<string | null>(() => localStorage.getItem(BADGE_KEY));
  const club: Club = useMemo(() => ({ ...baseClub, customBadge: badge ?? undefined }), [baseClub, badge]);

  // 20 random players from across the world
  const people = useMemo(() => {
    const all = Object.values(world.players);
    const out: Player[] = [];
    let s = seed;
    while (out.length < 20) {
      s = (s * 1103515245 + 12345) >>> 0;
      const p = all[s % all.length];
      if (!out.includes(p)) out.push(p);
    }
    return out;
  }, [world, seed]);
  const [selected, setSelected] = useState(0);

  useEffect(() => { location.hash = tab; }, [tab]);

  return (
    <div className="lab">
      <header className="row-between">
        <div>
          <h1>Up the Leagues · 3D lab</h1>
          <span className="muted small-text">Test page for the new features: nothing here touches your saves.</span>
        </div>
        <Crest club={club} size={38} />
      </header>
      <div className="seg">
        <button className={tab === 'characters' ? 'on' : ''} onClick={() => setTab('characters')}>Characters</button>
        <button className={tab === 'signing' ? 'on' : ''} onClick={() => setTab('signing')}>Signing</button>
        <button className={tab === 'badge' ? 'on' : ''} onClick={() => setTab('badge')}>Badge</button>
        <button className={tab === 'stadium' ? 'on' : ''} onClick={() => setTab('stadium')}>Stadium</button>
      </div>
      {tab === 'characters' && <CharactersTab people={people} club={club} selected={selected} setSelected={setSelected} reroll={() => setSeed((x) => x + 1)} />}
      {tab === 'signing' && <SigningTab people={people} club={club} selected={selected} setSelected={setSelected} badgeUrl={crestDataUrl(club, 256)} />}
      {tab === 'stadium' && <StadiumLab club={club} badgeUrl={crestDataUrl(club, 256)} />}
      {tab === 'badge' && (
        <BadgeTab club={club} badge={badge} onSave={(url, design) => {
          localStorage.setItem(BADGE_KEY, url);
          localStorage.setItem(DESIGN_KEY, JSON.stringify(design));
          setBadge(url);
        }} onReset={() => { localStorage.removeItem(BADGE_KEY); setBadge(null); }} />
      )}
    </div>
  );
}

function kitFor(club: Club, p?: Player): Outfit {
  return { kind: 'kit', primary: club.colors.primary, secondary: club.colors.secondary, number: p?.squadNumber || 9, name: p?.last };
}

function CharactersTab({ people, club, selected, setSelected, reroll }: { people: Player[]; club: Club; selected: number; setSelected: (i: number) => void; reroll: () => void }) {
  const [outfit, setOutfit] = useState<'casual' | 'kit'>('casual');
  const [moodMode, setMoodMode] = useState<'morale' | Mood>('morale');
  const [pose, setPose] = useState<Pose>('idle');
  const [goal, setGoal] = useState(false);
  const [, force] = useState(0);
  const spec = (p: Player): CharacterSpec => ({
    appearance: appearanceFromSeed(p.id),
    outfit: outfit === 'kit' ? kitFor(club, p) : { kind: 'casual' },
    mood: moodMode === 'morale' ? moodFromMorale(p.morale) : moodMode,
  });
  const sel = people[selected];

  useEffect(() => { const t = setInterval(() => force((x) => x + 1), 500); return () => clearInterval(t); }, []);

  return (
    <>
      <div className="card">
        <div className="bd-row">
          <div className="seg"><button className={outfit === 'casual' ? 'on' : ''} onClick={() => setOutfit('casual')}>Casual (menus)</button><button className={outfit === 'kit' ? 'on' : ''} onClick={() => setOutfit('kit')}>Club kit (matches)</button></div>
        </div>
        <div className="bd-row" style={{ marginTop: 8 }}>
          <div className="seg scroll">
            {(['morale', 'happy', 'neutral', 'unhappy'] as const).map((m) => <button key={m} className={moodMode === m ? 'on' : ''} onClick={() => setMoodMode(m)}>{m === 'morale' ? 'Mood from morale' : m}</button>)}
          </div>
          <button className="btn small" onClick={reroll}>↻ 20 new people</button>
        </div>
      </div>

      <div className="lab-stage">
        <LiveCharacters
          specs={[{ appearance: managerAppearance(), outfit: { kind: 'casual' }, mood: 'neutral' }, { ...spec(sel), pose }]}
          framing="full" spacing={1.1} />
        <div className="lab-stage-name">You &amp; {sel.first} {sel.last} <span className="muted small-text">(live 3D, idle)</span></div>
      </div>
      <div className="bd-row">
        {(['idle', 'wave', 'walk', 'handshake', 'celebrate', 'holdShirt'] as Pose[]).map((p) => <button key={p} className={`chip ${pose === p ? 'on' : ''}`} onClick={() => setPose(p)}>{p}</button>)}
        <button className="btn small" onClick={() => setGoal(true)}>⚽ Goal popup demo</button>
      </div>

      <div className="lab-grid">
        {people.map((p, i) => (
          <div key={p.id} className={`lab-person ${i === selected ? 'on' : ''}`} onClick={() => setSelected(i)}>
            <Portrait spec={spec(p)} size={84} />
            <strong>{p.first[0]}. {p.last}</strong>
            <span>{p.position} · {p.ovr} · morale {Math.round(p.morale)}</span>
          </div>
        ))}
      </div>
      <p className="stats-note">
        The grid uses portraits rendered once into images by one shared offscreen renderer and then cached
        ({portraits.rendered} rendered so far, {portraits.rendered ? (portraits.totalMs / portraits.rendered).toFixed(0) : '–'} ms each). Only the stage above is a live 3D scene.
      </p>
      {goal && (
        <GoalPopup spec={{ appearance: appearanceFromSeed(sel.id), outfit: kitFor(club, sel) }}
          title="GOAL!" subtitle={`${sel.first} ${sel.last} 67'`} onDone={() => setGoal(false)} />
      )}
    </>
  );
}

function SigningTab({ people, club, selected, setSelected, badgeUrl }: { people: Player[]; club: Club; selected: number; setSelected: (i: number) => void; badgeUrl: string }) {
  const [playing, setPlaying] = useState<null | 'normal' | 'big'>(null);
  const [reduced, setReduced] = useState(false);
  const [sound, setSound] = useState(true);
  const p = people[selected];
  const info = (big: boolean): SigningInfo => ({
    clubName: club.name,
    clubColors: club.colors,
    badgeUrl,
    playerName: `${p.first} ${p.last}`,
    shirtName: p.last,
    number: p.squadNumber || 9,
    position: p.position,
    ovr: big ? Math.max(p.ovr, 84) : p.ovr,
    age: 2026 - p.born,
    feeLabel: big ? formatMoney(Math.max(p.value * 3, 25_000_000)) : formatMoney(p.value),
    contractLabel: big ? '5 years' : '3 years',
    kind: 'transfer',
    big,
    player: appearanceFromSeed(p.id),
    manager: managerAppearance(),
  });
  return (
    <>
      <div className="card">
        <p className="small-text">Pick who signs, then play it. Tap anywhere during the animation to skip.</p>
        <div className="bd-row" style={{ marginTop: 8 }}>
          <button className="btn primary" onClick={() => setPlaying('normal')}>▶ Normal signing</button>
          <button className="btn primary" onClick={() => setPlaying('big')}>▶ BIG signing (record fee)</button>
        </div>
        <div className="bd-row" style={{ marginTop: 8 }}>
          <label className="chip"><input type="checkbox" checked={reduced} onChange={(e) => setReduced(e.target.checked)} /> Simulate "reduce motion"</label>
          <label className="chip"><input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} /> Sound</label>
        </div>
        <p className="muted tiny-text">The badge shown is your designed badge from the Badge tab, or the generated crest if you haven't made one.</p>
      </div>
      <div className="lab-grid">
        {people.map((pl, i) => (
          <div key={pl.id} className={`lab-person ${i === selected ? 'on' : ''}`} onClick={() => setSelected(i)}>
            <Portrait spec={{ appearance: appearanceFromSeed(pl.id), outfit: { kind: 'casual' }, mood: 'neutral' }} size={64} />
            <strong>{pl.first[0]}. {pl.last}</strong>
            <span>{pl.position} · {pl.ovr}</span>
          </div>
        ))}
      </div>
      {playing && <SigningAnimation info={info(playing === 'big')} onDone={() => setPlaying(null)} forceReducedMotion={reduced || undefined} sound={sound} />}
    </>
  );
}

function BadgeTab({ club, badge, onSave, onReset }: { club: Club; badge: string | null; onSave: (url: string, d: BadgeDesign) => void; onReset: () => void }) {
  const [editing, setEditing] = useState(!badge);
  const initial = useMemo(() => {
    try { return JSON.parse(localStorage.getItem(DESIGN_KEY) ?? 'null') as BadgeDesign | null; } catch { return null; }
  }, []);
  if (editing) {
    return (
      <div className="card">
        <BadgeDesigner clubName={club.name} initials={club.crest.initials} founded={club.founded} colors={club.colors}
          initial={initial ?? undefined}
          onSave={(url, d) => { onSave(url, d); setEditing(false); }}
          onCancel={badge ? () => setEditing(false) : undefined} />
      </div>
    );
  }
  return (
    <div className="card">
      <h3>Your badge for {club.name}</h3>
      <div className="badge-preview" style={{ marginTop: 10 }}>
        <img src={badge!} width={150} alt="Badge" />
        <div className="stack" style={{ gap: 8 }}>
          <div className="mock-row"><Crest club={club} size={24} /> <strong>{club.name}</strong> <span className="muted">header</span></div>
          <div className="mock-row">1 <Crest club={club} size={16} /> {club.name} <b style={{ marginLeft: 'auto' }}>42</b></div>
          <div className="mock-row"><Crest club={club} size={40} /> <span>v</span> <span className="muted">match screen</span></div>
        </div>
      </div>
      <div className="bd-row" style={{ marginTop: 12 }}>
        <button className="btn primary" onClick={() => setEditing(true)}>Edit badge</button>
        <button className="btn ghost" onClick={onReset}>Back to generated crest</button>
      </div>
      <p className="muted tiny-text">The Signing tab now uses this badge (spinning badge, card).</p>
    </div>
  );
}
