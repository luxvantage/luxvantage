import type { Screen } from '../nav';
import { useNav } from '../nav';
import { useGame } from '../store';
import { ClubScreen } from './ClubView';

type Item = { to: Screen; title: string; hint: string };

const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: 'Running the club',
    items: [
      { to: { type: 'board' }, title: 'Board & fans', hint: 'Season goals, confidence and supporters' },
      { to: { type: 'finances' }, title: 'Finances', hint: 'Income, bills, tickets, sponsors and loans' },
      { to: { type: 'stadium' }, title: 'Stadium', hint: 'Build stands and grow the ground' },
      { to: { type: 'facilities' }, title: 'Facilities', hint: 'Training ground, academy and medical' },
      { to: { type: 'staff' }, title: 'Staff', hint: 'Coaches, scouts and physios' },
      { to: { type: 'youth' }, title: 'Youth team', hint: 'Intake, fixtures, promote or loan out' },
    ],
  },
  {
    title: 'Around the leagues',
    items: [
      { to: { type: 'leagues' }, title: 'Leagues', hint: 'Every table in all five divisions' },
      { to: { type: 'players' }, title: 'Player search', hint: 'Find any player in the world' },
      { to: { type: 'history' }, title: 'History', hint: 'Past seasons, awards and your career' },
      { to: { type: 'saves' }, title: 'Save / load', hint: 'Five save slots' },
    ],
  },
];

export function ClubTab() {
  const state = useGame();
  const nav = useNav();
  return (
    <ClubScreen id={state.userClubId} own afterHead={GROUPS.map((g) => (
        <section key={g.title}>
          <h2 className="section-title">{g.title}</h2>
          <div className="menu">
            {g.items.map((it) => (
              <button key={it.title} className="menu-row" onClick={() => nav.push(it.to)}>
                <span><b>{it.title}</b><small>{it.hint}</small></span>
                <i aria-hidden>›</i>
              </button>
            ))}
          </div>
        </section>
      ))} />
  );
}
