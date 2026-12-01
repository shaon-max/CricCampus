/**
 * CricCampus scoring engine — domain types.
 *
 * The engine is event-sourced: a match's state is ALWAYS the result of
 * replaying its ordered list of ScoringEvents against its MatchConfig.
 * Nothing is stored as a running total that could drift from the events.
 */

export type PlayerId = string;
export type TeamId = string;

export type BallType = 'LEGAL' | 'WIDE' | 'NO_BALL';
export type ExtraKind = 'BYE' | 'LEG_BYE';

export type DismissalType =
  | 'BOWLED'
  | 'CAUGHT'
  | 'LBW'
  | 'RUN_OUT'
  | 'STUMPED'
  | 'HIT_WICKET'
  | 'OBSTRUCTING_THE_FIELD'
  | 'HIT_BALL_TWICE';

export type RetirementKind = 'RETIRED_HURT' | 'RETIRED_OUT';

export interface TeamConfig {
  id: TeamId;
  name: string;
  /** Playing XI (or playing N). When given, every batter/bowler is validated against it. */
  players?: PlayerId[];
}

export interface MatchConfig {
  oversPerInnings: number;
  /** Default 6. */
  ballsPerOver?: number;
  /** Used for the all-out rule when team.players is not supplied. Default 11. */
  playersPerSide?: number;
  /** Penalty for a wide. Default 1. */
  wideRuns?: number;
  /** Penalty for a no-ball. Default 1. */
  noBallRuns?: number;
  /** Free hit after every no-ball. Default true. */
  freeHitOnNoBall?: boolean;
  /** Max overs one bowler may bowl. null/undefined = unlimited. */
  maxOversPerBowler?: number | null;
  /** MCC 2022 Law 18.11: after a catch the new batter takes strike. Default true. */
  caughtNewBatterOnStrike?: boolean;
  teams: [TeamConfig, TeamConfig];
}

export type NormalizedConfig = Required<Omit<MatchConfig, 'maxOversPerBowler'>> & {
  maxOversPerBowler: number | null;
};

export interface Wicket {
  type: DismissalType;
  playerOutId: PlayerId;
  /** Catcher, wicketkeeper (stumping) or run-out fielder(s). First entry is credited. */
  fielderIds?: PlayerId[];
}

/** Optional metadata every event may carry; ignored by the engine's maths. */
export interface EventMeta {
  id?: string;
  createdBy?: string;
  createdAt?: string;
}

export interface StartInningsEvent extends EventMeta {
  type: 'START_INNINGS';
  battingTeamId: TeamId;
  strikerId: PlayerId;
  nonStrikerId: PlayerId;
  bowlerId: PlayerId;
}

export interface DeliveryEvent extends EventMeta {
  type: 'DELIVERY';
  ballType: BallType;
  /** Runs credited to the striker off the bat. Must be 0 for a wide. */
  batRuns: number;
  /**
   * Runs run (or boundary allowance) NOT off the bat.
   *  - On a WIDE they are all wides (on top of the wide penalty).
   *  - On LEGAL / NO_BALL they are byes or leg-byes (extraKind required).
   */
  extraRuns?: number;
  extraKind?: ExtraKind;
  /** Was this a boundary (no physical running)? Defaults: 4/6 off the bat, or 4 extras. */
  isBoundary?: boolean;
  /**
   * Override: did the batters end up at swapped ends? Default: odd number of runs
   * physically run. Needed for rare cases (e.g. run-out after crossing).
   */
  crossed?: boolean;
  wicket?: Wicket;
}

export interface NewBatterEvent extends EventMeta {
  type: 'NEW_BATTER';
  batterId: PlayerId;
}

export interface NewOverEvent extends EventMeta {
  type: 'NEW_OVER';
  bowlerId: PlayerId;
}

/** Bowler unable to finish an over (Law 17.8). */
export interface ChangeBowlerMidOverEvent extends EventMeta {
  type: 'CHANGE_BOWLER_MID_OVER';
  bowlerId: PlayerId;
}

export interface RetireEvent extends EventMeta {
  type: 'RETIRE';
  batterId: PlayerId;
  kind: RetirementKind;
}

/** Penalty runs awarded to the batting side (Law 41). */
export interface PenaltyEvent extends EventMeta {
  type: 'PENALTY';
  runs: number;
  reason?: string;
}

export interface EndInningsEvent extends EventMeta {
  type: 'END_INNINGS';
  reason: 'DECLARED' | 'NO_BATTERS_AVAILABLE' | 'OTHER';
}

export interface AbandonMatchEvent extends EventMeta {
  type: 'ABANDON_MATCH';
  reason?: string;
}

export type ScoringEvent =
  | StartInningsEvent
  | DeliveryEvent
  | NewBatterEvent
  | NewOverEvent
  | ChangeBowlerMidOverEvent
  | RetireEvent
  | PenaltyEvent
  | EndInningsEvent
  | AbandonMatchEvent;

// ---------------------------------------------------------------- state

export interface Dismissal {
  type: DismissalType | 'RETIRED_OUT';
  bowlerId: PlayerId | null; // only when credited to the bowler
  fielderIds: PlayerId[];
}

export interface BatterLine {
  playerId: PlayerId;
  order: number;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  dots: number;
  status: 'NOT_OUT' | 'OUT' | 'RETIRED_HURT';
  dismissal: Dismissal | null;
}

export interface BowlerLine {
  playerId: PlayerId;
  legalBalls: number;
  runs: number;
  wickets: number;
  maidens: number;
  wides: number;
  noBalls: number;
  dots: number;
  foursConceded: number;
  sixesConceded: number;
}

export interface FieldingLine {
  playerId: PlayerId;
  catches: number;
  runOuts: number;
  stumpings: number;
}

export interface Extras {
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  penalties: number;
}

export interface Partnership {
  forWicket: number;
  batter1Id: PlayerId;
  batter2Id: PlayerId;
  runs: number;
  balls: number;
  batter1Runs: number;
  batter2Runs: number;
  active: boolean;
}

export interface FallOfWicket {
  wicketNumber: number;
  runs: number;
  legalBalls: number;
  playerOutId: PlayerId;
}

export interface BallSummary {
  eventIndex: number;
  label: string;
  totalRuns: number;
  legal: boolean;
  wicket: boolean;
  bowlerId: PlayerId;
  strikerId: PlayerId;
}

export interface OverRecord {
  overNumber: number; // 0-based
  bowlerId: PlayerId; // bowler who is bowling / finished it
  bowlerIds: PlayerId[]; // >1 when bowler changed mid-over
  balls: BallSummary[];
  legalBalls: number;
  runsConcededByBowler: number;
  totalRuns: number;
  wickets: number;
  completed: boolean;
}

export type InningsEndReason =
  | 'ALL_OUT'
  | 'OVERS_COMPLETE'
  | 'TARGET_REACHED'
  | 'DECLARED'
  | 'NO_BATTERS_AVAILABLE'
  | 'ABANDONED'
  | 'OTHER';

export interface InningsState {
  number: number; // 1-based
  battingTeamId: TeamId;
  bowlingTeamId: TeamId;
  teamSize: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  extras: Extras;
  target: number | null;
  batters: Record<PlayerId, BatterLine>;
  battingOrder: PlayerId[];
  bowlers: Record<PlayerId, BowlerLine>;
  bowlingOrder: PlayerId[];
  fielding: Record<PlayerId, FieldingLine>;
  strikerId: PlayerId | null;
  nonStrikerId: PlayerId | null;
  bowlerId: PlayerId | null;
  lastOverBowlerId: PlayerId | null;
  pendingNewBatter: 'STRIKER' | 'NON_STRIKER' | null;
  pendingNewOver: boolean;
  freeHit: boolean;
  overs: OverRecord[];
  partnerships: Partnership[];
  fallOfWickets: FallOfWicket[];
  status: 'IN_PROGRESS' | 'COMPLETED';
  endReason: InningsEndReason | null;
}

export type MatchResult =
  | {
      type: 'WIN';
      winnerTeamId: TeamId;
      loserTeamId: TeamId;
      by: 'RUNS' | 'WICKETS';
      margin: number;
      ballsRemaining: number | null;
      text: string;
    }
  | { type: 'TIE'; text: string }
  | { type: 'NO_RESULT'; text: string };

export type MatchStatus = 'NOT_STARTED' | 'LIVE' | 'INNINGS_BREAK' | 'COMPLETED' | 'ABANDONED';

export interface MatchState {
  config: NormalizedConfig;
  status: MatchStatus;
  innings: InningsState[];
  result: MatchResult | null;
  eventCount: number;
}
