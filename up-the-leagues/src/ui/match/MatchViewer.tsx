import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { appearanceFromSeed } from '../../game/appearance';
import type { MatchEvent, OnPitch } from '../../game/engine/engine';
import { FORMATION_IDS } from '../../game/formations';
import { MAX_SUBS } from '../../game/tactics';
import type { FormationId, TeamInstructions } from '../../game/types';
import { Crest } from '../Crest';
import { GoalPopup } from '../fx/Characters';
import { useNav } from '../nav';
import { INSTRUCTION_ROWS } from '../screens/Tactics';
import { StatLine } from '../screens/Results';
import { useGame } from '../store';
import { finishLiveMatch, getLiveMatch, startLiveMatch } from './liveMatch';
import { drawPitch, pickKits } from './pitchCanvas';
import type { Speed } from './playback';
import './match.css';

const ICON: Partial<Record<MatchEvent['kind'], string>> = {
  goal: '⚽', yellow: '🟨', red: '🟥', injury: '✚', sub: '⇄', save: '🧤', miss: '↗', blocked: '⛔', penalty: '❗', half: '⏸', full: '🏁', kickoff: '▶', shootout: '🎯', offside: '🚩', freekick: '•', corner: '⚑',
};

export function MatchViewerScreen() {
  const state = useGame();
  const nav = useNav();
  const live = useMemo(() => getLiveMatch() ?? startLiveMatch(), []); // eslint-disable-line react-hooks/exhaustive-deps
  const canvas = useRef<HTMLCanvasElement>(null);
  const [speed, setSpeed] = useState<Speed>(1);
  const [paused, setPaused] = useState(false);
  const [panel, setPanel] = useState<null | 'subs' | 'shape'>(null);
  const [tab, setTab] = useState<'feed' | 'stats'>('feed');
  const [, force] = useState(0);
  const [goal, setGoal] = useState<MatchEvent | null>(null);
  const [finishing, setFinishing] = useState(false);
  const speedRef = useRef(speed); speedRef.current = speed;
  const pausedRef = useRef(paused); pausedRef.current = paused || panel !== null;

  const onEvents = useCallback((evs: MatchEvent[]) => {
    if (!evs.length) return;
    const g = evs.filter((e) => e.kind === 'goal').pop();
    if (g) setGoal(g);
    force((x) => x + 1);
  }, []);

  useEffect(() => {
    if (!live) return;
    const pb = live.playback;
    const home = state.clubs[live.fixture.home], away = state.clubs[live.fixture.away];
    const kits = pickKits(home.colors, away.colors);
    let raf = 0, last = performance.now(), uiTick = 0;
    const frame = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      if (!pausedRef.current && !pb.done) {
        const evs = pb.update(dt, speedRef.current);
        onEvents(evs);
        const eng = pb.engine;
        if (eng.pendingUserInjury && eng.teams[live.userTeam].subsUsed < MAX_SUBS) { setPaused(true); setPanel('subs'); }
        uiTick += dt;
        if (uiTick > 0.5) { uiTick = 0; force((x) => x + 1); }
        if (pb.done) force((x) => x + 1);
      }
      const c = canvas.current;
      if (c) {
        const r = c.getBoundingClientRect();
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (c.width !== Math.round(r.width * dpr) || c.height !== Math.round(r.height * dpr)) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
        const ctx = c.getContext('2d')!;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawPitch(ctx, r.width, r.height, pb.dots(), pb.ballDisp, pb.ballH, kits);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [live, state, onEvents]);

  if (!live) return <div className="match-screen"><p className="empty">No match today.</p><button className="btn" onClick={() => nav.pop()}>Back</button></div>;

  const pb = live.playback;
  const eng = pb.engine;
  const home = state.clubs[live.fixture.home], away = state.clubs[live.fixture.away];
  const st = [eng.teams[0].stats, eng.teams[1].stats];
  const totalPoss = eng.teams[0].possSec + eng.teams[1].possSec || 1;
  const poss = Math.round((eng.teams[0].possSec / totalPoss) * 100);
  const done = pb.done;
  const feed = [...pb.feed].reverse();

  const finish = async () => {
    if (finishing) return;
    setFinishing(true);
    const day = await finishLiveMatch();
    nav.replace({ type: 'results', day });
  };

  const goalPlayer = goal?.pid !== undefined ? state.players[goal.pid] : undefined;
  const goalClub = goal?.team !== undefined ? (goal.team === 0 ? home : away) : home;

  return (
    <div className="match-screen">
      <div className="mv-score">
        <div className="mv-team"><Crest club={home} size={28} /><span>{home.short}</span></div>
        <div className="mv-mid">
          <b>{pb.score[0]} – {pb.score[1]}</b>
          <span>{done ? (eng.pens ? `FT · pens ${eng.pens.h}–${eng.pens.a}` : 'Full time') : pb.clock}</span>
        </div>
        <div className="mv-team right"><span>{away.short}</span><Crest club={away} size={28} /></div>
      </div>
      <div className="mv-mini">
        <span>{poss}%</span><small>possession</small><span>{100 - poss}%</span>
        <span>{st[0].shots} ({st[0].onTarget})</span><small>shots (on target)</small><span>{st[1].shots} ({st[1].onTarget})</span>
        <span>{st[0].xg.toFixed(2)}</span><small>xG</small><span>{st[1].xg.toFixed(2)}</span>
      </div>

      <div className="mv-pitch-wrap"><canvas ref={canvas} className="mv-pitch" /></div>

      <div className="mv-controls">
        {!done ? (
          <>
            <button className={`btn small ${paused ? 'primary' : ''}`} onClick={() => setPaused(!paused)}>{paused ? '▶ Play' : '❚❚ Pause'}</button>
            <div className="seg">
              {([1, 2, 4] as Speed[]).map((s) => <button key={s} className={speed === s ? 'on' : ''} onClick={() => setSpeed(s)}>{s}x</button>)}
            </div>
            <button className="btn small" onClick={() => { setPaused(true); setPanel('subs'); }}>Changes</button>
            <button className="btn small ghost" disabled={finishing} onClick={() => { setPaused(true); setPanel(null); pb.skipToEnd(); void finish(); }}>{finishing ? 'Saving…' : 'Skip ⏭'}</button>
          </>
        ) : (
          <button className="btn primary big" disabled={finishing} onClick={finish}>{finishing ? 'Saving…' : 'Match report & results'}</button>
        )}
      </div>

      <div className="seg mv-tabs">
        <button className={tab === 'feed' ? 'on' : ''} onClick={() => setTab('feed')}>Commentary</button>
        <button className={tab === 'stats' ? 'on' : ''} onClick={() => setTab('stats')}>Stats</button>
      </div>
      {tab === 'feed' ? (
        <div className="mv-feed">
          {feed.map((e, i) => (
            <div key={feed.length - i} className={`mv-ev k-${e.kind} ${e.team === live.userTeam ? 'mine' : ''}`}>
              <span className="mv-clock">{e.clock}</span>
              <span className="mv-icon">{ICON[e.kind] ?? ''}</span>
              <span>{e.text}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="card">
          <StatLine label="Possession" h={poss} a={100 - poss} suffix="%" />
          <StatLine label="Shots" h={st[0].shots} a={st[1].shots} />
          <StatLine label="On target" h={st[0].onTarget} a={st[1].onTarget} />
          <StatLine label="xG" h={st[0].xg} a={st[1].xg} decimals={2} />
          <StatLine label="Passes" h={st[0].passes} a={st[1].passes} />
          <StatLine label="Pass accuracy" h={Math.round((st[0].passesCompleted / Math.max(1, st[0].passes)) * 100)} a={Math.round((st[1].passesCompleted / Math.max(1, st[1].passes)) * 100)} suffix="%" />
          <StatLine label="Tackles" h={st[0].tackles} a={st[1].tackles} />
          <StatLine label="Fouls" h={st[0].fouls} a={st[1].fouls} />
          <StatLine label="Corners" h={st[0].corners} a={st[1].corners} />
          <StatLine label="Offsides" h={st[0].offsides} a={st[1].offsides} />
        </div>
      )}

      {panel && !done && <ChangesPanel live={live} panel={panel} setPanel={setPanel} onClose={() => { setPanel(null); setPaused(false); force((x) => x + 1); }} />}

      {goal && goalPlayer && (
        <GoalPopup key={goal.t} spec={{ appearance: appearanceFromSeed(goalPlayer.id), outfit: { kind: 'kit', primary: goalClub.colors.primary, secondary: goalClub.colors.secondary, number: goalPlayer.squadNumber, name: goalPlayer.last } }}
          title="GOAL!" subtitle={`${goalPlayer.first} ${goalPlayer.last} ${goal.clock}`} onDone={() => setGoal(null)} duration={2600} />
      )}
    </div>
  );
}

function ChangesPanel({ live, panel, setPanel, onClose }: { live: NonNullable<ReturnType<typeof getLiveMatch>>; panel: 'subs' | 'shape'; setPanel: (p: 'subs' | 'shape') => void; onClose: () => void }) {
  const state = useGame();
  const eng = live.playback.engine;
  const T = eng.teams[live.userTeam];
  const [off, setOff] = useState<number | null>(eng.pendingUserInjury?.pid ?? null);
  const [, force] = useState(0);
  const left = MAX_SUBS - T.subsUsed;
  const bench = T.bench.map((id) => state.players[id]).filter(Boolean);

  const sub = (onId: number) => {
    if (off === null) return;
    if (eng.substitute(live.userTeam, off, onId)) { setOff(null); force((x) => x + 1); }
  };
  const setFormation = (f: FormationId) => { eng.setFormation(live.userTeam, f); force((x) => x + 1); };
  const setInstr = (k: keyof TeamInstructions, v: string) => { eng.setInstructions(live.userTeam, { ...T.instr, [k]: v }); force((x) => x + 1); };

  const row = (op: OnPitch) => (
    <button key={op.pid} className={`mv-pl ${off === op.pid ? 'sel' : ''}`} onClick={() => setOff(off === op.pid ? null : op.pid)}>
      <span className="shirt">{op.p.squadNumber}</span>
      <span className="mv-pos">{op.slot.pos}</span>
      <span className="mv-name">{op.p.first[0]}. {op.p.last}{op.yellow && <i className="card" />}{op.injured && <span className="tag inj">INJ</span>}</span>
      <span className="mini-bar"><i className={op.cond >= 75 ? 'good' : op.cond >= 60 ? 'ok' : op.cond >= 45 ? 'warn' : 'bad'} style={{ width: `${op.cond}%` }} /></span>
    </button>
  );

  return (
    <div className="mv-sheet-bg" onClick={onClose}>
      <div className="mv-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="row-between">
          <div className="seg">
            <button className={panel === 'subs' ? 'on' : ''} onClick={() => setPanel('subs')}>Substitutions ({left} left)</button>
            <button className={panel === 'shape' ? 'on' : ''} onClick={() => setPanel('shape')}>Tactics</button>
          </div>
          <button className="btn small primary" onClick={onClose}>Resume ▶</button>
        </div>
        {eng.pendingUserInjury && <div className="banner warn">{eng.pendingUserInjury.p.last} is injured. Bring someone on?</div>}
        {panel === 'subs' ? (
          <>
            <p className="muted tiny-text">{left > 0 ? (off === null ? 'Tap the player to take off, then who comes on.' : 'Now pick who comes on.') : 'You have used all your substitutions.'}</p>
            <div className="mv-cols">
              <div>
                <h4>On the pitch</h4>
                {T.onPitch.map(row)}
              </div>
              <div>
                <h4>Bench</h4>
                {bench.map((p) => (
                  <button key={p.id} className="mv-pl" disabled={off === null || left <= 0} onClick={() => sub(p.id)}>
                    <span className="shirt">{p.squadNumber}</span>
                    <span className="mv-pos">{p.position}</span>
                    <span className="mv-name">{p.first[0]}. {p.last}</span>
                    <span className="mv-ovr">{p.ovr}</span>
                  </button>
                ))}
                {bench.length === 0 && <p className="muted small-text">No one left on the bench.</p>}
              </div>
            </div>
          </>
        ) : (
          <>
            <h4>Formation</h4>
            <div className="seg scroll">{FORMATION_IDS.map((f) => <button key={f} className={T.formation === f ? 'on' : ''} onClick={() => setFormation(f)}>{f}</button>)}</div>
            {INSTRUCTION_ROWS.map((r) => (
              <div key={r.key} className="instr-row">
                <span className="small-text strong">{r.label}</span>
                <div className="seg">{r.values.map((v) => <button key={v} className={`cap ${T.instr[r.key] === v ? 'on' : ''}`} onClick={() => setInstr(r.key, v)}>{v}</button>)}</div>
              </div>
            ))}
            <p className="muted tiny-text">Changes apply from the next passage of play and only for this match.</p>
          </>
        )}
      </div>
    </div>
  );
}
