import { Injectable } from '@nestjs/common';
import type { MatchPerformance } from '@criccampus/scoring-engine';
import { PrismaService } from '../../prisma/prisma.service';
import { cached } from '../../common/cache';
import type { Prisma } from '../../generated/prisma/client';

export interface PerfRow {
  playerId: string;
  matchId: string;
  matchSlug: string;
  date: Date;
  season: string;
  tournamentId: string | null;
  institutionId: string;
  teamId: string;
  teamName: string;
  opponentName: string;
  won: boolean | null;
  levelMultiplier: number;
  runsPerBall: number;
  batting: { runs: number; balls: number; fours: number; sixes: number; out: boolean; dots: number; position: number } | null;
  bowling: { legalBalls: number; runs: number; wickets: number; maidens: number; dots: number; boundaries: number; wides: number; noBalls: number } | null;
  fielding: { catches: number; runOuts: number; stumpings: number };
}

export interface PerfFilter {
  tournamentId?: string;
  season?: string;
  from?: Date;
  to?: Date;
  playerIds?: string[];
  institutionId?: string; // match owner institution
}

const LEVEL_MULT: Record<string, number> = { INSTITUTION: 1, DISTRICT: 1.1, DIVISION: 1.2, NATIONAL: 1.3 };

export interface Aggregate {
  matches: number;
  innings: number;
  notOuts: number;
  runs: number;
  ballsFaced: number;
  highestScore: number;
  highestNotOut: boolean;
  fours: number;
  sixes: number;
  fifties: number;
  hundreds: number;
  dotsFaced: number;
  battingAverage: number | null;
  strikeRate: number | null;
  boundaryPct: number | null;
  dotPct: number | null;
  bowlingInnings: number;
  legalBallsBowled: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  maidens: number;
  dotsBowled: number;
  boundariesConceded: number;
  bestWickets: number;
  bestRuns: number;
  bestFigures: string | null;
  bowlingAverage: number | null;
  economy: number | null;
  bowlingStrikeRate: number | null;
  bowlingDotPct: number | null;
  boundaryConcededPct: number | null;
  catches: number;
  runOuts: number;
  stumpings: number;
  dismissals: number;
}

const r2 = (x: number) => Math.round(x * 100) / 100;

export function aggregate(rows: PerfRow[]): Aggregate {
  const a = {
    matches: rows.length, innings: 0, notOuts: 0, runs: 0, ballsFaced: 0, highestScore: 0, highestNotOut: false, fours: 0, sixes: 0, fifties: 0, hundreds: 0, dotsFaced: 0,
    bowlingInnings: 0, legalBallsBowled: 0, runsConceded: 0, wickets: 0, maidens: 0, dotsBowled: 0, boundariesConceded: 0, bestWickets: 0, bestRuns: 0, hasBest: false,
    catches: 0, runOuts: 0, stumpings: 0,
  };
  for (const r of rows) {
    const b = r.batting;
    if (b && (b.balls > 0 || b.out)) {
      a.innings++;
      if (!b.out) a.notOuts++;
      a.runs += b.runs;
      a.ballsFaced += b.balls;
      a.fours += b.fours;
      a.sixes += b.sixes;
      a.dotsFaced += b.dots;
      if (b.runs >= 100) a.hundreds++;
      else if (b.runs >= 50) a.fifties++;
      if (b.runs > a.highestScore || (b.runs === a.highestScore && !b.out)) {
        a.highestScore = b.runs;
        a.highestNotOut = !b.out;
      }
    }
    const w = r.bowling;
    if (w && w.legalBalls + w.wides + w.noBalls > 0) {
      a.bowlingInnings++;
      a.legalBallsBowled += w.legalBalls;
      a.runsConceded += w.runs;
      a.wickets += w.wickets;
      a.maidens += w.maidens;
      a.dotsBowled += w.dots;
      a.boundariesConceded += w.boundaries;
      if (!a.hasBest || w.wickets > a.bestWickets || (w.wickets === a.bestWickets && w.runs < a.bestRuns)) {
        a.bestWickets = w.wickets;
        a.bestRuns = w.runs;
        a.hasBest = true;
      }
    }
    a.catches += r.fielding.catches;
    a.runOuts += r.fielding.runOuts;
    a.stumpings += r.fielding.stumpings;
  }
  const dismissed = a.innings - a.notOuts;
  return {
    matches: a.matches, innings: a.innings, notOuts: a.notOuts, runs: a.runs, ballsFaced: a.ballsFaced, highestScore: a.highestScore, highestNotOut: a.highestNotOut,
    fours: a.fours, sixes: a.sixes, fifties: a.fifties, hundreds: a.hundreds, dotsFaced: a.dotsFaced,
    battingAverage: dismissed ? r2(a.runs / dismissed) : a.innings ? null : null,
    strikeRate: a.ballsFaced ? r2((a.runs / a.ballsFaced) * 100) : null,
    boundaryPct: a.ballsFaced ? r2(((a.fours + a.sixes) / a.ballsFaced) * 100) : null,
    dotPct: a.ballsFaced ? r2((a.dotsFaced / a.ballsFaced) * 100) : null,
    bowlingInnings: a.bowlingInnings, legalBallsBowled: a.legalBallsBowled, overs: `${Math.floor(a.legalBallsBowled / 6)}.${a.legalBallsBowled % 6}`,
    runsConceded: a.runsConceded, wickets: a.wickets, maidens: a.maidens, dotsBowled: a.dotsBowled, boundariesConceded: a.boundariesConceded,
    bestWickets: a.bestWickets, bestRuns: a.bestRuns, bestFigures: a.hasBest ? `${a.bestWickets}/${a.bestRuns}` : null,
    bowlingAverage: a.wickets ? r2(a.runsConceded / a.wickets) : null,
    economy: a.legalBallsBowled ? r2((a.runsConceded / a.legalBallsBowled) * 6) : null,
    bowlingStrikeRate: a.wickets ? r2(a.legalBallsBowled / a.wickets) : null,
    bowlingDotPct: a.legalBallsBowled ? r2((a.dotsBowled / a.legalBallsBowled) * 100) : null,
    boundaryConcededPct: a.legalBallsBowled ? r2((a.boundariesConceded / a.legalBallsBowled) * 100) : null,
    catches: a.catches, runOuts: a.runOuts, stumpings: a.stumpings, dismissals: a.catches + a.runOuts + a.stumpings,
  };
}

export function toPerformance(r: PerfRow): MatchPerformance {
  return {
    matchId: r.matchId,
    date: r.date,
    batting: r.batting && (r.batting.balls > 0 || r.batting.out) ? r.batting : null,
    bowling: r.bowling && r.bowling.legalBalls > 0 ? r.bowling : null,
    fielding: r.fielding,
    context: { runsPerBall: r.runsPerBall, levelMultiplier: r.levelMultiplier, won: r.won },
  };
}

/** Loads per-player-per-match rows from FINALIZED, COMPLETED matches only (the ranking integrity rule). */
@Injectable()
export class PerfService {
  constructor(private readonly prisma: PrismaService) {}

  async load(f: PerfFilter = {}): Promise<PerfRow[]> {
    const key = `perf:${JSON.stringify(f)}`;
    return cached(key, 30_000, () => this.loadUncached(f));
  }

  async loadUncached(f: PerfFilter): Promise<PerfRow[]> {
    const where: Prisma.MatchWhereInput = { verificationStatus: 'FINALIZED', status: 'COMPLETED' };
    if (f.tournamentId) where.tournamentId = f.tournamentId;
    if (f.season) where.season = f.season;
    if (f.institutionId) where.institutionId = f.institutionId;
    if (f.from || f.to) where.scheduledAt = { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) };
    if (f.playerIds) where.squads = { some: { playerId: { in: f.playerIds } } };
    const matches = await this.prisma.match.findMany({
      where,
      orderBy: { scheduledAt: 'asc' },
      select: {
        id: true, publicSlug: true, scheduledAt: true, season: true, tournamentId: true, institutionId: true, winnerTeamId: true, resultType: true,
        teamAId: true, teamBId: true, teamANameSnapshot: true, teamBNameSnapshot: true,
        tournament: { select: { level: true } },
        squads: { where: { isPlayingXI: true, ...(f.playerIds ? { playerId: { in: f.playerIds } } : {}) }, select: { playerId: true, teamId: true } },
        innings: { select: { runs: true, legalBalls: true, batting: true, bowling: true, fielding: true } },
      },
    });
    const rows: PerfRow[] = [];
    for (const m of matches) {
      const totalRuns = m.innings.reduce((s, i) => s + i.runs, 0);
      const totalBalls = m.innings.reduce((s, i) => s + i.legalBalls, 0);
      const rpb = totalBalls ? totalRuns / totalBalls : 1;
      const bat = new Map(m.innings.flatMap((i) => i.batting).map((b) => [b.playerId, b]));
      const bowl = new Map(m.innings.flatMap((i) => i.bowling).map((b) => [b.playerId, b]));
      const field = new Map<string, { catches: number; runOuts: number; stumpings: number }>();
      for (const fl of m.innings.flatMap((i) => i.fielding)) {
        const cur = field.get(fl.playerId) ?? { catches: 0, runOuts: 0, stumpings: 0 };
        field.set(fl.playerId, { catches: cur.catches + fl.catches, runOuts: cur.runOuts + fl.runOuts, stumpings: cur.stumpings + fl.stumpings });
      }
      for (const s of m.squads) {
        const b = bat.get(s.playerId);
        const w = bowl.get(s.playerId);
        rows.push({
          playerId: s.playerId,
          matchId: m.id,
          matchSlug: m.publicSlug,
          date: m.scheduledAt,
          season: m.season,
          tournamentId: m.tournamentId,
          institutionId: m.institutionId,
          teamId: s.teamId,
          teamName: s.teamId === m.teamAId ? m.teamANameSnapshot : m.teamBNameSnapshot,
          opponentName: s.teamId === m.teamAId ? m.teamBNameSnapshot : m.teamANameSnapshot,
          won: m.resultType === 'WIN' ? m.winnerTeamId === s.teamId : null,
          levelMultiplier: m.tournament ? LEVEL_MULT[m.tournament.level] ?? 1 : 1,
          runsPerBall: rpb,
          batting: b ? { runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes, out: b.isOut, dots: b.dots, position: b.position } : null,
          bowling: w ? { legalBalls: w.legalBalls, runs: w.runs, wickets: w.wickets, maidens: w.maidens, dots: w.dots, boundaries: w.foursConceded + w.sixesConceded, wides: w.wides, noBalls: w.noBalls } : null,
          fielding: field.get(s.playerId) ?? { catches: 0, runOuts: 0, stumpings: 0 },
        });
      }
    }
    return rows;
  }

  byPlayer(rows: PerfRow[]) {
    const map = new Map<string, PerfRow[]>();
    for (const r of rows) {
      const arr = map.get(r.playerId);
      if (arr) arr.push(r);
      else map.set(r.playerId, [r]);
    }
    return map;
  }
}
