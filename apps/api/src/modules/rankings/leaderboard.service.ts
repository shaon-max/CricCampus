import { BadRequestException, Injectable } from '@nestjs/common';
import { computeRatings, computeStandings, type TournamentMatchResult } from '@criccampus/scoring-engine';
import { PrismaService } from '../../prisma/prisma.service';
import { cached } from '../../common/cache';
import { aggregate, PerfService, toPerformance, type PerfRow } from '../stats/perf.service';
import { StatsService } from '../stats/stats.service';
import type { Prisma } from '../../generated/prisma/client';

export interface LeaderboardQuery {
  metric: string;
  institutionId?: string;
  institutionType?: string;
  division?: string;
  districtId?: string;
  departmentId?: string;
  hostelId?: string;
  tournamentId?: string;
  season?: string;
  from?: string;
  to?: string;
  minMatches?: number;
  minInnings?: number;
  minOvers?: number;
  limit?: number;
}

export const PLAYER_METRICS = [
  'runs', 'wickets', 'strikeRate', 'economy', 'battingAverage', 'sixes', 'fielding',
  'rating:OVERALL', 'rating:BATTING', 'rating:BOWLING', 'rating:ALL_ROUNDER', 'rating:FIELDING',
  'consistency', 'risingStars', 'emerging',
] as const;
export const UNIT_METRICS = ['teams', 'institutions', 'departments', 'hostels'] as const;

interface Aff { institutionId: string; institutionName: string; institutionSlug: string; institutionType: string; departmentId: string | null; departmentName: string | null; hostelId: string | null; hostelName: string | null; isHall: boolean; districtId: string | null; division: string | null }

@Injectable()
export class LeaderboardService {
  constructor(private readonly prisma: PrismaService, private readonly perf: PerfService, private readonly stats: StatsService) {}

  private async affiliations(): Promise<Map<string, Aff>> {
    return cached('affs', 60_000, async () => {
      const rows = await this.prisma.playerAffiliation.findMany({
        where: { isCurrent: true },
        select: { playerId: true, institutionId: true, departmentId: true, hostelId: true, institution: { select: { name: true, slug: true, type: true, districtId: true, district: { select: { division: true } }, verificationStatus: true } }, department: { select: { name: true } }, hostel: { select: { name: true, isHall: true } } },
      });
      return new Map(
        rows
          .filter((r) => r.institution.verificationStatus !== 'SUSPENDED')
          .map((r) => [r.playerId, {
            institutionId: r.institutionId, institutionName: r.institution.name, institutionSlug: r.institution.slug, institutionType: r.institution.type,
            departmentId: r.departmentId, departmentName: r.department?.name ?? null, hostelId: r.hostelId, hostelName: r.hostel?.name ?? null, isHall: r.hostel?.isHall ?? false,
            districtId: r.institution.districtId, division: r.institution.district?.division ?? null,
          }]),
      );
    });
  }

  private matchAff(a: Aff | undefined, q: LeaderboardQuery) {
    const needs = q.institutionId || q.institutionType || q.division || q.districtId || q.departmentId || q.hostelId;
    if (!needs) return true;
    if (!a) return false;
    return (!q.institutionId || a.institutionId === q.institutionId) && (!q.institutionType || a.institutionType === q.institutionType) && (!q.division || a.division === q.division) &&
      (!q.districtId || a.districtId === q.districtId) && (!q.departmentId || a.departmentId === q.departmentId) && (!q.hostelId || a.hostelId === q.hostelId);
  }

  private async playerInfo(ids: string[]) {
    const players = await this.prisma.player.findMany({ where: { id: { in: ids } }, select: { id: true, cricketId: true, displayName: true, photoUrl: true, playingRole: true, isPublic: true, showInstitution: true } });
    return new Map(players.map((p) => [p.id, p]));
  }

  async players(q: LeaderboardQuery) {
    if (!PLAYER_METRICS.includes(q.metric as never)) throw new BadRequestException(`Unknown metric. Use one of: ${PLAYER_METRICS.join(', ')}`);
    const key = `lb:${JSON.stringify(q)}`;
    return cached(key, 60_000, () => this.computePlayers(q));
  }

  private async computePlayers(q: LeaderboardQuery) {
    const limit = Math.min(q.limit ?? 100, 200);
    const rows = await this.perf.load({ tournamentId: q.tournamentId, season: q.season, from: q.from ? new Date(q.from) : undefined, to: q.to ? new Date(q.to) : undefined });
    const affs = await this.affiliations();
    const byPlayer = this.perf.byPlayer(rows.filter((r) => this.matchAff(affs.get(r.playerId), q)));
    const formula = await this.stats.activeFormula();
    const minMatches = q.minMatches ?? (q.metric.startsWith('rating') || q.metric === 'consistency' ? formula.config.qualification.minMatches : 1);
    const minInnings = q.minInnings ?? (['strikeRate', 'battingAverage'].includes(q.metric) ? 3 : 0);
    const minOvers = q.minOvers ?? (q.metric === 'economy' ? 5 : 0);

    type Entry = { playerId: string; value: number; display: string; matches: number; detail: Record<string, unknown> };
    const entries: Entry[] = [];
    const now = Date.now();
    let ratingHistory: Map<string, { now: number; then: number }> | null = null;
    if (q.metric === 'risingStars') ratingHistory = await this.ratingDeltas(90);

    for (const [playerId, prs] of byPlayer) {
      const a = aggregate(prs);
      if (a.matches < minMatches || a.innings < minInnings || a.legalBallsBowled < minOvers * 6) continue;
      const needRatings = q.metric.startsWith('rating') || ['consistency', 'risingStars', 'emerging'].includes(q.metric);
      const r = needRatings ? computeRatings(prs.map(toPerformance), formula.config, now) : null;
      let value: number | null = null;
      let display = '';
      const detail: Record<string, unknown> = { runs: a.runs, wickets: a.wickets, innings: a.innings, strikeRate: a.strikeRate, economy: a.economy, average: a.battingAverage };
      switch (q.metric) {
        case 'runs': value = a.runs; display = `${a.runs}`; break;
        case 'wickets': value = a.wickets; display = `${a.wickets}`; detail.best = a.bestFigures; break;
        case 'sixes': value = a.sixes; display = `${a.sixes}`; break;
        case 'strikeRate': value = a.strikeRate; display = `${a.strikeRate}`; break;
        case 'battingAverage': value = a.battingAverage ?? (a.innings ? a.runs : null); display = `${value}`; break;
        case 'economy': value = a.economy === null ? null : -a.economy; display = `${a.economy}`; break;
        case 'fielding': value = a.dismissals; display = `${a.catches}c ${a.runOuts}ro ${a.stumpings}st`; break;
        case 'consistency': value = r!.overall.breakdown.consistency; display = `${value}`; break;
        case 'emerging': {
          if (a.matches > 10) continue;
          if (!r!.overall.qualified) continue;
          value = r!.overall.rating; display = `${value}`; break;
        }
        case 'risingStars': {
          const d = ratingHistory?.get(playerId);
          if (!d || !r!.overall.qualified) continue;
          value = Math.round((d.now - d.then) * 100) / 100; display = `+${value}`; detail.from = d.then; detail.to = d.now;
          if (value <= 0) continue;
          break;
        }
        default: {
          const cat = q.metric.split(':')[1];
          const map = { OVERALL: r!.overall, BATTING: r!.batting, BOWLING: r!.bowling, ALL_ROUNDER: r!.allRounder, FIELDING: r!.fielding } as const;
          const c = map[cat as keyof typeof map];
          if (!c.qualified) continue;
          value = c.rating; display = `${c.rating}`; detail.breakdown = c.breakdown; detail.confidence = c.confidence;
        }
      }
      if (value === null || Number.isNaN(value)) continue;
      entries.push({ playerId, value, display, matches: a.matches, detail });
    }
    entries.sort((x, y) => y.value - x.value);
    const top = entries.slice(0, limit);
    const info = await this.playerInfo(top.map((e) => e.playerId));
    const visible = top.filter((e) => info.get(e.playerId)?.isPublic);
    return {
      metric: q.metric,
      qualification: { minMatches, minInnings, minOvers, onlyFinalizedMatches: true },
      totalQualified: entries.length,
      entries: visible.map((e, i) => {
        const p = info.get(e.playerId)!;
        const a = affs.get(e.playerId);
        return {
          rank: i + 1, playerId: e.playerId, cricketId: p.cricketId, name: p.displayName, photoUrl: p.photoUrl, playingRole: p.playingRole,
          institution: a && p.showInstitution ? { name: a.institutionName, slug: a.institutionSlug } : null,
          value: q.metric === 'economy' ? -e.value : e.value, display: e.display, matches: e.matches, detail: e.detail,
        };
      }),
    };
  }

  private async ratingDeltas(days: number) {
    const since = new Date(Date.now() - days * 86_400_000);
    const hist = await this.prisma.playerRatingHistory.findMany({ where: { category: 'OVERALL' }, orderBy: { recordedAt: 'asc' }, select: { playerId: true, rating: true, recordedAt: true } });
    const out = new Map<string, { now: number; then: number }>();
    for (const h of hist) {
      const cur = out.get(h.playerId);
      const v = Number(h.rating);
      if (!cur) out.set(h.playerId, { now: v, then: v });
      else {
        if (h.recordedAt <= since) cur.then = v;
        cur.now = v;
      }
    }
    return out;
  }

  // ------------------------------------------------------------ team & unit rankings

  async teams(q: LeaderboardQuery) {
    return cached(`lbt:${JSON.stringify(q)}`, 60_000, async () => {
      const where: Prisma.MatchWhereInput = { verificationStatus: 'FINALIZED', status: { in: ['COMPLETED', 'ABANDONED'] } };
      if (q.tournamentId) where.tournamentId = q.tournamentId;
      if (q.season) where.season = q.season;
      if (q.from || q.to) where.scheduledAt = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) };
      const matches = await this.prisma.match.findMany({ where, include: { innings: true } });
      const teamWhere: Prisma.TeamWhereInput = { isActive: true };
      if (q.institutionId) teamWhere.institutionId = q.institutionId;
      if (q.institutionType) teamWhere.institution = { type: q.institutionType as never };
      if (q.division) teamWhere.institution = { ...(teamWhere.institution as object), district: { division: q.division as never } };
      if (q.districtId) teamWhere.institution = { ...(teamWhere.institution as object), districtId: q.districtId };
      if (q.departmentId) teamWhere.departmentId = q.departmentId;
      if (q.hostelId) teamWhere.hostelId = q.hostelId;
      const teams = await this.prisma.team.findMany({ where: teamWhere, include: { institution: { select: { name: true, slug: true } } } });
      const ids = new Set(teams.map((t) => t.id));
      const results: TournamentMatchResult[] = matches
        .filter((m) => m.innings.length >= 1 && (ids.has(m.teamAId) || ids.has(m.teamBId)))
        .map((m) => {
          const i1 = m.innings.find((i) => i.number === 1);
          const i2 = m.innings.find((i) => i.number === 2);
          const first = i1 ? { teamId: i1.battingTeamId, runs: i1.runs, legalBalls: i1.legalBalls, allOut: i1.endReason === 'ALL_OUT' } : { teamId: m.teamAId, runs: 0, legalBalls: 0, allOut: false };
          const secondTeam = first.teamId === m.teamAId ? m.teamBId : m.teamAId;
          const second = i2 ? { teamId: i2.battingTeamId, runs: i2.runs, legalBalls: i2.legalBalls, allOut: i2.endReason === 'ALL_OUT' } : { teamId: secondTeam, runs: 0, legalBalls: 0, allOut: false };
          const outcome = m.resultType === 'WIN' ? { type: 'WIN' as const, winnerTeamId: m.winnerTeamId! } : m.resultType === 'TIE' ? { type: 'TIE' as const } : { type: 'NO_RESULT' as const };
          return { matchId: m.id, oversQuota: m.oversPerInnings, ballsPerOver: m.ballsPerOver, first, second, outcome };
        });
      const allTeamIds = [...new Set(results.flatMap((r) => [r.first.teamId, r.second.teamId]))];
      const table = computeStandings(allTeamIds, results).filter((r) => ids.has(r.teamId) && r.played >= (q.minMatches ?? 1));
      table.sort((a, b) => b.points / Math.max(1, b.played) - a.points / Math.max(1, a.played) || b.nrr - a.nrr || b.won - a.won);
      return {
        metric: 'teams',
        explanation: 'Ranked by points per match (win 2, tie/no-result 1), then net run rate. Finalized matches only.',
        entries: table.slice(0, q.limit ?? 100).map((r, i) => {
          const t = teams.find((x) => x.id === r.teamId)!;
          return { rank: i + 1, teamId: r.teamId, name: t.name, logoUrl: t.logoUrl, institution: t.institution, played: r.played, won: r.won, lost: r.lost, tied: r.tied, noResult: r.noResult, points: r.points, nrr: r.nrr, winPct: r.played - r.noResult ? Math.round((r.won / (r.played - r.noResult)) * 1000) / 10 : 0 };
        }),
      };
    });
  }

  /**
   * Institution / department / hall rankings. Score = 70% average OVERALL rating of the
   * unit's top-5 qualified players + 30% win% of the unit's teams (falls back to rating only).
   */
  async units(kind: 'institutions' | 'departments' | 'hostels', q: LeaderboardQuery) {
    return cached(`lbu:${kind}:${JSON.stringify(q)}`, 60_000, async () => {
      const players = await this.players({ ...q, metric: 'rating:OVERALL', limit: 200, institutionId: kind === 'institutions' ? undefined : q.institutionId });
      const affs = await this.affiliations();
      const teamTable = await this.teams({ ...q, metric: 'teams', limit: 1000, minMatches: 1 });
      const teams = await this.prisma.team.findMany({ select: { id: true, institutionId: true, departmentId: true, hostelId: true } });
      const unitOf = (a: Aff | undefined) => (kind === 'institutions' ? a?.institutionId : kind === 'departments' ? a?.departmentId : a?.hostelId) ?? null;
      const groups = new Map<string, { ratings: number[]; name: string; extra: Record<string, unknown> }>();
      for (const e of players.entries) {
        const a = affs.get(e.playerId);
        const u = unitOf(a);
        if (!u || !a) continue;
        if (kind === 'institutions' && q.institutionType && a.institutionType !== q.institutionType) continue;
        if (kind === 'hostels' && q.metric === 'halls' && !a.isHall) continue;
        const g = groups.get(u) ?? { ratings: [], name: kind === 'institutions' ? a.institutionName : kind === 'departments' ? a.departmentName! : a.hostelName!, extra: { institution: { name: a.institutionName, slug: a.institutionSlug } } };
        g.ratings.push(e.value);
        groups.set(u, g);
      }
      const teamUnit = (tid: string) => {
        const t = teams.find((x) => x.id === tid);
        return t ? (kind === 'institutions' ? t.institutionId : kind === 'departments' ? t.departmentId : t.hostelId) : null;
      };
      const winAgg = new Map<string, { w: number; p: number }>();
      for (const row of teamTable.entries) {
        const u = teamUnit(row.teamId);
        if (!u) continue;
        const cur = winAgg.get(u) ?? { w: 0, p: 0 };
        cur.w += row.won; cur.p += row.played - row.noResult;
        winAgg.set(u, cur);
      }
      const out = [...groups.entries()].map(([id, g]) => {
        const top = g.ratings.sort((a, b) => b - a).slice(0, 5);
        const avg = top.reduce((s, x) => s + x, 0) / top.length;
        const wa = winAgg.get(id);
        const winPct = wa && wa.p ? (wa.w / wa.p) * 100 : null;
        const score = Math.round((winPct === null ? avg : 0.7 * avg + 0.3 * winPct) * 100) / 100;
        return { id, name: g.name, ...g.extra, score, topPlayersAvg: Math.round(avg * 100) / 100, qualifiedPlayers: g.ratings.length, teamWinPct: winPct === null ? null : Math.round(winPct * 10) / 10 };
      });
      out.sort((a, b) => b.score - a.score);
      return {
        metric: kind,
        explanation: '70% average overall rating of the top-5 qualified players + 30% team win percentage (finalized matches only).',
        entries: out.slice(0, q.limit ?? 100).map((e, i) => ({ rank: i + 1, ...e })),
      };
    });
  }
}
