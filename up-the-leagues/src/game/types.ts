// Core data model for Up the Leagues. Everything here is plain serialisable data
// so the whole GameState can be stored in IndexedDB and processed headless.

export const POSITIONS = ['GK', 'LB', 'CB', 'RB', 'CDM', 'CM', 'LM', 'RM', 'CAM', 'LW', 'RW', 'CF', 'ST'] as const;
export type Position = (typeof POSITIONS)[number];

/** Broad role a position belongs to. The match engine and squad logic think in roles; players and slots use positions. */
export type RoleGroup = 'GK' | 'CB' | 'FB' | 'DM' | 'CM' | 'AM' | 'W' | 'ST';
export const ROLE_OF: Record<Position, RoleGroup> = {
  GK: 'GK', LB: 'FB', CB: 'CB', RB: 'FB', CDM: 'DM', CM: 'CM', LM: 'W', RM: 'W', CAM: 'AM', LW: 'W', RW: 'W', CF: 'ST', ST: 'ST',
};
/** Preferred shirt numbers by position. */
export const SHIRT_NUMBERS: Record<Position, number[]> = {
  GK: [1, 13, 31], LB: [3, 12, 22], CB: [5, 6, 4, 15], RB: [2, 22, 24], CDM: [4, 16, 18], CM: [8, 14, 20], LM: [11, 17, 27],
  RM: [7, 16, 27], CAM: [10, 19, 28], LW: [11, 17, 29], RW: [7, 17, 26], CF: [10, 18, 21], ST: [9, 21, 23],
};
export const POSITION_NAMES: Record<Position, string> = {
  GK: 'Goalkeeper', LB: 'Left back', CB: 'Centre back', RB: 'Right back', CDM: 'Defensive midfielder', CM: 'Central midfielder',
  LM: 'Left midfielder', RM: 'Right midfielder', CAM: 'Attacking midfielder', LW: 'Left winger', RW: 'Right winger', CF: 'Centre forward', ST: 'Striker',
};

export const OUTFIELD_ATTRS = [
  'finishing', 'longShots', 'passing', 'crossing', 'dribbling', 'firstTouch',
  'tackling', 'marking', 'heading', 'positioning', 'pace', 'acceleration',
  'stamina', 'strength', 'agility', 'vision', 'composure', 'decisions',
  'workRate', 'leadership',
] as const;
export const GK_ATTRS = ['reflexes', 'handling', 'diving', 'kicking', 'oneOnOnes'] as const;
export const ALL_ATTRS = [...OUTFIELD_ATTRS, ...GK_ATTRS] as const;
export type AttrKey = (typeof ALL_ATTRS)[number];
export type Attributes = Record<AttrKey, number>;

export const PHYSICAL_ATTRS: AttrKey[] = ['pace', 'acceleration', 'stamina', 'strength', 'agility'];
export const MENTAL_ATTRS: AttrKey[] = ['vision', 'composure', 'decisions', 'workRate', 'leadership', 'positioning'];

export type Personality = 'professional' | 'lazy' | 'ambitious' | 'loyal';

export interface Contract {
  wage: number; // per week
  expires: number; // contract ends at the end of this season (season start year)
  releaseClause: number | null;
  appBonus: number;
  goalBonus: number;
}

export interface Injury {
  name: string;
  days: number;
}

export interface SeasonStats {
  apps: number;
  subApps: number;
  goals: number;
  assists: number;
  ratingSum: number;
  rated: number;
  motm: number;
  yellows: number;
  reds: number;
  cleanSheets: number;
  leagueGoals: number;
}

export interface CareerEntry {
  season: number;
  clubId: number;
  clubName: string;
  apps: number;
  goals: number;
  assists: number;
  avgRating: number;
}

export interface Player {
  id: number;
  first: string;
  last: string;
  born: number; // age = state.season - born
  clubId: number | null; // null = free agent
  position: Position;
  secondary: Position[];
  attrs: Attributes;
  ovr: number; // cached overall at natural position
  potential: number; // hidden 1-100
  personality: Personality;
  morale: number; // 0-100
  fitness: number; // 0-100 (match condition)
  sharpness: number; // 0-100
  injuryProneness: number; // 1-100
  injury: Injury | null;
  suspension: number; // matches remaining
  yellowAccum: number;
  contract: Contract | null;
  squadNumber: number;
  youth: boolean; // in the youth squad
  stats: SeasonStats;
  career: CareerEntry[];
  value: number;
  /** recent match ratings (most recent last) for form */
  form: number[];
  /** on loan from another club until the end of the season */
  loan?: { parentClubId: number; wageShare: number };
  /** put up for sale / loan by his club */
  listed?: 'transfer' | 'loan';
  /** club whose academy produced him */
  academy?: number;
  /** youth-team appearances and goals this season */
  ystats?: { apps: number; goals: number };
  /** a youngster sent out on loan: rejoins the youth team when he comes back */
  loanYouth?: boolean;
  /** overall at the start of the season (to show progress) */
  ovrStart?: number;
  /** awards won, e.g. "2027/28 Division Two Player of the Season" */
  honours?: string[];
}

export interface CrestSpec {
  shape: 0 | 1 | 2 | 3;
  pattern: 'plain' | 'stripes' | 'halves' | 'chevron' | 'cross' | 'hoops' | 'sash' | 'quarters';
  emblem: 'star' | 'ball' | 'tower' | 'crown' | 'bird' | 'oak' | 'anchor' | 'lion' | 'none';
  initials: string;
}

export interface ClubColors {
  primary: string;
  secondary: string;
}

export interface Facilities {
  stadium: number;
  training: number;
  academy: number;
  youthRecruitment: number;
  medical: number;
}

export interface ClubSeasonRecord {
  season: number;
  tier: number;
  position: number;
  points: number;
  cup: string; // furthest round reached
  promoted?: boolean;
  relegated?: boolean;
  champion?: boolean;
  playoffWinner?: boolean;
}

export interface Club {
  id: number;
  name: string;
  short: string;
  nickname: string;
  colors: ClubColors;
  crest: CrestSpec;
  stadium: { name: string; capacity: number };
  founded: number;
  reputation: number; // 1-100
  tier: number; // 0 = Top Flight ... 4 = National Division
  balance: number;
  managerId: number;
  facilities: Facilities;
  fanHappiness: number; // 0-100
  history: ClubSeasonRecord[];
  trophies: { season: number; name: string }[];
  /** user-designed badge (PNG data URL), used instead of the generated crest */
  customBadge?: string;
  /** the user's buildable ground (stadium builder); capacity mirrors into stadium.capacity */
  ground?: import('./stadium').Stadium;
  /** money the board lets the manager spend on fees this season */
  transferBudget?: number;
  /** weekly wage bill the board allows */
  wageBudget?: number;
  /** ledgers, prices, sponsor, loan and building work (created on first use) */
  finance?: import('./finance').ClubFinance;
}

export interface Manager {
  id: number;
  name: string;
  clubId: number | null;
  reputation: number;
  formation: FormationId;
  isUser: boolean;
  born: number;
}

export type Mentality = 'defensive' | 'cautious' | 'balanced' | 'positive' | 'attacking';
export type Pressing = 'low' | 'medium' | 'high';
export type Tempo = 'slow' | 'normal' | 'fast';
export type PassingStyle = 'short' | 'mixed' | 'direct';
export type DefLine = 'deep' | 'normal' | 'high';

export interface TeamInstructions {
  mentality: Mentality;
  pressing: Pressing;
  tempo: Tempo;
  passing: PassingStyle;
  line: DefLine;
}

export interface SetPieces {
  captain: number | null;
  penalties: number | null;
  freeKicks: number | null;
  corners: number | null;
}

/** The human manager's team selection and instructions. */
export interface UserTactics {
  formation: FormationId;
  instructions: TeamInstructions;
  /** player id per formation slot, -1 = empty */
  starters: number[];
  bench: number[];
  setPieces: SetPieces;
}

export interface TeamMatchStats {
  possession: number;
  shots: number;
  onTarget: number;
  xg: number;
  passes: number;
  passesCompleted: number;
  tackles: number;
  fouls: number;
  corners: number;
  offsides: number;
  saves: number;
}

export interface PlayerMatchStats {
  passes: number;
  passesCompleted: number;
  shots: number;
  onTarget: number;
  tackles: number;
  interceptions: number;
  dribbles: number;
  keyPasses: number;
  saves: number;
  fouls: number;
}

export type FormationId = '4-4-2' | '4-3-3' | '4-2-3-1' | '3-5-2' | '3-4-3' | '5-3-2' | '4-1-4-1' | '4-5-1' | '4-4-1-1';

export interface League {
  tier: number;
  name: string;
  clubIds: number[];
}

export type Competition = 'league' | 'cup' | 'playoff';

export interface GoalEvent {
  minute: number;
  clubId: number;
  scorerId: number;
  assistId: number | null;
  penalty?: boolean;
  ownGoal?: boolean;
}

export interface CardEvent {
  minute: number;
  clubId: number;
  playerId: number;
  red: boolean;
}

export interface MatchResult {
  hg: number;
  ag: number;
  goals: GoalEvent[];
  cards: CardEvent[];
  injuries: { minute: number; clubId: number; playerId: number }[];
  /** extra time was played */
  et?: boolean;
  pens?: { h: number; a: number };
  motm?: number;
  ratings?: Record<number, number>;
  attendance?: number;
  /** match-day ticket money taken by the home club (shared in the cup) */
  gate?: number;
  xg?: { h: number; a: number };
  shots?: { h: number; a: number };
  possession?: number; // home %
  lineups?: { home: number[]; away: number[] };
  /** full stats (watched matches only) */
  stats?: { h: TeamMatchStats; a: TeamMatchStats };
  playerStats?: Record<number, PlayerMatchStats>;
  subs?: { minute: number; clubId: number; offId: number; onId: number }[];
  /** true if played in the event engine */
  engine?: boolean;
}

export interface Fixture {
  id: number;
  comp: Competition;
  tier: number; // league tier (cup: -1)
  round: number; // league matchday (1-38) / cup round index / playoff stage
  day: number;
  home: number;
  away: number;
  neutral?: boolean;
  result?: MatchResult;
}

export type CalendarEvent =
  | { day: number; kind: 'league'; matchday: number }
  | { day: number; kind: 'cup'; round: number }
  | { day: number; kind: 'playoffSemi' }
  | { day: number; kind: 'playoffFinal' }
  | { day: number; kind: 'seasonEnd' };

export interface TableRow {
  clubId: number;
  p: number;
  w: number;
  d: number;
  l: number;
  gf: number;
  ga: number;
  pts: number;
  form: string[];
}

export interface FinalTable {
  tier: number;
  name: string;
  rows: TableRow[];
}

export interface SeasonSummary {
  season: number;
  tables: FinalTable[];
  champions: { tier: number; clubId: number; clubName: string }[];
  promoted: { tier: number; clubIds: number[] }[];
  relegated: { tier: number; clubIds: number[] }[];
  playoffWinners: { tier: number; clubId: number }[];
  cupWinner: { clubId: number; clubName: string } | null;
  topScorers: { tier: number; name: string; clubName: string; goals: number }[];
  userClubId: number;
  userPosition: { tier: number; position: number } | null;
  awards?: import('./awards').TierAwards[];
}

export interface InboxMessage {
  id: number;
  day: number;
  season: number;
  from: string;
  subject: string;
  body: string;
  read: boolean;
  category: 'news' | 'board' | 'transfer' | 'injury' | 'scout' | 'finance' | 'youth' | 'staff' | 'match';
  /** a screen to open from the message */
  link?: { type: string; id?: number };
}

export interface CupState {
  rounds: string[]; // names of rounds
  /** clubs still alive at the start of each round */
  alive: number[];
  /** furthest round index reached per club */
  reached: Record<number, number>;
  winner: number | null;
}

export interface PlayoffState {
  tier: number;
  semis: number[]; // fixture ids
  final: number | null;
  winner: number | null;
}

export interface GameState {
  version: number;
  rng: number;
  seed: number;
  season: number; // year the season starts in
  day: number; // 0 = 1 July
  clubs: Club[];
  players: Record<number, Player>;
  managers: Record<number, Manager>;
  leagues: League[];
  fixtures: Fixture[];
  calendar: CalendarEvent[];
  cup: CupState;
  playoffs: PlayoffState[];
  userClubId: number;
  userManagerId: number;
  nextIds: { player: number; manager: number; fixture: number; message: number; staff?: number };
  inbox: InboxMessage[];
  history: SeasonSummary[];
  /** phase marker: set to true once seasonEnd processed and before the July rollover */
  offseason: boolean;
  lastMatchdaySummary: { day: number; fixtureIds: number[] } | null;
  /** the human manager's selection and tactics (created on first use) */
  userTactics?: UserTactics;
  /** transfers, scouting and contract talks (created on first use) */
  transfers?: TransferState;
  /** backroom staff of every club plus the unemployed pool (created on first use) */
  staff?: Record<number, import('./staff').StaffMember>;
  /** the user's youth league this season */
  youthLeague?: import('./youth').YouthLeague;
  board?: import('./board').BoardState;
  fanLog?: import('./board').FanEvent[];
  /** set while the user is out of work (sacked) and choosing a new club */
  jobHunt?: { since: number; sackedFrom: number; offers: import('./board').JobOffer[] };
  jobOffers?: import('./board').JobOffer[];
  jobApps?: import('./board').JobApplication[];
  vacancies?: import('./board').Vacancy[];
  careerOver?: import('./board').CareerOver;
  career?: import('./career').CareerLog;
  press?: import('./press').PressState;
}

export type BidStatus = 'pending' | 'accepted' | 'rejected' | 'countered' | 'completed' | 'withdrawn' | 'expired' | 'collapsed';

/** An offer for a player between two clubs (one of them is usually the user's). */
export interface Bid {
  id: number;
  playerId: number;
  buyerId: number;
  sellerId: number;
  kind: 'transfer' | 'loan';
  fee: number;
  /** loans: share of the wage the borrowing club pays (0-1) */
  wageShare: number;
  status: BidStatus;
  /** the other club's counter-offer */
  counter?: number;
  /** absolute day key (season * 400 + day) */
  made: number;
  expires: number;
  note?: string;
}

export interface ScoutAssignment {
  id: number;
  kind: 'player' | 'search';
  playerId?: number;
  filter?: { pos?: Position; maxAge?: number; maxValue?: number; tier?: number };
  daysLeft: number;
  total: number;
}

export interface TransferLogEntry {
  season: number;
  day: number;
  playerId: number;
  name: string;
  from: number | null;
  to: number | null;
  fee: number;
  loan?: boolean;
  /** player went back to his parent club */
  loanReturn?: boolean;
}

export interface TransferState {
  bids: Bid[];
  nextId: number;
  /** how well our scouts know each player, 0-100 */
  knowledge: Record<number, number>;
  scouts: ScoutAssignment[];
  shortlist: number[];
  log: TransferLogEntry[];
  /** negotiation patience per player id (club talks and contract talks) */
  talks: Record<number, { club: number; player: number; blockedUntil?: number }>;
}
