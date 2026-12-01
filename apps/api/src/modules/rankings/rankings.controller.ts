import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { DEFAULT_RATING_CONFIG } from '@criccampus/scoring-engine';
import { z } from 'zod';
import { CurrentUser, Public, type AuthUser } from '../../common/auth.decorators';
import { AccessService } from '../../common/access.service';
import { AuditService } from '../../common/audit.service';
import { invalidateCache } from '../../common/cache';
import { JobsService } from '../../common/jobs.service';
import { V } from '../../common/zod.pipe';
import { PrismaService } from '../../prisma/prisma.service';
import { StatsService } from '../stats/stats.service';
import { LeaderboardService } from './leaderboard.service';
import { RankingsService } from './rankings.service';

const num = z.number().min(0).max(1000);
const FormulaSchema = z.object({
  description: z.string().min(3).max(300),
  config: z.object({
    shrinkageK: z.number().min(0).max(50),
    recencyHalfLifeDays: z.number().min(7).max(3650),
    consistencyWeight: z.number().min(0).max(0.5),
    consistencyWindow: z.number().int().min(3).max(50),
    winBonus: z.number().min(0).max(0.5),
    priors: z.object({ batting: num, bowling: num, fielding: num, overall: num }),
    scales: z.object({ batting: num.min(1), bowling: num.min(1), fielding: num.min(1), overall: num.min(1) }),
    qualification: z.object({ minMatches: z.number().int().min(1).max(100), minBattingInnings: z.number().int().min(0).max(100), minBowlingOvers: z.number().min(0).max(500) }),
    weights: z.object({ wicket: num, maiden: num, economyPerOver: num, catch: num, runOut: num, stumping: num, tempo: z.number().min(0).max(2), milestone30: num, milestone50: num, milestone100: num }),
  }),
});

const filterKeys = ['institutionId', 'institutionType', 'division', 'districtId', 'departmentId', 'hostelId', 'tournamentId', 'season', 'from', 'to'] as const;

@ApiTags('rankings')
@Controller()
export class RankingsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lb: LeaderboardService,
    private readonly rankings: RankingsService,
    private readonly access: AccessService,
    private readonly jobs: JobsService,
    private readonly stats: StatsService,
    private readonly audit: AuditService,
  ) {}

  /** Generic leaderboard: ?metric=runs|wickets|rating:OVERALL|teams|institutions|departments|hostels … plus filters. */
  @Public()
  @Get('leaderboards')
  async leaderboard(@Query() query: Record<string, string>) {
    const metric = query.metric ?? 'rating:OVERALL';
    const filters: Record<string, string | undefined> = {};
    for (const k of filterKeys) if (query[k]) filters[k] = query[k];
    const base = { ...filters, minMatches: query.minMatches ? Number(query.minMatches) : undefined, minInnings: query.minInnings ? Number(query.minInnings) : undefined, minOvers: query.minOvers ? Number(query.minOvers) : undefined, limit: query.limit ? Number(query.limit) : undefined };
    if (metric === 'teams') return this.lb.teams({ metric, ...base });
    if (metric === 'institutions' || metric === 'departments' || metric === 'hostels' || metric === 'halls') {
      return this.lb.units(metric === 'halls' ? 'hostels' : metric, { metric, ...base });
    }
    return this.lb.players({ metric, ...base });
  }

  @Public()
  @Get('rankings/categories')
  categories() {
    return this.prisma.rankingCategory.findMany({ where: { isActive: true }, orderBy: { key: 'asc' } });
  }

  /** Category ranking (live). National by default; filters narrow it (division/district/institution…). */
  @Public()
  @Get('rankings/:key')
  async category(@Param('key') key: string, @Query() query: Record<string, string>) {
    const c = await this.prisma.rankingCategory.findUnique({ where: { key } });
    if (!c) throw new NotFoundException('Unknown ranking category');
    const filters: Record<string, string | undefined> = {};
    for (const k of filterKeys) if (query[k]) filters[k] = query[k];
    const res = await this.rankings.compute(c.metric, filters, { minMatches: c.minMatches, minInnings: c.minInnings || undefined });
    const latest = await this.prisma.rankingSnapshot.findFirst({ where: { categoryId: c.id }, orderBy: { generatedAt: 'desc' }, select: { generatedAt: true, entries: { select: { entityId: true, rank: true } } } });
    const prev = new Map(latest?.entries.map((e) => [e.entityId, e.rank]) ?? []);
    return {
      category: c,
      ...res,
      lastSnapshotAt: latest?.generatedAt ?? null,
      entries: (res as { entries: Record<string, unknown>[] }).entries.map((e) => ({ ...e, previousRank: prev.get((e.playerId ?? e.teamId ?? e.id) as string) ?? null })),
    };
  }

  @Public()
  @Get('rankings/history/:cricketId')
  async history(@Param('cricketId') cricketId: string) {
    const p = await this.prisma.player.findFirst({ where: { cricketId: cricketId.toUpperCase() } });
    if (!p) throw new NotFoundException();
    const [entries, ratings] = await Promise.all([
      this.prisma.rankingEntry.findMany({ where: { entityId: p.id }, include: { snapshot: { select: { generatedAt: true, category: { select: { key: true, name: true } } } } }, orderBy: { snapshot: { generatedAt: 'asc' } } }),
      this.prisma.playerRatingHistory.findMany({ where: { playerId: p.id }, orderBy: { recordedAt: 'asc' } }),
    ]);
    return {
      rankings: entries.map((e) => ({ category: e.snapshot.category, rank: e.rank, value: Number(e.value), at: e.snapshot.generatedAt })),
      ratings: ratings.map((r) => ({ category: r.category, rating: Number(r.rating), at: r.recordedAt, matchId: r.matchId, formulaVersion: r.formulaVersion })),
    };
  }

  @Public()
  @Get('rating-methodology')
  async methodology() {
    const f = await this.stats.activeFormula();
    return {
      version: f.version,
      config: f.config,
      summary: [
        'Only finalized (verified) completed matches count. Cancelled and unverified matches never count.',
        'Each match yields a batting, bowling and fielding impact measured against that match’s own scoring rate.',
        'Batting: runs ± tempo bonus (strike rate vs match rate, capped at ±50% of runs) + milestone bonuses.',
        'Bowling: wickets × weight + maidens × weight + economy bonus vs match economy (capped).',
        'Fielding: catches, run-outs and stumpings × weights. Wins add a small bonus; higher-level tournaments a multiplier.',
        'Per category, impacts are averaged with recency weighting, then shrunk toward a prior: (n·mean + k·prior)/(n + k).',
        'The shrunk value maps to 0–100 via 100·(1 − e^(−x/scale)); consistency (1 − coefficient of variation) is blended in.',
        'All-rounder rating = geometric mean of batting and bowling ratings. Minimum matches/innings/overs apply for ranking.',
      ],
    };
  }

  // ------------------------------------------------------------ admin: formulas & snapshots

  @Get('admin/rating-formulas')
  async formulas(@CurrentUser() user: AuthUser) {
    this.access.assertSuper(user);
    await this.stats.activeFormula();
    return { formulas: await this.prisma.ratingFormula.findMany({ orderBy: { version: 'desc' } }), defaults: DEFAULT_RATING_CONFIG };
  }

  @Post('admin/rating-formulas')
  async createFormula(@CurrentUser() user: AuthUser, @Body(V(FormulaSchema)) dto: z.infer<typeof FormulaSchema>) {
    this.access.assertSuper(user);
    const last = await this.prisma.ratingFormula.findFirst({ orderBy: { version: 'desc' } });
    const f = await this.prisma.ratingFormula.create({ data: { version: (last?.version ?? 0) + 1, description: dto.description, config: dto.config as never, createdById: user.id } });
    await this.audit.log({ actorId: user.id, action: 'RANKING.FORMULA_CREATED', entityType: 'RatingFormula', entityId: f.id, after: f });
    return f;
  }

  @Post('admin/rating-formulas/:id/activate')
  async activate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    this.access.assertSuper(user);
    const f = await this.prisma.ratingFormula.findUnique({ where: { id } });
    if (!f) throw new NotFoundException();
    await this.prisma.$transaction([this.prisma.ratingFormula.updateMany({ data: { isActive: false } }), this.prisma.ratingFormula.update({ where: { id }, data: { isActive: true } })]);
    await this.audit.log({ actorId: user.id, action: 'RANKING.FORMULA_ACTIVATED', entityType: 'RatingFormula', entityId: id });
    invalidateCache('');
    const job = this.jobs.enqueue(`recalculate-ratings-v${f.version}`, async () => ({ players: await this.stats.recomputeAll() }));
    return { ok: true, job };
  }

  @Post('admin/rankings/recalculate')
  recalc(@CurrentUser() user: AuthUser) {
    this.access.assertSuper(user);
    return this.jobs.enqueue('recalculate-all-ratings', async () => ({ players: await this.stats.recomputeAll() }));
  }

  @Post('admin/rankings/snapshots')
  async snapshot(@CurrentUser() user: AuthUser, @Body() body: { division?: string; districtId?: string; season?: string }) {
    this.access.assertSuper(user);
    const scope: Record<string, string | undefined> = { level: body?.division ? 'DIVISION' : body?.districtId ? 'DISTRICT' : 'NATIONAL', ...body };
    await this.audit.log({ actorId: user.id, action: 'RANKING.SNAPSHOT_REQUESTED', entityType: 'RankingSnapshot', entityId: 'all', after: scope });
    return this.jobs.enqueue('publish-ranking-snapshots', () => this.rankings.publishSnapshots(scope));
  }

  @Get('rankings-snapshots')
  @Public()
  async snapshots(@Query('category') category?: string) {
    return this.prisma.rankingSnapshot.findMany({
      where: category ? { category: { key: category } } : {},
      orderBy: { generatedAt: 'desc' },
      take: 50,
      include: { category: { select: { key: true, name: true } }, _count: { select: { entries: true } } },
    });
  }

  @Post('admin/ranking-categories/:key')
  async updateCategory(@CurrentUser() user: AuthUser, @Param('key') key: string, @Body() body: { minMatches?: number; minInnings?: number; maxEntries?: number; isActive?: boolean }) {
    this.access.assertSuper(user);
    const data: Record<string, unknown> = {};
    for (const k of ['minMatches', 'minInnings', 'maxEntries'] as const) if (body?.[k] !== undefined) {
      const n = Number(body[k]);
      if (!Number.isInteger(n) || n < 0 || n > 1000) throw new BadRequestException(`${k} must be an integer 0–1000`);
      data[k] = n;
    }
    if (typeof body?.isActive === 'boolean') data.isActive = body.isActive;
    return this.prisma.rankingCategory.update({ where: { key }, data });
  }
}
