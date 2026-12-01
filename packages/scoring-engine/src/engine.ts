import { ScoringError } from './errors';
import type {
  BallSummary,
  BatterLine,
  BowlerLine,
  DeliveryEvent,
  DismissalType,
  FieldingLine,
  InningsEndReason,
  InningsState,
  MatchConfig,
  MatchResult,
  MatchState,
  NormalizedConfig,
  OverRecord,
  PlayerId,
  ScoringEvent,
  StartInningsEvent,
  TeamId,
} from './types';

/** Dismissals credited to the bowler (Law 32–39 conventions). */
export const BOWLER_CREDITED: ReadonlySet<DismissalType> = new Set<DismissalType>([
  'BOWLED',
  'CAUGHT',
  'LBW',
  'STUMPED',
  'HIT_WICKET',
]);

/** Only these dismissals are possible off a no-ball or on a free hit. */
const ALLOWED_OFF_NO_BALL: ReadonlySet<DismissalType> = new Set<DismissalType>([
  'RUN_OUT',
  'OBSTRUCTING_THE_FIELD',
  'HIT_BALL_TWICE',
]);

/** Only these dismissals are possible off a wide. */
const ALLOWED_OFF_WIDE: ReadonlySet<DismissalType> = new Set<DismissalType>([
  'RUN_OUT',
  'STUMPED',
  'HIT_WICKET',
  'OBSTRUCTING_THE_FIELD',
]);

/** Dismissals where no runs can be scored except the wide/no-ball penalty. */
const NO_RUNS_DISMISSALS: ReadonlySet<DismissalType> = new Set<DismissalType>([
  'BOWLED',
  'CAUGHT',
  'LBW',
  'STUMPED',
  'HIT_WICKET',
]);

/** Dismissals in which only the striker can be out. */
const STRIKER_ONLY: ReadonlySet<DismissalType> = new Set<DismissalType>([
  'BOWLED',
  'CAUGHT',
  'LBW',
  'STUMPED',
  'HIT_WICKET',
  'HIT_BALL_TWICE',
]);

const isNonNegInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0;

// ------------------------------------------------------------------ config

export function normalizeConfig(cfg: MatchConfig): NormalizedConfig {
  const fail = (m: string): never => {
    throw new ScoringError('INVALID_CONFIG', m);
  };
  if (!Number.isInteger(cfg.oversPerInnings) || cfg.oversPerInnings < 1 || cfg.oversPerInnings > 50) {
    fail('oversPerInnings must be an integer between 1 and 50');
  }
  const ballsPerOver = cfg.ballsPerOver ?? 6;
  if (!Number.isInteger(ballsPerOver) || ballsPerOver < 1 || ballsPerOver > 10) fail('ballsPerOver must be 1–10');
  const playersPerSide = cfg.playersPerSide ?? 11;
  if (!Number.isInteger(playersPerSide) || playersPerSide < 2) fail('playersPerSide must be ≥ 2');
  if (!cfg.teams || cfg.teams.length !== 2) fail('Exactly two teams are required');
  const [a, b] = cfg.teams;
  if (!a.id || !b.id || a.id === b.id) fail('Teams must have distinct ids');
  const seen = new Set<string>();
  for (const t of cfg.teams) {
    if (t.players) {
      if (t.players.length < 2) fail(`Team ${t.name} needs at least 2 players`);
      for (const p of t.players) {
        if (seen.has(p)) fail(`Player ${p} appears more than once across the two squads`);
        seen.add(p);
      }
    }
  }
  const max = cfg.maxOversPerBowler ?? null;
  if (max !== null && (!Number.isInteger(max) || max < 1)) fail('maxOversPerBowler must be a positive integer');
  return {
    oversPerInnings: cfg.oversPerInnings,
    ballsPerOver,
    playersPerSide,
    wideRuns: cfg.wideRuns ?? 1,
    noBallRuns: cfg.noBallRuns ?? 1,
    freeHitOnNoBall: cfg.freeHitOnNoBall ?? true,
    maxOversPerBowler: max,
    caughtNewBatterOnStrike: cfg.caughtNewBatterOnStrike ?? true,
    teams: [a, b],
  };
}

export function createMatch(cfg: MatchConfig): MatchState {
  return { config: normalizeConfig(cfg), status: 'NOT_STARTED', innings: [], result: null, eventCount: 0 };
}

// ------------------------------------------------------------------ public API

/** Pure: returns a new state with the event applied. Throws ScoringError if invalid. */
export function applyEvent(state: MatchState, event: ScoringEvent): MatchState {
  const next = structuredClone(state);
  applyInPlace(next, event, state.eventCount);
  return next;
}

/** Rebuild the full match state from its event log. The single source of truth. */
export interface ReplayHooks {
  /** Called with the (mutable, do not modify) state just BEFORE event i is applied. */
  before?: (state: MatchState, event: ScoringEvent, index: number) => void;
  /** Called just AFTER event i is applied. */
  after?: (state: MatchState, event: ScoringEvent, index: number) => void;
}

export function replay(cfg: MatchConfig, events: readonly ScoringEvent[], hooks: ReplayHooks = {}): MatchState {
  const state = createMatch(cfg);
  events.forEach((ev, i) => {
    try {
      hooks.before?.(state, ev, i);
      applyInPlace(state, ev, i);
      hooks.after?.(state, ev, i);
    } catch (e) {
      if (e instanceof ScoringError) throw new ScoringError(e.code, `Event #${i}: ${e.message}`, i);
      throw e;
    }
  });
  return state;
}

/** Remove the last event and recompute. */
export function undoLast(cfg: MatchConfig, events: readonly ScoringEvent[]) {
  if (events.length === 0) throw new ScoringError('INVALID_EVENT', 'Nothing to undo');
  const nextEvents = events.slice(0, -1);
  return { events: nextEvents, state: replay(cfg, nextEvents) };
}

/**
 * Replace the event at `index` and recompute everything after it.
 * Rejected (throws) if the corrected history becomes invalid — e.g. editing a
 * ball so the over ends earlier, making a later NEW_OVER/DELIVERY illegal.
 */
export function editEvent(cfg: MatchConfig, events: readonly ScoringEvent[], index: number, replacement: ScoringEvent) {
  if (index < 0 || index >= events.length) throw new ScoringError('INVALID_EVENT', 'Event index out of range');
  const nextEvents = events.slice();
  nextEvents[index] = replacement;
  return { events: nextEvents, state: replay(cfg, nextEvents) };
}

// ------------------------------------------------------------------ internals

function currentInnings(state: MatchState): InningsState {
  const inn = state.innings[state.innings.length - 1];
  if (!inn || inn.status !== 'IN_PROGRESS') {
    throw new ScoringError('INNINGS_NOT_IN_PROGRESS', 'No innings is in progress');
  }
  return inn;
}

function teamPlayers(state: MatchState, teamId: TeamId): PlayerId[] | undefined {
  return state.config.teams.find((t) => t.id === teamId)?.players;
}

function assertInTeam(state: MatchState, teamId: TeamId, playerId: PlayerId, role: string) {
  if (!playerId) throw new ScoringError('INVALID_PLAYER', `${role} id is required`);
  const players = teamPlayers(state, teamId);
  if (players && !players.includes(playerId)) {
    throw new ScoringError('INVALID_PLAYER', `${role} ${playerId} is not in the playing squad of team ${teamId}`);
  }
}

function batter(inn: InningsState, id: PlayerId): BatterLine {
  let b = inn.batters[id];
  if (!b) {
    b = { playerId: id, order: inn.battingOrder.length + 1, runs: 0, balls: 0, fours: 0, sixes: 0, dots: 0, status: 'NOT_OUT', dismissal: null };
    inn.batters[id] = b;
    inn.battingOrder.push(id);
  }
  return b;
}

function bowler(inn: InningsState, id: PlayerId): BowlerLine {
  let b = inn.bowlers[id];
  if (!b) {
    b = { playerId: id, legalBalls: 0, runs: 0, wickets: 0, maidens: 0, wides: 0, noBalls: 0, dots: 0, foursConceded: 0, sixesConceded: 0 };
    inn.bowlers[id] = b;
    inn.bowlingOrder.push(id);
  }
  return b;
}

function fielder(inn: InningsState, id: PlayerId): FieldingLine {
  let f = inn.fielding[id];
  if (!f) {
    f = { playerId: id, catches: 0, runOuts: 0, stumpings: 0 };
    inn.fielding[id] = f;
  }
  return f;
}

function startOver(inn: InningsState, bowlerId: PlayerId) {
  const over: OverRecord = {
    overNumber: inn.overs.length,
    bowlerId,
    bowlerIds: [bowlerId],
    balls: [],
    legalBalls: 0,
    runsConcededByBowler: 0,
    totalRuns: 0,
    wickets: 0,
    completed: false,
  };
  inn.overs.push(over);
  inn.bowlerId = bowlerId;
  inn.pendingNewOver = false;
  bowler(inn, bowlerId);
}

function startPartnership(inn: InningsState) {
  if (!inn.strikerId || !inn.nonStrikerId) return;
  inn.partnerships.push({
    forWicket: inn.wickets + 1,
    batter1Id: inn.strikerId,
    batter2Id: inn.nonStrikerId,
    runs: 0,
    balls: 0,
    batter1Runs: 0,
    batter2Runs: 0,
    active: true,
  });
}

function activePartnership(inn: InningsState) {
  const p = inn.partnerships[inn.partnerships.length - 1];
  return p && p.active ? p : null;
}

function completedOversBy(inn: InningsState, bowlerId: PlayerId, bpo: number): number {
  return inn.overs.filter((o) => o.completed && o.bowlerId === bowlerId && o.bowlerIds.length === 1).length +
    // split overs: count balls instead
    Math.floor(
      inn.overs
        .filter((o) => o.bowlerIds.length > 1 && o.bowlerIds.includes(bowlerId))
        .reduce((s, o) => s + o.balls.filter((b) => b.legal && b.bowlerId === bowlerId).length, 0) / bpo,
    );
}

function applyInPlace(state: MatchState, ev: ScoringEvent, index: number) {
  if (state.status === 'COMPLETED' || state.status === 'ABANDONED') {
    throw new ScoringError('MATCH_FINISHED', 'Match is already finished');
  }
  switch (ev.type) {
    case 'START_INNINGS':
      startInnings(state, ev);
      break;
    case 'DELIVERY':
      delivery(state, ev, index);
      break;
    case 'NEW_BATTER':
      newBatter(state, ev.batterId);
      break;
    case 'NEW_OVER':
      newOver(state, ev.bowlerId);
      break;
    case 'CHANGE_BOWLER_MID_OVER':
      changeBowlerMidOver(state, ev.bowlerId);
      break;
    case 'RETIRE':
      retire(state, ev.batterId, ev.kind);
      break;
    case 'PENALTY': {
      const inn = currentInnings(state);
      if (!Number.isInteger(ev.runs) || ev.runs < 1 || ev.runs > 10) throw new ScoringError('INVALID_RUNS', 'Penalty runs must be 1–10');
      inn.runs += ev.runs;
      inn.extras.penalties += ev.runs;
      const p = activePartnership(inn);
      if (p) p.runs += ev.runs;
      checkInningsEnd(state, inn);
      break;
    }
    case 'END_INNINGS': {
      const inn = currentInnings(state);
      completeInnings(state, inn, ev.reason);
      break;
    }
    case 'ABANDON_MATCH': {
      const inn = state.innings[state.innings.length - 1];
      if (inn && inn.status === 'IN_PROGRESS') {
        inn.status = 'COMPLETED';
        inn.endReason = 'ABANDONED';
      }
      state.status = 'ABANDONED';
      state.result = { type: 'NO_RESULT', text: 'No result (match abandoned)' };
      break;
    }
    default: {
      const t: never = ev;
      throw new ScoringError('INVALID_EVENT', `Unknown event type ${(t as { type: string }).type}`);
    }
  }
  state.eventCount = index + 1;
}

function startInnings(state: MatchState, ev: StartInningsEvent) {
  const n = state.innings.length;
  if (n === 0 && state.status !== 'NOT_STARTED') throw new ScoringError('INVALID_EVENT', 'Match already started');
  if (n === 1 && state.status !== 'INNINGS_BREAK') throw new ScoringError('INVALID_EVENT', 'First innings is not complete');
  if (n >= 2) throw new ScoringError('INVALID_EVENT', 'Both innings already played (super over not yet supported)');

  const teams = state.config.teams;
  const batting = teams.find((t) => t.id === ev.battingTeamId);
  if (!batting) throw new ScoringError('INVALID_EVENT', `Unknown batting team ${ev.battingTeamId}`);
  if (n === 1 && state.innings[0].battingTeamId === ev.battingTeamId) {
    throw new ScoringError('INVALID_EVENT', 'The same team cannot bat in both innings');
  }
  const bowlingTeamId = teams.find((t) => t.id !== ev.battingTeamId)!.id;
  if (ev.strikerId === ev.nonStrikerId) throw new ScoringError('INVALID_PLAYER', 'Striker and non-striker must be different');
  assertInTeam(state, ev.battingTeamId, ev.strikerId, 'Striker');
  assertInTeam(state, ev.battingTeamId, ev.nonStrikerId, 'Non-striker');
  assertInTeam(state, bowlingTeamId, ev.bowlerId, 'Bowler');

  const inn: InningsState = {
    number: n + 1,
    battingTeamId: ev.battingTeamId,
    bowlingTeamId,
    teamSize: batting.players?.length ?? state.config.playersPerSide,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalties: 0 },
    target: n === 1 ? state.innings[0].runs + 1 : null,
    batters: {},
    battingOrder: [],
    bowlers: {},
    bowlingOrder: [],
    fielding: {},
    strikerId: ev.strikerId,
    nonStrikerId: ev.nonStrikerId,
    bowlerId: null,
    lastOverBowlerId: null,
    pendingNewBatter: null,
    pendingNewOver: false,
    freeHit: false,
    overs: [],
    partnerships: [],
    fallOfWickets: [],
    status: 'IN_PROGRESS',
    endReason: null,
  };
  batter(inn, ev.strikerId);
  batter(inn, ev.nonStrikerId);
  startOver(inn, ev.bowlerId);
  startPartnership(inn);
  state.innings.push(inn);
  state.status = 'LIVE';
}

function validateDelivery(ev: DeliveryEvent) {
  const extraRuns = ev.extraRuns ?? 0;
  if (!['LEGAL', 'WIDE', 'NO_BALL'].includes(ev.ballType)) throw new ScoringError('INVALID_EVENT', 'Invalid ballType');
  if (!isNonNegInt(ev.batRuns) || ev.batRuns > 7) throw new ScoringError('INVALID_RUNS', 'batRuns must be an integer 0–7');
  if (!isNonNegInt(extraRuns) || extraRuns > 7) throw new ScoringError('INVALID_RUNS', 'extraRuns must be an integer 0–7');
  if (ev.ballType === 'WIDE') {
    if (ev.batRuns !== 0) throw new ScoringError('INVALID_RUNS', 'A wide cannot have runs off the bat');
    if (ev.extraKind) throw new ScoringError('INVALID_EVENT', 'Runs off a wide are wides, not byes/leg-byes');
  } else {
    if (extraRuns > 0 && !ev.extraKind) throw new ScoringError('INVALID_EVENT', 'extraKind (BYE or LEG_BYE) is required when extraRuns > 0');
    if (extraRuns === 0 && ev.extraKind) throw new ScoringError('INVALID_EVENT', 'extraKind given but extraRuns is 0');
    if (ev.batRuns > 0 && extraRuns > 0) throw new ScoringError('INVALID_RUNS', 'Runs cannot be both off the bat and byes/leg-byes on one delivery');
  }
}

function delivery(state: MatchState, ev: DeliveryEvent, index: number) {
  const inn = currentInnings(state);
  const cfg = state.config;
  if (inn.pendingNewBatter) throw new ScoringError('NEW_BATTER_REQUIRED', 'A new batter must come in before the next delivery');
  if (inn.pendingNewOver || !inn.bowlerId) throw new ScoringError('NEW_BOWLER_REQUIRED', 'Select the bowler for the next over');
  if (!inn.strikerId || !inn.nonStrikerId) throw new ScoringError('NEW_BATTER_REQUIRED', 'Two batters must be at the crease');
  validateDelivery(ev);

  const extraRuns = ev.extraRuns ?? 0;
  const legal = ev.ballType === 'LEGAL';
  const wicket = ev.wicket;

  // ---- dismissal validation (before mutating anything)
  if (wicket) {
    if (!wicket.type) throw new ScoringError('INVALID_DISMISSAL', 'Dismissal type required');
    if (wicket.playerOutId !== inn.strikerId && wicket.playerOutId !== inn.nonStrikerId) {
      throw new ScoringError('INVALID_DISMISSAL', 'Dismissed player is not at the crease');
    }
    if (STRIKER_ONLY.has(wicket.type) && wicket.playerOutId !== inn.strikerId) {
      throw new ScoringError('INVALID_DISMISSAL', `${wicket.type} can only dismiss the striker`);
    }
    if (ev.ballType === 'NO_BALL' && !ALLOWED_OFF_NO_BALL.has(wicket.type)) {
      throw new ScoringError('INVALID_DISMISSAL', `${wicket.type} is not possible off a no-ball`);
    }
    if (ev.ballType === 'WIDE' && !ALLOWED_OFF_WIDE.has(wicket.type)) {
      throw new ScoringError('INVALID_DISMISSAL', `${wicket.type} is not possible off a wide`);
    }
    if (inn.freeHit && legal && !ALLOWED_OFF_NO_BALL.has(wicket.type)) {
      throw new ScoringError('INVALID_DISMISSAL', `${wicket.type} is not possible on a free hit`);
    }
    if (NO_RUNS_DISMISSALS.has(wicket.type) && (ev.batRuns > 0 || extraRuns > 0)) {
      throw new ScoringError('INVALID_RUNS', `No runs can be scored on a ${wicket.type} dismissal`);
    }
    if ((wicket.type === 'CAUGHT' || wicket.type === 'STUMPED') && !wicket.fielderIds?.length) {
      throw new ScoringError('INVALID_DISMISSAL', `${wicket.type} requires the fielder/wicketkeeper`);
    }
    for (const f of wicket.fielderIds ?? []) assertInTeam(state, inn.bowlingTeamId, f, 'Fielder');
  }

  // ---- run allocation
  let wides = 0, noBalls = 0, byes = 0, legByes = 0;
  if (ev.ballType === 'WIDE') wides = cfg.wideRuns + extraRuns;
  if (ev.ballType === 'NO_BALL') noBalls = cfg.noBallRuns;
  if (ev.ballType !== 'WIDE' && extraRuns > 0) {
    if (ev.extraKind === 'BYE') byes = extraRuns;
    else legByes = extraRuns;
  }
  const total = ev.batRuns + wides + noBalls + byes + legByes;
  const bowlerConceded = ev.batRuns + wides + noBalls; // byes/leg-byes never charged to bowler

  const isBoundary = ev.isBoundary ?? (ev.batRuns === 4 || ev.batRuns === 6 || (ev.batRuns === 0 && extraRuns === 4));
  const runsRun = isBoundary ? 0 : ev.batRuns + extraRuns;
  const crossed = ev.crossed ?? runsRun % 2 === 1;

  const strikerId = inn.strikerId;
  const bowlerId = inn.bowlerId;
  const striker = batter(inn, strikerId);
  const bwl = bowler(inn, bowlerId);
  const over = inn.overs[inn.overs.length - 1];

  // ---- batter
  if (ev.ballType !== 'WIDE') {
    striker.balls += 1;
    striker.runs += ev.batRuns;
    if (ev.batRuns === 0) striker.dots += 1;
    if (isBoundary && ev.batRuns === 4) striker.fours += 1;
    if (isBoundary && ev.batRuns === 6) striker.sixes += 1;
  }

  // ---- bowler
  bwl.runs += bowlerConceded;
  if (legal) bwl.legalBalls += 1;
  if (ev.ballType === 'WIDE') bwl.wides += 1;
  if (ev.ballType === 'NO_BALL') bwl.noBalls += 1;
  if (legal && bowlerConceded === 0) bwl.dots += 1;
  if (isBoundary && ev.batRuns === 4) bwl.foursConceded += 1;
  if (isBoundary && ev.batRuns === 6) bwl.sixesConceded += 1;

  // ---- team
  inn.runs += total;
  if (legal) inn.legalBalls += 1;
  inn.extras.wides += wides;
  inn.extras.noBalls += noBalls;
  inn.extras.byes += byes;
  inn.extras.legByes += legByes;

  // ---- partnership
  const p = activePartnership(inn);
  if (p) {
    p.runs += total;
    if (legal) p.balls += 1;
    if (p.batter1Id === strikerId) p.batter1Runs += ev.batRuns;
    else p.batter2Runs += ev.batRuns;
  }

  // ---- over record
  over.legalBalls += legal ? 1 : 0;
  over.runsConcededByBowler += bowlerConceded;
  over.totalRuns += total;
  const summary: BallSummary = {
    eventIndex: index,
    label: ballLabel(ev, total, wides, byes, legByes),
    totalRuns: total,
    legal,
    wicket: !!wicket,
    bowlerId,
    strikerId,
  };
  over.balls.push(summary);

  // ---- ends after running
  let s: PlayerId | null = inn.strikerId;
  let ns: PlayerId | null = inn.nonStrikerId;
  if (crossed) [s, ns] = [ns, s];

  // ---- wicket
  let vacancy: 'STRIKER' | 'NON_STRIKER' | null = null;
  if (wicket) {
    const out = batter(inn, wicket.playerOutId);
    const credited = BOWLER_CREDITED.has(wicket.type);
    out.status = 'OUT';
    out.dismissal = { type: wicket.type, bowlerId: credited ? bowlerId : null, fielderIds: wicket.fielderIds ?? [] };
    if (credited) bwl.wickets += 1;
    const f0 = wicket.fielderIds?.[0];
    if (f0) {
      if (wicket.type === 'CAUGHT') fielder(inn, f0).catches += 1;
      else if (wicket.type === 'STUMPED') fielder(inn, f0).stumpings += 1;
      else if (wicket.type === 'RUN_OUT') fielder(inn, f0).runOuts += 1;
    }
    inn.wickets += 1;
    over.wickets += 1;
    inn.fallOfWickets.push({ wicketNumber: inn.wickets, runs: inn.runs, legalBalls: inn.legalBalls, playerOutId: out.playerId });
    if (p) p.active = false;

    if (wicket.type === 'CAUGHT' && cfg.caughtNewBatterOnStrike) {
      const survivor = wicket.playerOutId === inn.strikerId ? inn.nonStrikerId : inn.strikerId;
      s = null;
      ns = survivor;
      vacancy = 'STRIKER';
    } else if (s === wicket.playerOutId) {
      s = null;
      vacancy = 'STRIKER';
    } else {
      ns = null;
      vacancy = 'NON_STRIKER';
    }
  }

  // ---- free hit carries through wides; set by a no-ball
  inn.freeHit = (ev.ballType === 'NO_BALL' && cfg.freeHitOnNoBall) || (inn.freeHit && ev.ballType === 'WIDE');

  // ---- over completion
  if (legal && over.legalBalls === cfg.ballsPerOver) {
    over.completed = true;
    if (over.runsConcededByBowler === 0 && over.bowlerIds.length === 1) bwl.maidens += 1;
    [s, ns] = [ns, s];
    if (vacancy) vacancy = vacancy === 'STRIKER' ? 'NON_STRIKER' : 'STRIKER';
    inn.lastOverBowlerId = bowlerId;
    inn.bowlerId = null;
    inn.pendingNewOver = true;
  }

  inn.strikerId = s;
  inn.nonStrikerId = ns;
  inn.pendingNewBatter = vacancy;

  checkInningsEnd(state, inn);
}

function ballLabel(ev: DeliveryEvent, total: number, wides: number, byes: number, legByes: number): string {
  let base: string;
  if (ev.ballType === 'WIDE') base = `${wides}wd`;
  else if (ev.ballType === 'NO_BALL') base = `${total}nb`;
  else if (byes) base = `${byes}b`;
  else if (legByes) base = `${legByes}lb`;
  else base = String(ev.batRuns);
  if (!ev.wicket) return base;
  return base === '0' ? 'W' : `${base}+W`;
}

function newBatter(state: MatchState, batterId: PlayerId) {
  const inn = currentInnings(state);
  if (!inn.pendingNewBatter) throw new ScoringError('NO_NEW_BATTER_EXPECTED', 'No batter is needed right now');
  assertInTeam(state, inn.battingTeamId, batterId, 'Batter');
  if (batterId === inn.strikerId || batterId === inn.nonStrikerId) {
    throw new ScoringError('INVALID_PLAYER', 'That batter is already at the crease');
  }
  const existing = inn.batters[batterId];
  if (existing && existing.status === 'OUT') throw new ScoringError('INVALID_PLAYER', 'That batter is already out');
  const line = batter(inn, batterId);
  line.status = 'NOT_OUT'; // returning retired-hurt batter resumes
  if (inn.pendingNewBatter === 'STRIKER') inn.strikerId = batterId;
  else inn.nonStrikerId = batterId;
  inn.pendingNewBatter = null;
  startPartnership(inn);
}

function newOver(state: MatchState, bowlerId: PlayerId) {
  const inn = currentInnings(state);
  if (!inn.pendingNewOver) throw new ScoringError('NO_NEW_OVER_EXPECTED', 'The current over is not finished');
  assertInTeam(state, inn.bowlingTeamId, bowlerId, 'Bowler');
  if (bowlerId === inn.lastOverBowlerId) {
    throw new ScoringError('CONSECUTIVE_OVERS', 'A bowler cannot bowl two consecutive overs');
  }
  const max = state.config.maxOversPerBowler;
  if (max !== null && completedOversBy(inn, bowlerId, state.config.ballsPerOver) >= max) {
    throw new ScoringError('BOWLER_QUOTA_EXCEEDED', `Bowler has already bowled the maximum of ${max} overs`);
  }
  startOver(inn, bowlerId);
}

function changeBowlerMidOver(state: MatchState, bowlerId: PlayerId) {
  const inn = currentInnings(state);
  if (inn.pendingNewOver || !inn.bowlerId) throw new ScoringError('INVALID_EVENT', 'No over is in progress; use NEW_OVER');
  assertInTeam(state, inn.bowlingTeamId, bowlerId, 'Bowler');
  if (bowlerId === inn.bowlerId) throw new ScoringError('INVALID_PLAYER', 'That bowler is already bowling');
  if (bowlerId === inn.lastOverBowlerId) {
    throw new ScoringError('CONSECUTIVE_OVERS', 'The replacement cannot be the bowler of the previous over');
  }
  const over = inn.overs[inn.overs.length - 1];
  over.bowlerIds.push(bowlerId);
  over.bowlerId = bowlerId;
  inn.bowlerId = bowlerId;
  bowler(inn, bowlerId);
}

function retire(state: MatchState, batterId: PlayerId, kind: 'RETIRED_HURT' | 'RETIRED_OUT') {
  const inn = currentInnings(state);
  if (inn.pendingNewBatter) throw new ScoringError('NEW_BATTER_REQUIRED', 'Fill the existing vacancy first');
  if (batterId !== inn.strikerId && batterId !== inn.nonStrikerId) {
    throw new ScoringError('INVALID_PLAYER', 'Only a batter at the crease can retire');
  }
  const line = batter(inn, batterId);
  const p = activePartnership(inn);
  if (p) p.active = false;
  if (kind === 'RETIRED_HURT') {
    line.status = 'RETIRED_HURT';
  } else {
    line.status = 'OUT';
    line.dismissal = { type: 'RETIRED_OUT', bowlerId: null, fielderIds: [] };
    inn.wickets += 1;
    inn.fallOfWickets.push({ wicketNumber: inn.wickets, runs: inn.runs, legalBalls: inn.legalBalls, playerOutId: batterId });
  }
  if (batterId === inn.strikerId) {
    inn.strikerId = null;
    inn.pendingNewBatter = 'STRIKER';
  } else {
    inn.nonStrikerId = null;
    inn.pendingNewBatter = 'NON_STRIKER';
  }
  checkInningsEnd(state, inn);
}

function checkInningsEnd(state: MatchState, inn: InningsState) {
  if (inn.status !== 'IN_PROGRESS') return;
  let reason: InningsEndReason | null = null;
  if (inn.target !== null && inn.runs >= inn.target) reason = 'TARGET_REACHED';
  else if (inn.wickets >= inn.teamSize - 1) reason = 'ALL_OUT';
  else if (inn.legalBalls >= state.config.oversPerInnings * state.config.ballsPerOver) reason = 'OVERS_COMPLETE';
  if (reason) completeInnings(state, inn, reason);
}

function completeInnings(state: MatchState, inn: InningsState, reason: InningsEndReason) {
  inn.status = 'COMPLETED';
  inn.endReason = reason;
  inn.pendingNewBatter = null;
  inn.pendingNewOver = false;
  inn.bowlerId = null;
  const p = activePartnership(inn);
  if (p) p.active = false;
  if (inn.number === 1) {
    state.status = 'INNINGS_BREAK';
  } else {
    state.status = 'COMPLETED';
    state.result = computeResult(state);
  }
}

export function computeResult(state: MatchState): MatchResult {
  const [i1, i2] = state.innings;
  const name = (id: TeamId) => state.config.teams.find((t) => t.id === id)!.name;
  if (!i1 || !i2 || i2.status !== 'COMPLETED') return { type: 'NO_RESULT', text: 'No result' };
  if (i2.target !== null && i2.runs >= i2.target) {
    const margin = i2.teamSize - 1 - i2.wickets;
    const ballsRemaining = state.config.oversPerInnings * state.config.ballsPerOver - i2.legalBalls;
    return {
      type: 'WIN',
      winnerTeamId: i2.battingTeamId,
      loserTeamId: i1.battingTeamId,
      by: 'WICKETS',
      margin,
      ballsRemaining,
      text: `${name(i2.battingTeamId)} won by ${margin} wicket${margin === 1 ? '' : 's'}` +
        (ballsRemaining > 0 ? ` (${ballsRemaining} ball${ballsRemaining === 1 ? '' : 's'} left)` : ''),
    };
  }
  if (i2.runs === i1.runs) return { type: 'TIE', text: 'Match tied' };
  const margin = i1.runs - i2.runs;
  return {
    type: 'WIN',
    winnerTeamId: i1.battingTeamId,
    loserTeamId: i2.battingTeamId,
    by: 'RUNS',
    margin,
    ballsRemaining: null,
    text: `${name(i1.battingTeamId)} won by ${margin} run${margin === 1 ? '' : 's'}`,
  };
}
