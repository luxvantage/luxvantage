import { FinancesScreen } from './screens/Finances';
import { YouthScreen } from './screens/Youth';
import { StaffScreen } from './screens/Staff';
import { FacilitiesScreen, StadiumScreen } from './screens/Facilities';
import { formatDate } from '../game/fixtures';
import { formatMoney } from '../game/economy';
import { unreadCount } from '../game/inbox';
import { Crest } from './Crest';
import { NavProvider, useNav, type Screen, type Tab } from './nav';
import { StartScreen } from './StartScreen';
import { store, useGame, useStoreVersion } from './store';
import { HomeScreen } from './screens/Home';
import { SquadScreen } from './screens/Squad';
import { TacticsScreen } from './screens/Tactics';
import { TransfersScreen } from './screens/Transfers';
import { ClubTab } from './screens/ClubTab';
import { InboxScreen, MessageScreen } from './screens/Inbox';
import { ClubScreen } from './screens/ClubView';
import { PlayerScreen } from './screens/PlayerView';
import { LeagueScreen, LeaguesScreen } from './screens/League';
import { ResultsScreen, FixtureScreen } from './screens/Results';
import { SeasonReviewScreen } from './screens/SeasonReview';
import { FixturesScreen } from './screens/Fixtures';
import { CupScreen } from './screens/Cup';
import { HistoryScreen } from './screens/History';
import { SavesScreen } from './screens/Saves';
import { PlayersScreen } from './screens/Players';
import { MatchViewerScreen } from './match/MatchViewer';
import { PreMatchScreen } from './match/PreMatch';
import { DealScreen } from './screens/Deal';
import { SigningHost } from './fx/SigningHost';
import { BoardScreen, JobsScreen, JobHuntOverlay } from './screens/Board';
import { PressScreen } from './screens/Press';
import { CareerOverScreen } from './screens/CareerOver';

export function App() {
  useStoreVersion();
  if (!store.state) return <StartScreen />;
  return (
    <NavProvider>
      <Shell />
    </NavProvider>
  );
}

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'home', label: 'Home', icon: 'M3 11 L12 3 L21 11 V21 H14 V15 H10 V21 H3 Z' },
  { id: 'squad', label: 'Squad', icon: 'M8 4 L4 7 L6 10 L7 9 V20 H17 V9 L18 10 L20 7 L16 4 C15 6 9 6 8 4 Z' },
  { id: 'tactics', label: 'Tactics', icon: 'M4 4 H20 V20 H4 Z M4 12 H20 M12 9 A3 3 0 1 0 12.01 9' },
  { id: 'transfers', label: 'Transfers', icon: 'M4 8 H17 L13 4 M20 16 H7 L11 20' },
  { id: 'club', label: 'Club', icon: 'M12 3 L20 6 V12 C20 17 16 20 12 21 C8 20 4 17 4 12 V6 Z' },
  { id: 'inbox', label: 'Inbox', icon: 'M3 6 H21 V18 H3 Z M3 6 L12 13 L21 6' },
];

function renderScreen(s: Screen) {
  switch (s.type) {
    case 'club': return <ClubScreen id={s.id} />;
    case 'player': return <PlayerScreen id={s.id} />;
    case 'league': return <LeagueScreen tier={s.tier} />;
    case 'leagues': return <LeaguesScreen />;
    case 'results': return <ResultsScreen day={s.day} />;
    case 'fixture': return <FixtureScreen id={s.id} />;
    case 'seasonReview': return <SeasonReviewScreen season={s.season} />;
    case 'fixtures': return <FixturesScreen clubId={s.clubId} />;
    case 'cup': return <CupScreen />;
    case 'history': return <HistoryScreen />;
    case 'saves': return <SavesScreen />;
    case 'players': return <PlayersScreen />;
    case 'message': return <MessageScreen id={s.id} />;
    case 'prematch': return <PreMatchScreen />;
    case 'match': return <MatchViewerScreen />;
    case 'tactics': return <TacticsScreen />;
    case 'deal': return <DealScreen playerId={s.playerId} />;
    case 'finances': return <FinancesScreen />;
    case 'facilities': return <FacilitiesScreen />;
    case 'stadium': return <StadiumScreen />;
    case 'youth': return <YouthScreen />;
    case 'staff': return <StaffScreen />;
    case 'board': return <BoardScreen />;
    case 'jobs': return <JobsScreen />;
    case 'press': return <PressScreen />;
  }
}

function renderTab(t: Tab) {
  switch (t) {
    case 'home': return <HomeScreen />;
    case 'squad': return <SquadScreen />;
    case 'tactics': return <TacticsScreen />;
    case 'transfers': return <TransfersScreen />;
    case 'club': return <ClubTab />;
    case 'inbox': return <InboxScreen />;
  }
}

function Shell() {
  const state = useGame();
  const nav = useNav();
  const club = state.clubs[state.userClubId];
  const top = nav.stack[nav.stack.length - 1];
  const unread = unreadCount(state);
  if (state.careerOver) return <div className="shell"><CareerOverScreen /></div>;
  if (top?.type === 'match') return <div className="shell match-shell"><MatchViewerScreen /></div>;
  return (
    <div className="shell">
      <header className="topbar">
        {top ? <button className="back" onClick={nav.pop} aria-label="Back">‹</button> : <Crest club={club} size={26} />}
        <div className="topbar-mid">
          <strong>{club.name}</strong>
          <span>{formatDate(state.season, state.day, true)}</span>
        </div>
        <div className="topbar-right">
          <span className={club.balance < 0 ? 'neg' : ''}>{formatMoney(club.balance)}</span>
          {store.saving && <span className="saving">saving…</span>}
        </div>
      </header>
      <main className="content" key={`${nav.tab}-${nav.stack.length}`}>
        {top ? renderScreen(top) : renderTab(nav.tab)}
      </main>
      <nav className="tabbar">
        {TABS.map((t) => (
          <button key={t.id} className={nav.tab === t.id && !top ? 'on' : nav.tab === t.id ? 'semi' : ''} onClick={() => nav.setTab(t.id)}>
            <svg viewBox="0 0 24 24" width="22" height="22"><path d={t.icon} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" /></svg>
            <span>{t.label}</span>
            {t.id === 'inbox' && unread > 0 && <b className="badge">{unread > 99 ? '99+' : unread}</b>}
          </button>
        ))}
      </nav>
      <SigningHost />
      {state.jobHunt && <JobHuntOverlay />}
    </div>
  );
}
