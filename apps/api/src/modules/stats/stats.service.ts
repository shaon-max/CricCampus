import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { computeRatings, DEFAULT_RATING_CONFIG, formIndex, performanceTrend, type RatingConfig } from '@criccampus/scoring-engine';
import { PrismaService } from '../../prisma/prisma.service';
import { EventsService } from '../../common/events.service';
import { invalidateCache } from '../../common/cache';
import { aggregate, PerfService, toPerformance, type PerfRow } from './perf.service';
import type { RatingCategoryKey, StatScope } from '../../generated/prisma/enums';

const CATS: [RatingCategoryKey, 'batting' | 'bowling' | 'fielding' | 'allRounder' | 'overall'][] = [
  ['BATTING', 'batting'], ['BOWLING', 'bowling'], ['FIELDING', 'fielding'], ['ALL_ROUNDER', 'allRounder'], ['OVERALL', 'overall'],
];

@Injectable()
export class StatsService implements OnModuleInit {
  private readonly log = new Logger('Stats');
  constructor(private readonly prisma: PrismaService, private readonly perf: PerfService, private readonly events: EventsService) {}

  onModuleInit() {
    this.events.on('stats', 10, async (e) => {
      const m = await this.prisma.match.findUnique({ where: { id: e.matchId }, include: { squads: { select: { playerId: true } } } });
      if (!m) return;
      invalidateCache('');
      const ids = m.squads.map((s) => s.playerId);
      if (e.type === 'match.unfinalized') {
        await this.prisma.playerAchievement.deleteMany({ where: { matchId: m.id } });
        await this.prisma.tournamentAward.deleteMany({ where: { matchId: m.id } });
      }
      await this.recomputePlayers(ids, m.id);
      if (e.type !== 'match.unfinalized') {
        await this.matchAchievements(m.id);
        await this.playerOfTheMatch(m.id);
      }
      await this.prisma.match.update({ where: { id: m.id }, data: { statsProcessedAt: new Date() } });
      invalidateCache('');
    });
  }

  async activeFormula(): Promise<{ id: string; config: RatingConfig; version: number }> {
    let f = await this.prisma.ratingFormula.findFirst({ where: { isActive: true }, orderBy: { version: 'desc' } });
    if (!f) {
      f = await this.prisma.ratingFormula.upsert({
        where: { version: 1 },
        create: { version: 1, description: 'Default CricCampus rating formula', config: DEFAULT_RATING_CONFIG as never, isActive: true, createdById: 'system' },
        update: { isActive: true },
      });
    }
    return { id: f.id, version: f.version, config: { ...DEFAULT_RATING_CONFIG, ...(f.config as object), version: f.version } as RatingConfig };
  }

  /** Rebuild statistics + ratings for players from finalized match data (idempotent). */
  async recomputePlayers(playerIds: string[], triggerMatchId?: string) {
    if (!playerIds.length) return;
    const formula = await this.activeFormula();
    const rows = await this.perf.loadUncached({ playerIds });
    const byPlayer = this.perf.byPlayer(rows);
    for (const playerId of playerIds) {
      const mine = byPlayer.get(playerId) ?? [];
      await this.writeStatistics(playerId, mine);
      await this.writeRatings(playerId, mine, formula, triggerMatchId);
    }
  }

  async recomputeAll() {
    const players = await this.prisma.player.findMany({ select: { id: true } });
    const ids = players.map((p) => p.id);
    for (let i = 0; i < ids.length; i += 200) await this.recomputePlayers(ids.slice(i, i + 200));
    invalidateCache('');
    return ids.length;
  }

  private async writeStatistics(playerId: string, rows: PerfRow[]) {
    const groups = new Map<string, { scope: StatScope; key: string; rows: PerfRow[] }>();
    const add = (scope: StatScope, key: string, r: PerfRow) => {
      const k = `${scope}:${key}`;
      const g = groups.get(k) ?? { scope, key, rows: [] };
      g.rows.push(r);
      groups.set(k, g);
    };
    for (const r of rows) {
      add('CAREER', '', r);
      add('SEASON', r.season, r);
      if (r.tournamentId) add('TOURNAMENT', r.tournamentId, r);
      add('INSTITUTION', r.institutionId, r);
    }
    await this.prisma.$transaction([
      this.prisma.playerStatistics.deleteMany({ where: { playerId } }),
      this.prisma.playerStatistics.createMany({
        data: [...groups.values()].map((g) => {
          const a = aggregate(g.rows);
          return {
            playerId, scope: g.scope, scopeKey: g.key, matches: a.matches, innings: a.innings, notOuts: a.notOuts, runs: a.runs, ballsFaced: a.ballsFaced,
            highestScore: a.highestScore, highestNotOut: a.highestNotOut, fours: a.fours, sixes: a.sixes, fifties: a.fifties, hundreds: a.hundreds, dotsFaced: a.dotsFaced,
            bowlingInnings: a.bowlingInnings, legalBallsBowled: a.legalBallsBowled, runsConceded: a.runsConceded, wickets: a.wickets, maidens: a.maidens,
            dotsBowled: a.dotsBowled, boundariesConceded: a.boundariesConceded, bestWickets: a.bestWickets, bestRuns: a.bestRuns,
            catches: a.catches, runOuts: a.runOuts, stumpings: a.stumpings,
          };
        }),
      }),
    ]);
  }

  private async writeRatings(playerId: string, rows: PerfRow[], formula: { id: string; config: RatingConfig; version: number }, triggerMatchId?: string) {
    if (!rows.length) {
      await this.prisma.playerRating.deleteMany({ where: { playerId } });
      return;
    }
    const r = computeRatings(rows.map(toPerformance), formula.config);
    const existing = await this.prisma.playerRating.findMany({ where: { playerId } });
    for (const [cat, key] of CATS) {
      const c = r[key];
      const prev = existing.find((e) => e.category === cat);
      await this.prisma.playerRating.upsert({
        where: { playerId_category: { playerId, category: cat } },
        create: { playerId, category: cat, rating: c.rating, confidence: c.confidence, qualified: c.qualified, breakdown: c.breakdown as never, formulaId: formula.id },
        update: { rating: c.rating, confidence: c.confidence, qualified: c.qualified, breakdown: c.breakdown as never, formulaId: formula.id, computedAt: new Date() },
      });
      if (!prev || Number(prev.rating) !== c.rating) {
        await this.prisma.playerRatingHistory.create({ data: { playerId, category: cat, rating: c.rating, matchId: triggerMatchId, formulaVersion: formula.version } });
      }
    }
  }

  /** Achievements earned in a specific finalized match. */
  private async matchAchievements(matchId: string) {
    const m = await this.prisma.match.findUnique({ where: { id: matchId }, select: { scheduledAt: true, tournamentId: true, verificationStatus: true, status: true } });
    if (!m || m.verificationStatus !== 'FINALIZED' || m.status !== 'COMPLETED') return;
    const rows = (await this.perf.loadUncached({})).filter((r) => r.matchId === matchId);
    const add: { playerId: string; code: string; title: string }[] = [];
    for (const r of rows) {
      const prior = await this.prisma.playerAchievement.count({ where: { playerId: r.playerId, code: 'FIRST_MATCH' } });
      if (!prior) add.push({ playerId: r.playerId, code: 'FIRST_MATCH', title: 'Debut on CricCampus' });
      if (r.batting && r.batting.runs >= 100) add.push({ playerId: r.playerId, code: 'CENTURY', title: `Century: ${r.batting.runs} vs ${r.opponentName}` });
      else if (r.batting && r.batting.runs >= 50) add.push({ playerId: r.playerId, code: 'FIFTY', title: `Half-century: ${r.batting.runs} vs ${r.opponentName}` });
      if (r.batting && r.batting.sixes >= 5) add.push({ playerId: r.playerId, code: 'SIX_HITTER', title: `${r.batting.sixes} sixes in an innings` });
      if (r.bowling && r.bowling.wickets >= 5) add.push({ playerId: r.playerId, code: 'FIVE_WICKETS', title: `Five-wicket haul: ${r.bowling.wickets}/${r.bowling.runs}` });
      else if (r.bowling && r.bowling.wickets >= 3) add.push({ playerId: r.playerId, code: 'THREE_WICKETS', title: `Three-for: ${r.bowling.wickets}/${r.bowling.runs}` });
      if (r.bowling && r.bowling.maidens >= 1) add.push({ playerId: r.playerId, code: 'MAIDEN', title: `Bowled ${r.bowling.maidens} maiden over${r.bowling.maidens > 1 ? 's' : ''}` });
      if (r.fielding.catches >= 3) add.push({ playerId: r.playerId, code: 'SAFE_HANDS', title: `${r.fielding.catches} catches in a match` });
    }
    // hat-tricks from the ball-by-ball log
    const balls = await this.prisma.ballEvent.findMany({ where: { matchId, type: 'DELIVERY' }, orderBy: { seq: 'asc' }, select: { bowlerId: true, wicketType: true, inningsNumber: true } });
    const credited = new Set(['BOWLED', 'CAUGHT', 'LBW', 'STUMPED', 'HIT_WICKET']);
    const streak = new Map<string, number>();
    for (const b of balls) {
      if (!b.bowlerId) continue;
      const k = `${b.inningsNumber}:${b.bowlerId}`;
      const s = b.wicketType && credited.has(b.wicketType) ? (streak.get(k) ?? 0) + 1 : 0;
      streak.set(k, s);
      if (s === 3) add.push({ playerId: b.bowlerId, code: 'HAT_TRICK', title: 'Hat-trick!' });
    }
    for (const a of add) {
      await this.prisma.playerAchievement.upsert({
        where: { playerId_code_matchId: { playerId: a.playerId, code: a.code, matchId } },
        create: { ...a, matchId, tournamentId: m.tournamentId, achievedAt: m.scheduledAt },
        update: { title: a.title },
      });
    }
  }

  /** Player of the match = highest match impact (transparent, stored with its basis). */
  private async playerOfTheMatch(matchId: string) {
    const m = await this.prisma.match.findUnique({ where: { id: matchId } });
    if (!m || m.verificationStatus !== 'FINALIZED' || m.status !== 'COMPLETED') return;
    const rows = (await this.perf.loadUncached({})).filter((r) => r.matchId === matchId);
    if (!rows.length) return;
    const { matchImpact } = await import('@criccampus/scoring-engine');
    const scored = rows.map((r) => ({ r, impact: matchImpact(toPerformance(r)) })).sort((a, b) => b.impact.total - a.impact.total);
    const best = scored[0];
    await this.prisma.tournamentAward.deleteMany({ where: { matchId, type: 'PLAYER_OF_THE_MATCH' } });
    await this.prisma.tournamentAward.create({
      data: { matchId, tournamentId: m.tournamentId, type: 'PLAYER_OF_THE_MATCH', playerId: best.r.playerId, teamId: best.r.teamId, basis: { impact: best.impact, batting: best.r.batting, bowling: best.r.bowling, fielding: best.r.fielding } as never },
    });
  }

  // ------------------------------------------------------------ read models

  async matchLog(playerId: string, take = 20) {
    const rows = await this.perf.load({ playerIds: [playerId] });
    return rows
      .filter((r) => r.playerId === playerId)
      .sort((a, b) => b.date.getTime() - a.date.getTime())
      .slice(0, take)
      .map((r) => ({
        matchId: r.matchId, slug: r.matchSlug, date: r.date, team: r.teamName, opponent: r.opponentName, won: r.won,
        batting: r.batting && (r.batting.balls > 0 || r.batting.out) ? { runs: r.batting.runs, balls: r.batting.balls, out: r.batting.out, fours: r.batting.fours, sixes: r.batting.sixes } : null,
        bowling: r.bowling && r.bowling.legalBalls > 0 ? { overs: `${Math.floor(r.bowling.legalBalls / 6)}.${r.bowling.legalBalls % 6}`, runs: r.bowling.runs, wickets: r.bowling.wickets } : null,
        fielding: r.fielding,
      }));
  }

  async nationalRank(playerId: string, category: RatingCategoryKey = 'OVERALL') {
    const mine = await this.prisma.playerRating.findUnique({ where: { playerId_category: { playerId, category } } });
    if (!mine || !mine.qualified) return null;
    const better = await this.prisma.playerRating.count({ where: { category, qualified: true, rating: { gt: mine.rating }, player: { isPublic: true } } });
    const total = await this.prisma.playerRating.count({ where: { category, qualified: true, player: { isPublic: true } } });
    return { rank: better + 1, of: total };
  }

  async profileSummary(playerId: string) {
    const rows = (await this.perf.load({ playerIds: [playerId] })).filter((r) => r.playerId === playerId);
    const career = aggregate(rows);
    const ratings = await this.prisma.playerRating.findMany({ where: { playerId } });
    const formula = await this.activeFormula();
    const r = rows.length ? computeRatings(rows.map(toPerformance), formula.config) : null;
    const [achievements, awards, overallRank, battingRank, bowlingRank] = await Promise.all([
      this.prisma.playerAchievement.findMany({ where: { playerId }, orderBy: { achievedAt: 'desc' }, take: 50 }),
      this.prisma.tournamentAward.findMany({ where: { playerId }, include: { tournament: { select: { name: true, slug: true } } }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.nationalRank(playerId, 'OVERALL'),
      this.nationalRank(playerId, 'BATTING'),
      this.nationalRank(playerId, 'BOWLING'),
    ]);
    return {
      career,
      ratings: Object.fromEntries(ratings.map((x) => [x.category, { rating: Number(x.rating), confidence: Number(x.confidence), qualified: x.qualified, breakdown: x.breakdown, computedAt: x.computedAt }])),
      form: r ? { formIndex: formIndex(r.impacts), trend: performanceTrend(r.impacts) } : null,
      rankings: { overall: overallRank, batting: battingRank, bowling: bowlingRank },
      recent: await this.matchLog(playerId, 10),
      achievements,
      awards: awards.map((a) => ({ id: a.id, type: a.type, tournament: a.tournament, matchId: a.matchId, createdAt: a.createdAt })),
    };
  }
}
