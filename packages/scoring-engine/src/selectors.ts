import type { BallSummary, InningsState, MatchState, Partnership } from './types';

/** "8.4" style over notation from legal balls. */
export function oversString(legalBalls: number, ballsPerOver = 6): string {
  return `${Math.floor(legalBalls / ballsPerOver)}.${legalBalls % ballsPerOver}`;
}

/** True overs as a decimal (8.4 overs → 8.6667). Use for every rate calculation. */
export function oversDecimal(legalBalls: number, ballsPerOver = 6): number {
  return legalBalls / ballsPerOver;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function currentRunRate(inn: InningsState, ballsPerOver = 6): number | null {
  if (inn.legalBalls === 0) return null;
  return round2(inn.runs / oversDecimal(inn.legalBalls, ballsPerOver));
}

export function ballsRemaining(state: MatchState, inn: InningsState): number {
  return state.config.oversPerInnings * state.config.ballsPerOver - inn.legalBalls;
}

export function runsNeeded(inn: InningsState): number | null {
  return inn.target === null ? null : Math.max(0, inn.target - inn.runs);
}

export function requiredRunRate(state: MatchState, inn: InningsState): number | null {
  const need = runsNeeded(inn);
  const balls = ballsRemaining(state, inn);
  if (need === null || balls <= 0) return null;
  return round2(need / oversDecimal(balls, state.config.ballsPerOver));
}

export function strikeRate(runs: number, balls: number): number | null {
  return balls === 0 ? null : round2((runs / balls) * 100);
}

export function economy(runs: number, legalBalls: number, ballsPerOver = 6): number | null {
  return legalBalls === 0 ? null : round2(runs / oversDecimal(legalBalls, ballsPerOver));
}

export function bowlingAverage(runs: number, wickets: number): number | null {
  return wickets === 0 ? null : round2(runs / wickets);
}

export function bowlingStrikeRate(legalBalls: number, wickets: number): number | null {
  return wickets === 0 ? null : round2(legalBalls / wickets);
}

export function battingAverage(runs: number, dismissals: number): number | null {
  return dismissals === 0 ? null : round2(runs / dismissals);
}

/** Most recent `n` deliveries across overs (newest last). */
export function recentBalls(inn: InningsState, n = 12): BallSummary[] {
  return inn.overs.flatMap((o) => o.balls).slice(-n);
}

export function currentPartnership(inn: InningsState): Partnership | null {
  const p = inn.partnerships[inn.partnerships.length - 1];
  return p && p.active ? p : null;
}

export function lastCompletedOver(inn: InningsState) {
  return [...inn.overs].reverse().find((o) => o.completed) ?? null;
}

/** Compact scoreboard snapshot — what the live spectator page / WebSocket broadcasts. */
export function scoreboard(state: MatchState) {
  const inn = state.innings[state.innings.length - 1] ?? null;
  if (!inn) return { status: state.status, innings: null, result: state.result };
  const bpo = state.config.ballsPerOver;
  const sb = (id: string | null) => {
    if (!id) return null;
    const b = inn.batters[id];
    return { playerId: id, runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes, strikeRate: strikeRate(b.runs, b.balls) };
  };
  const bw = inn.bowlerId ? inn.bowlers[inn.bowlerId] : null;
  return {
    status: state.status,
    result: state.result,
    innings: {
      number: inn.number,
      battingTeamId: inn.battingTeamId,
      bowlingTeamId: inn.bowlingTeamId,
      score: `${inn.runs}/${inn.wickets}`,
      runs: inn.runs,
      wickets: inn.wickets,
      overs: oversString(inn.legalBalls, bpo),
      runRate: currentRunRate(inn, bpo),
      target: inn.target,
      runsNeeded: runsNeeded(inn),
      ballsRemaining: inn.target !== null ? ballsRemaining(state, inn) : null,
      requiredRunRate: requiredRunRate(state, inn),
      extras: inn.extras,
      striker: sb(inn.strikerId),
      nonStriker: sb(inn.nonStrikerId),
      bowler: bw
        ? { playerId: bw.playerId, overs: oversString(bw.legalBalls, bpo), runs: bw.runs, wickets: bw.wickets, maidens: bw.maidens, economy: economy(bw.runs, bw.legalBalls, bpo) }
        : null,
      partnership: currentPartnership(inn),
      recentBalls: recentBalls(inn),
      lastOver: lastCompletedOver(inn),
      freeHit: inn.freeHit,
      pendingNewBatter: inn.pendingNewBatter,
      pendingNewOver: inn.pendingNewOver,
    },
  };
}
