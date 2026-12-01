/**
 * Points table and Net Run Rate (ICC playing-conditions method).
 *
 * NRR = (total runs scored / total overs faced) − (total runs conceded / total overs bowled)
 *  - Overs are counted in balls, never as "8.4" decimals.
 *  - A team bowled out is deemed to have faced its FULL over quota.
 *  - Abandoned / no-result matches are excluded from NRR.
 */
import type { MatchState, TeamId } from './types';

export interface InningsLine {
  teamId: TeamId;
  runs: number;
  legalBalls: number;
  allOut: boolean;
}

export interface TournamentMatchResult {
  matchId: string;
  oversQuota: number;
  ballsPerOver?: number;
  first: InningsLine;
  second: InningsLine;
  outcome: { type: 'WIN'; winnerTeamId: TeamId } | { type: 'TIE' } | { type: 'NO_RESULT' };
}

export interface PointsRules {
  win: number;
  tie: number;
  noResult: number;
  loss: number;
}

export const DEFAULT_POINTS: PointsRules = { win: 2, tie: 1, noResult: 1, loss: 0 };

export interface StandingRow {
  teamId: TeamId;
  played: number;
  won: number;
  lost: number;
  tied: number;
  noResult: number;
  points: number;
  runsFor: number;
  ballsFaced: number;
  runsAgainst: number;
  ballsBowled: number;
  nrr: number;
}

/** Convert a finished engine MatchState into a tournament result row. */
export function toTournamentResult(matchId: string, state: MatchState): TournamentMatchResult {
  const [i1, i2] = state.innings;
  const line = (i: typeof i1): InningsLine => ({ teamId: i.battingTeamId, runs: i.runs, legalBalls: i.legalBalls, allOut: i.endReason === 'ALL_OUT' });
  const r = state.result;
  const outcome: TournamentMatchResult['outcome'] =
    !r || r.type === 'NO_RESULT' ? { type: 'NO_RESULT' } : r.type === 'TIE' ? { type: 'TIE' } : { type: 'WIN', winnerTeamId: r.winnerTeamId };
  return {
    matchId,
    oversQuota: state.config.oversPerInnings,
    ballsPerOver: state.config.ballsPerOver,
    first: line(i1),
    second: i2 ? line(i2) : { teamId: state.config.teams.find((t) => t.id !== i1.battingTeamId)!.id, runs: 0, legalBalls: 0, allOut: false },
    outcome,
  };
}

export function computeStandings(
  teamIds: TeamId[],
  results: TournamentMatchResult[],
  rules: PointsRules = DEFAULT_POINTS,
): StandingRow[] {
  const rows = new Map<TeamId, StandingRow>();
  for (const id of teamIds) {
    rows.set(id, { teamId: id, played: 0, won: 0, lost: 0, tied: 0, noResult: 0, points: 0, runsFor: 0, ballsFaced: 0, runsAgainst: 0, ballsBowled: 0, nrr: 0 });
  }
  const seen = new Set<string>();
  for (const m of results) {
    if (seen.has(m.matchId)) throw new Error(`Duplicate result for match ${m.matchId}`);
    seen.add(m.matchId);
    const a = rows.get(m.first.teamId);
    const b = rows.get(m.second.teamId);
    if (!a || !b) throw new Error(`Match ${m.matchId} involves a team not in this table`);
    a.played++;
    b.played++;
    if (m.outcome.type === 'NO_RESULT') {
      a.noResult++; b.noResult++;
      a.points += rules.noResult; b.points += rules.noResult;
      continue; // excluded from NRR
    }
    if (m.outcome.type === 'TIE') {
      a.tied++; b.tied++;
      a.points += rules.tie; b.points += rules.tie;
    } else {
      const [w, l] = m.outcome.winnerTeamId === a.teamId ? [a, b] : [b, a];
      w.won++; l.lost++;
      w.points += rules.win; l.points += rules.loss;
    }
    const quota = m.oversQuota * (m.ballsPerOver ?? 6);
    const faced = (i: InningsLine) => (i.allOut ? quota : i.legalBalls);
    a.runsFor += m.first.runs; a.ballsFaced += faced(m.first);
    a.runsAgainst += m.second.runs; a.ballsBowled += faced(m.second);
    b.runsFor += m.second.runs; b.ballsFaced += faced(m.second);
    b.runsAgainst += m.first.runs; b.ballsBowled += faced(m.first);
  }
  for (const r of rows.values()) {
    const forRate = r.ballsFaced ? (r.runsFor * 6) / r.ballsFaced : 0;
    const againstRate = r.ballsBowled ? (r.runsAgainst * 6) / r.ballsBowled : 0;
    r.nrr = Math.round((forRate - againstRate) * 1000) / 1000;
  }
  return [...rows.values()].sort((x, y) => y.points - x.points || y.nrr - x.nrr || y.won - x.won || x.teamId.localeCompare(y.teamId));
}
