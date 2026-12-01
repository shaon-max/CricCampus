import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import crypto from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { JobsService } from '../../common/jobs.service';
import { StatsService } from '../stats/stats.service';
import { LeaderboardService } from './leaderboard.service';

export const DEFAULT_CATEGORIES = [
  { key: 'NATIONAL_TOP_OVERALL', name: 'Top 100 Overall Players', nameBn: 'সেরা ১০০ খেলোয়াড়', entityType: 'PLAYER', metric: 'rating:OVERALL' },
  { key: 'NATIONAL_TOP_BATTERS', name: 'Top 100 Batters', nameBn: 'সেরা ১০০ ব্যাটার', entityType: 'PLAYER', metric: 'rating:BATTING' },
  { key: 'NATIONAL_TOP_BOWLERS', name: 'Top 100 Bowlers', nameBn: 'সেরা ১০০ বোলার', entityType: 'PLAYER', metric: 'rating:BOWLING' },
  { key: 'NATIONAL_TOP_ALL_ROUNDERS', name: 'Top 100 All-rounders', nameBn: 'সেরা ১০০ অলরাউন্ডার', entityType: 'PLAYER', metric: 'rating:ALL_ROUNDER' },
  { key: 'BEST_FIELDERS', name: 'Best Fielders', nameBn: 'সেরা ফিল্ডার', entityType: 'PLAYER', metric: 'fielding' },
  { key: 'MOST_CONSISTENT', name: 'Most Consistent Players', nameBn: 'সবচেয়ে ধারাবাহিক', entityType: 'PLAYER', metric: 'consistency' },
  { key: 'RISING_STARS', name: 'Rising Stars (90 days)', nameBn: 'উদীয়মান তারকা', entityType: 'PLAYER', metric: 'risingStars' },
  { key: 'EMERGING_PLAYERS', name: 'Best Emerging Players', nameBn: 'সেরা নতুন খেলোয়াড়', entityType: 'PLAYER', metric: 'emerging' },
  { key: 'TOP_TEAMS', name: 'Top Campus Teams', nameBn: 'সেরা দল', entityType: 'TEAM', metric: 'teams' },
  { key: 'TOP_UNIVERSITIES', name: 'Top Universities', nameBn: 'সেরা বিশ্ববিদ্যালয়', entityType: 'INSTITUTION', metric: 'institutions:UNIVERSITY' },
  { key: 'TOP_COLLEGES', name: 'Top Colleges', nameBn: 'সেরা কলেজ', entityType: 'INSTITUTION', metric: 'institutions:COLLEGE' },
  { key: 'TOP_SCHOOLS', name: 'Top Schools', nameBn: 'সেরা স্কুল', entityType: 'INSTITUTION', metric: 'institutions:SCHOOL' },
  { key: 'TOP_HALLS', name: 'Top Residential Halls', nameBn: 'সেরা হল', entityType: 'HOSTEL', metric: 'hostels:halls' },
  { key: 'TOP_HOSTELS', name: 'Top Hostels', nameBn: 'সেরা হোস্টেল', entityType: 'HOSTEL', metric: 'hostels' },
  { key: 'TOP_DEPARTMENTS', name: 'Top Departments', nameBn: 'সেরা বিভাগ', entityType: 'DEPARTMENT', metric: 'departments' },
] as const;

@Injectable()
export class RankingsService implements OnModuleInit {
  private readonly log = new Logger('Rankings');
  constructor(private readonly prisma: PrismaService, private readonly lb: LeaderboardService, private readonly jobs: JobsService, private readonly stats: StatsService) {}

  async onModuleInit() {
    for (const c of DEFAULT_CATEGORIES) {
      await this.prisma.rankingCategory.upsert({ where: { key: c.key }, create: { ...c, entityType: c.entityType as never, minMatches: 3, minInnings: 0, maxEntries: 100 }, update: {} }).catch(() => undefined);
    }
  }

  /** Compute a ranking list for a category key with filters. */
  async compute(metric: string, filters: Record<string, string | undefined>, extra: { minMatches?: number; minInnings?: number } = {}) {
    const q = { metric, ...filters, ...extra, limit: 100 } as never;
    if (metric === 'teams') return this.lb.teams(q);
    if (metric.startsWith('institutions')) return this.lb.units('institutions', { ...(q as object), metric: 'institutions', institutionType: metric.split(':')[1] } as never);
    if (metric === 'departments') return this.lb.units('departments', q);
    if (metric.startsWith('hostels')) return this.lb.units('hostels', { ...(q as object), metric: metric.endsWith(':halls') ? 'halls' : 'hostels' } as never);
    return this.lb.players(q);
  }

  /** Publish immutable snapshots of every active category (national scope). */
  async publishSnapshots(scope: Record<string, string | undefined> = { level: 'NATIONAL' }) {
    const formula = await this.stats.activeFormula();
    const cats = await this.prisma.rankingCategory.findMany({ where: { isActive: true } });
    const scopeHash = crypto.createHash('sha1').update(JSON.stringify(scope)).digest('hex');
    let total = 0;
    for (const c of cats) {
      const { level: _l, ...filters } = scope;
      const res = (await this.compute(c.metric, filters, { minMatches: c.minMatches, minInnings: c.minInnings || undefined })) as { entries: { rank: number; playerId?: string; teamId?: string; id?: string; value?: number; score?: number; points?: number; detail?: unknown }[] };
      const prev = await this.prisma.rankingSnapshot.findFirst({ where: { categoryId: c.id, scopeHash }, orderBy: { generatedAt: 'desc' }, include: { entries: true } });
      const prevRank = new Map(prev?.entries.map((e) => [e.entityId, e.rank]) ?? []);
      const entries = res.entries.slice(0, c.maxEntries).map((e) => {
        const entityId = (e.playerId ?? e.teamId ?? e.id)!;
        return { rank: e.rank, entityId, value: Number(e.value ?? e.score ?? e.points ?? 0), previousRank: prevRank.get(entityId) ?? null, explanation: (e.detail ?? e) as never };
      });
      await this.prisma.rankingSnapshot.create({ data: { categoryId: c.id, scope: scope as never, scopeHash, formulaId: formula.id, entries: { create: entries } } });
      total += entries.length;
    }
    return { categories: cats.length, entries: total };
  }

  @Cron('30 2 * * *', { timeZone: 'Asia/Dhaka' })
  nightly() {
    this.jobs.enqueue('nightly-ranking-snapshots', () => this.publishSnapshots());
  }
}
