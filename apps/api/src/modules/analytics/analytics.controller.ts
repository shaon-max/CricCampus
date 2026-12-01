import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { computeRatings, formIndex, performanceTrend } from '@criccampus/scoring-engine';
import { z } from 'zod';
import { CurrentUser, Public, type AuthUser } from '../../common/auth.decorators';
import { AccessService } from '../../common/access.service';
import { V } from '../../common/zod.pipe';
import { PrismaService } from '../../prisma/prisma.service';
import { aggregate, PerfService, toPerformance, type PerfRow } from '../stats/perf.service';
import { StatsService } from '../stats/stats.service';

const r2 = (x: number) => Math.round(x * 100) / 100;

@ApiTags('analytics')
@Controller()
export class AnalyticsController {
  constructor(private readonly prisma: PrismaService, private readonly perf: PerfService, private readonly stats: StatsService, private readonly access: AccessService) {}

  private async player(user: AuthUser | undefined, cricketId: string) {
    const p = await this.prisma.player.findFirst({ where: { OR: [{ cricketId: cricketId.toUpperCase() }, { id: cricketId }] } });
    if (!p) throw new NotFoundException('Player not found');
    const owner = !!user && p.userId === user.id;
    if (!p.isPublic && !owner && !this.access.isSuper(user)) throw new ForbiddenException('This profile is private');
    return { p, owner };
  }

  private async rowsFor(playerId: string, season?: string) {
    return (await this.perf.load({ playerIds: [playerId], season })).filter((r) => r.playerId === playerId).sort((a, b) => a.date.getTime() - b.date.getTime());
  }

  private analytics(rows: PerfRow[], cfg: Parameters<typeof computeRatings>[1]) {
    const agg = aggregate(rows);
    const r = rows.length ? computeRatings(rows.map(toPerformance), cfg) : null;
    const impactBy = new Map(r?.impacts.map((i) => [i.matchId, i]) ?? []);
    const series = rows.map((x) => {
      const imp = impactBy.get(x.matchId);
      return {
        matchId: x.matchId, slug: x.matchSlug, date: x.date, opponent: x.opponentName, won: x.won,
        runs: x.batting && (x.batting.balls > 0 || x.batting.out) ? x.batting.runs : null,
        balls: x.batting?.balls ?? null,
        strikeRate: x.batting && x.batting.balls ? r2((x.batting.runs / x.batting.balls) * 100) : null,
        out: x.batting?.out ?? null,
        wickets: x.bowling && x.bowling.legalBalls ? x.bowling.wickets : null,
        economy: x.bowling && x.bowling.legalBalls ? r2((x.bowling.runs / x.bowling.legalBalls) * 6) : null,
        runsConceded: x.bowling?.runs ?? null,
        catches: x.fielding.catches, runOuts: x.fielding.runOuts, stumpings: x.fielding.stumpings,
        impact: imp ? { batting: imp.batting, bowling: imp.bowling, fielding: imp.fielding, total: imp.total } : null,
      };
    });
    const seasons = [...new Set(rows.map((x) => x.season))].sort().map((s) => ({ season: s, ...aggregate(rows.filter((x) => x.season === s)) }));
    const totals = r?.impacts.reduce((s, i) => ({ batting: s.batting + i.batting, bowling: s.bowling + i.bowling, fielding: s.fielding + i.fielding }), { batting: 0, bowling: 0, fielding: 0 }) ?? { batting: 0, bowling: 0, fielding: 0 };
    const sum = totals.batting + totals.bowling + totals.fielding || 1;
    return {
      career: agg,
      series,
      seasons,
      intelligence: r
        ? {
            consistencyScore: r.overall.breakdown.consistency,
            matchImpactScore: r2(r.impacts.reduce((s, i) => s + i.total, 0) / r.impacts.length),
            recentFormIndex: formIndex(r.impacts),
            performanceTrend: performanceTrend(r.impacts),
            battingContribution: r2((totals.batting / sum) * 100),
            bowlingContribution: r2((totals.bowling / sum) * 100),
            fieldingContribution: r2((totals.fielding / sum) * 100),
            allRoundPerformanceIndex: r.allRounder.rating,
            ratings: { batting: r.batting.rating, bowling: r.bowling.rating, fielding: r.fielding.rating, allRounder: r.allRounder.rating, overall: r.overall.rating },
          }
        : null,
    };
  }

  @Public()
  @Get('players/:cricketId/analytics')
  async analyticsFor(@CurrentUser() user: AuthUser | undefined, @Param('cricketId') cricketId: string, @Query('season') season?: string) {
    const { p } = await this.player(user, cricketId);
    const rows = await this.rowsFor(p.id, season);
    const f = await this.stats.activeFormula();
    const base = this.analytics(rows, f.config);
    // bowling: over-by-over performance from the ball-by-ball log (finalized matches only)
    const balls = await this.prisma.ballEvent.findMany({
      where: { bowlerId: p.id, type: 'DELIVERY', match: { verificationStatus: 'FINALIZED', status: 'COMPLETED', ...(season ? { season } : {}) } },
      select: { overNumber: true, totalRuns: true, batRuns: true, ballType: true, extraRuns: true, wicketType: true, payload: true },
    });
    const byOver = new Map<number, { balls: number; runs: number; wickets: number }>();
    const credited = new Set(['BOWLED', 'CAUGHT', 'LBW', 'STUMPED', 'HIT_WICKET']);
    for (const b of balls) {
      const o = (b.overNumber ?? 0) + 1;
      const cur = byOver.get(o) ?? { balls: 0, runs: 0, wickets: 0 };
      const payload = b.payload as { extraKind?: string };
      const charged = (b.totalRuns ?? 0) - (b.ballType !== 'WIDE' && payload.extraKind ? b.extraRuns ?? 0 : 0);
      cur.runs += charged;
      if (b.ballType === 'LEGAL') cur.balls++;
      if (b.wicketType && credited.has(b.wicketType)) cur.wickets++;
      byOver.set(o, cur);
    }
    const ratingHistory = await this.prisma.playerRatingHistory.findMany({ where: { playerId: p.id }, orderBy: { recordedAt: 'asc' } });
    return {
      player: { cricketId: p.cricketId, displayName: p.displayName, photoUrl: p.photoUrl, playingRole: p.playingRole },
      ...base,
      bowlingByOver: [...byOver.entries()].sort((a, b) => a[0] - b[0]).map(([over, v]) => ({ over, ...v, economy: v.balls ? r2((v.runs / v.balls) * 6) : null })),
      ratingProgression: ratingHistory.map((h) => ({ category: h.category, rating: Number(h.rating), at: h.recordedAt })),
      seasonsAvailable: [...new Set((await this.rowsFor(p.id)).map((r) => r.season))],
    };
  }

  /** Compare 2–4 players. Uses per-innings / per-match rates so different sample sizes stay comparable. */
  @Public()
  @Get('compare')
  async compare(@CurrentUser() user: AuthUser | undefined, @Query('ids') ids = '') {
    const list = ids.split(',').map((s) => s.trim()).filter(Boolean);
    if (list.length < 2 || list.length > 4) throw new BadRequestException('Provide 2 to 4 Cricket IDs');
    const f = await this.stats.activeFormula();
    const players = [] as unknown[];
    for (const id of list) {
      const { p } = await this.player(user, id);
      const rows = await this.rowsFor(p.id);
      const a = this.analytics(rows, f.config);
      const c = a.career;
      players.push({
        cricketId: p.cricketId, displayName: p.displayName, photoUrl: p.photoUrl, playingRole: p.playingRole,
        sample: { matches: c.matches, innings: c.innings, overs: c.overs, lowSample: c.matches < f.config.qualification.minMatches },
        totals: { runs: c.runs, wickets: c.wickets, catches: c.catches, runOuts: c.runOuts, stumpings: c.stumpings },
        rates: {
          battingAverage: c.battingAverage, strikeRate: c.strikeRate, runsPerInnings: c.innings ? r2(c.runs / c.innings) : null,
          economy: c.economy, bowlingAverage: c.bowlingAverage, wicketsPerMatch: c.matches ? r2(c.wickets / c.matches) : null,
          dismissalsPerMatch: c.matches ? r2(c.dismissals / c.matches) : null, boundaryPct: c.boundaryPct, dotPct: c.dotPct,
        },
        ratings: a.intelligence?.ratings ?? null,
        form: a.intelligence?.recentFormIndex ?? null,
        consistency: a.intelligence?.consistencyScore ?? null,
        trend: a.intelligence?.performanceTrend ?? null,
        series: a.series.slice(-15).map((s) => ({ date: s.date, runs: s.runs, wickets: s.wickets, impact: s.impact?.total ?? null })),
      });
    }
    return { players, note: 'Rates are per innings / per match / per over so players with different match counts can be compared fairly. Low-sample players are flagged.' };
  }

  /** Personal development dashboard. Measured facts vs inferred insights are labelled separately. */
  @Get('players/:cricketId/development')
  async development(@CurrentUser() user: AuthUser, @Param('cricketId') cricketId: string) {
    const { p, owner } = await this.player(user, cricketId);
    if (!owner && !this.access.isSuper(user)) throw new ForbiddenException('Only the player can view their development dashboard');
    const rows = await this.rowsFor(p.id);
    const f = await this.stats.activeFormula();
    const a = this.analytics(rows, f.config);
    const c = a.career;
    const recent = rows.slice(-5);
    const prior = rows.slice(0, -5);
    const ra = aggregate(recent);
    const pa = aggregate(prior);
    const insights: { kind: 'MEASURED' | 'INFERRED'; metric: string; message: string; basis: Record<string, unknown> }[] = [];
    const add = (kind: 'MEASURED' | 'INFERRED', metric: string, message: string, basis: Record<string, unknown>) => insights.push({ kind, metric, message, basis });
    if (c.matches === 0) add('MEASURED', 'matches', 'No finalized matches yet — play and get a match finalized to unlock analytics.', {});
    if (c.strikeRate !== null) add('MEASURED', 'strikeRate', `Career batting strike rate is ${c.strikeRate} over ${c.ballsFaced} balls.`, { strikeRate: c.strikeRate, balls: c.ballsFaced });
    if (c.dotPct !== null && c.dotPct > 50 && c.ballsFaced >= 30) add('INFERRED', 'dotPct', `${c.dotPct}% of balls faced were dot balls. Rotating strike more often could lift your scoring rate. (Inferred from scorecard data only, not technique.)`, { dotPct: c.dotPct });
    if (c.economy !== null) add('MEASURED', 'economy', `Career economy rate is ${c.economy} across ${c.overs} overs.`, { economy: c.economy, overs: c.overs });
    if (ra.strikeRate !== null && pa.strikeRate !== null && recent.length >= 3 && prior.length >= 3) {
      const d = r2(ra.strikeRate - pa.strikeRate);
      add('MEASURED', 'recentStrikeRate', `Strike rate in your last ${recent.length} matches is ${ra.strikeRate} (${d >= 0 ? '+' : ''}${d} vs earlier matches).`, { recent: ra.strikeRate, earlier: pa.strikeRate });
    }
    if (ra.economy !== null && pa.economy !== null && recent.length >= 3 && prior.length >= 3) {
      const d = r2(ra.economy - pa.economy);
      add('MEASURED', 'recentEconomy', `Economy in recent matches is ${ra.economy} (${d >= 0 ? '+' : ''}${d} vs earlier).`, { recent: ra.economy, earlier: pa.economy });
    }
    if (a.intelligence?.performanceTrend.label === 'DECLINING') add('INFERRED', 'trend', 'Your match impact has trended down over recent matches. Consider reviewing recent scorecards.', { slope: a.intelligence.performanceTrend.slope });
    if (a.intelligence?.performanceTrend.label === 'IMPROVING') add('INFERRED', 'trend', 'Your match impact is trending upward — keep it going.', { slope: a.intelligence.performanceTrend.slope });

    const ratings = a.intelligence?.ratings;
    const strengths: string[] = [];
    const improve: string[] = [];
    if (ratings) {
      const ranked = (['batting', 'bowling', 'fielding'] as const).map((k) => [k, ratings[k]] as const).sort((x, y) => y[1] - x[1]);
      strengths.push(`Strongest rated area: ${ranked[0][0]} (${ranked[0][1]}/100)`);
      improve.push(`Lowest rated area: ${ranked[2][0]} (${ranked[2][1]}/100)`);
    }
    if (c.boundaryPct !== null && c.ballsFaced >= 30) (c.boundaryPct >= 15 ? strengths : improve).push(`Boundary percentage ${c.boundaryPct}%`);
    if (c.bowlingDotPct !== null && c.legalBallsBowled >= 30) (c.bowlingDotPct >= 45 ? strengths : improve).push(`Bowling dot-ball percentage ${c.bowlingDotPct}%`);

    const nextMilestone = (v: number, steps: number[]) => steps.find((s) => s > v) ?? Math.ceil((v + 1) / 500) * 500;
    const goals = [
      { metric: 'Career runs', current: c.runs, target: nextMilestone(c.runs, [50, 100, 250, 500, 1000, 2000]) },
      { metric: 'Career wickets', current: c.wickets, target: nextMilestone(c.wickets, [5, 10, 25, 50, 100]) },
      { metric: 'Matches played', current: c.matches, target: nextMilestone(c.matches, [3, 10, 25, 50, 100]) },
      ...(c.strikeRate !== null ? [{ metric: 'Strike rate', current: c.strikeRate, target: Math.ceil((c.strikeRate + 5) / 5) * 5 }] : []),
      ...(c.economy !== null && c.economy > 4 ? [{ metric: 'Economy rate (lower is better)', current: c.economy, target: Math.floor((c.economy - 0.5) * 2) / 2 }] : []),
    ];
    await this.prisma.$transaction([
      this.prisma.performanceInsight.deleteMany({ where: { playerId: p.id } }),
      this.prisma.performanceInsight.createMany({ data: insights.map((i) => ({ playerId: p.id, kind: i.kind, metric: i.metric, message: i.message, basis: i.basis as never })) }),
    ]);
    const achievements = await this.prisma.playerAchievement.findMany({ where: { playerId: p.id }, orderBy: { achievedAt: 'desc' } });
    return {
      disclaimer: 'MEASURED items come directly from verified scorecards. INFERRED items are statistical suggestions, not judgements of technique.',
      strengths, improve, insights, goals,
      milestones: achievements,
      careerProgress: a.seasons.map((s) => ({ season: s.season, matches: s.matches, runs: s.runs, wickets: s.wickets, strikeRate: s.strikeRate, economy: s.economy })),
      recentChanges: { recent: { matches: recent.length, runs: ra.runs, strikeRate: ra.strikeRate, wickets: ra.wickets, economy: ra.economy }, earlier: { matches: prior.length, runs: pa.runs, strikeRate: pa.strikeRate, wickets: pa.wickets, economy: pa.economy } },
    };
  }

  @Post('me/comparisons')
  save(@CurrentUser() user: AuthUser, @Body(V(z.object({ playerIds: z.array(z.string()).min(2).max(4) }))) dto: { playerIds: string[] }) {
    return this.prisma.playerComparison.create({ data: { userId: user.id, playerIds: dto.playerIds } });
  }

  @Get('me/comparisons')
  saved(@CurrentUser() user: AuthUser) {
    return this.prisma.playerComparison.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 20 });
  }
}
