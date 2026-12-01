import { Controller, Get, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, type AuthUser } from '../../common/auth.decorators';
import { cached } from '../../common/cache';
import { PrismaService } from '../../prisma/prisma.service';
import { LeaderboardService } from '../rankings/leaderboard.service';
import { aggregate, PerfService } from '../stats/perf.service';
import { StatsService } from '../stats/stats.service';

const matchCard = {
  id: true, publicSlug: true, status: true, scheduledAt: true, venue: true, teamANameSnapshot: true, teamBNameSnapshot: true, teamAId: true, teamBId: true,
  resultText: true, isDemo: true, verificationStatus: true, oversPerInnings: true,
  teamA: { select: { logoUrl: true, shortName: true } }, teamB: { select: { logoUrl: true, shortName: true } },
  tournament: { select: { name: true, slug: true } }, institution: { select: { name: true, shortName: true } },
  innings: { select: { number: true, battingTeamId: true, runs: true, wickets: true, legalBalls: true, target: true }, orderBy: { number: 'asc' as const } },
};

@ApiTags('dashboard')
@Controller()
export class DashboardController {
  constructor(private readonly prisma: PrismaService, private readonly lb: LeaderboardService, private readonly perf: PerfService, private readonly stats: StatsService) {}

  @Public()
  @Get('dashboard/platform')
  platform() {
    return cached('dash:platform', 20_000, async () => {
      const since = new Date(Date.now() - 30 * 86_400_000);
      const [players, institutions, teams, matches, live, upcoming, tournaments, recent, upcomingList, liveList, featuredTournaments, top, teamRows] = await Promise.all([
        this.prisma.player.count(),
        this.prisma.institution.count({ where: { verificationStatus: { not: 'SUSPENDED' } } }),
        this.prisma.team.count({ where: { isActive: true } }),
        this.prisma.match.count({ where: { status: { not: 'CANCELLED' } } }),
        this.prisma.match.count({ where: { status: { in: ['LIVE', 'INNINGS_BREAK'] }, visibility: 'PUBLIC' } }),
        this.prisma.match.count({ where: { status: 'UPCOMING', visibility: 'PUBLIC' } }),
        this.prisma.tournament.count({ where: { status: { in: ['REGISTRATION_OPEN', 'REGISTRATION_CLOSED', 'ONGOING'] } } }),
        this.prisma.match.findMany({ where: { status: 'COMPLETED', visibility: 'PUBLIC' }, orderBy: { scheduledAt: 'desc' }, take: 6, select: matchCard }),
        this.prisma.match.findMany({ where: { status: 'UPCOMING', visibility: 'PUBLIC', scheduledAt: { gte: new Date(Date.now() - 6 * 3600_000) } }, orderBy: { scheduledAt: 'asc' }, take: 6, select: matchCard }),
        this.prisma.match.findMany({ where: { status: { in: ['LIVE', 'INNINGS_BREAK'] }, visibility: 'PUBLIC' }, orderBy: { updatedAt: 'desc' }, take: 6, select: matchCard }),
        this.prisma.tournament.findMany({ where: { status: { in: ['REGISTRATION_OPEN', 'ONGOING', 'COMPLETED'] } }, orderBy: [{ status: 'asc' }, { startsOn: 'desc' }], take: 6, include: { hostInstitution: { select: { name: true } }, _count: { select: { teams: true, matches: true } } } }),
        this.lb.players({ metric: 'rating:OVERALL', limit: 8 }),
        this.prisma.match.findMany({ where: { status: 'COMPLETED', verificationStatus: 'FINALIZED', scheduledAt: { gte: since }, resultType: 'WIN' }, select: { winnerTeamId: true } }),
      ]);
      const wins = new Map<string, number>();
      for (const r of teamRows) if (r.winnerTeamId) wins.set(r.winnerTeamId, (wins.get(r.winnerTeamId) ?? 0) + 1);
      const trendingIds = [...wins.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
      const trendingTeams = await this.prisma.team.findMany({ where: { id: { in: trendingIds.map((x) => x[0]) } }, select: { id: true, name: true, logoUrl: true, institution: { select: { name: true } } } });
      const institutionsShowcase = await this.prisma.institution.findMany({ where: { verificationStatus: 'VERIFIED' }, orderBy: { matches: { _count: 'desc' } }, take: 8, select: { id: true, name: true, slug: true, shortName: true, logoUrl: true, type: true, _count: { select: { teams: true, matches: true, affiliations: { where: { isCurrent: true } } } } } });
      return {
        totals: { players, institutions, teams, matches, live, upcoming, tournaments },
        liveMatches: liveList,
        upcomingMatches: upcomingList,
        recentResults: recent,
        featuredTournaments,
        topPlayers: top.entries,
        trendingTeams: trendingIds.map(([id, w]) => ({ ...trendingTeams.find((t) => t.id === id), winsLast30Days: w })),
        institutions: institutionsShowcase,
      };
    });
  }

  @Public()
  @Get('dashboard/national')
  national() {
    return cached('dash:national', 60_000, async () => {
      const [districts, insts, playersByInst, matchesByInst, topBat, topBowl, topAr, universities, colleges, teams, recent] = await Promise.all([
        this.prisma.district.findMany(),
        this.prisma.institution.findMany({ where: { verificationStatus: { not: 'SUSPENDED' } }, select: { id: true, districtId: true, type: true } }),
        this.prisma.playerAffiliation.groupBy({ by: ['institutionId'], where: { isCurrent: true }, _count: true }),
        this.prisma.match.groupBy({ by: ['institutionId'], where: { verificationStatus: 'FINALIZED' }, _count: true }),
        this.lb.players({ metric: 'rating:BATTING', limit: 5 }),
        this.lb.players({ metric: 'rating:BOWLING', limit: 5 }),
        this.lb.players({ metric: 'rating:ALL_ROUNDER', limit: 5 }),
        this.lb.units('institutions', { metric: 'institutions', institutionType: 'UNIVERSITY', limit: 5 }),
        this.lb.units('institutions', { metric: 'institutions', institutionType: 'COLLEGE', limit: 5 }),
        this.lb.teams({ metric: 'teams', limit: 5 }),
        this.prisma.match.findMany({ where: { verificationStatus: 'FINALIZED', visibility: 'PUBLIC' }, orderBy: { scheduledAt: 'desc' }, take: 6, select: matchCard }),
      ]);
      const divisionOf = new Map(districts.map((d) => [d.id, d.division]));
      const byDivision = new Map<string, { institutions: number; players: number; verifiedMatches: number }>();
      const pc = new Map(playersByInst.map((p) => [p.institutionId, p._count]));
      const mc = new Map(matchesByInst.map((p) => [p.institutionId, p._count]));
      for (const i of insts) {
        const div = (i.districtId && divisionOf.get(i.districtId)) || 'UNSPECIFIED';
        const cur = byDivision.get(div) ?? { institutions: 0, players: 0, verifiedMatches: 0 };
        cur.institutions++;
        cur.players += pc.get(i.id) ?? 0;
        cur.verifiedMatches += mc.get(i.id) ?? 0;
        byDivision.set(div, cur);
      }
      return {
        divisions: [...byDivision.entries()].map(([division, v]) => ({ division, ...v })).sort((a, b) => b.players - a.players),
        topBatters: topBat.entries,
        topBowlers: topBowl.entries,
        topAllRounders: topAr.entries,
        topUniversities: universities.entries,
        topColleges: colleges.entries,
        topTeams: teams.entries,
        recentVerified: recent,
      };
    });
  }

  @Public()
  @Get('institutions/:id/dashboard')
  institution(@Param('id') id: string) {
    return cached(`dash:inst:${id}`, 30_000, async () => {
      const inst = await this.prisma.institution.findFirst({ where: { OR: [{ id }, { slug: id }] } });
      if (!inst) return null;
      const [depts, hostels, teamRank, topPlayers, recent, upcoming, tournaments, affs] = await Promise.all([
        this.lb.units('departments', { metric: 'departments', institutionId: inst.id, limit: 20 }),
        this.lb.units('hostels', { metric: 'hostels', institutionId: inst.id, limit: 20 }),
        this.lb.teams({ metric: 'teams', institutionId: inst.id, limit: 20 }),
        this.lb.players({ metric: 'rating:OVERALL', institutionId: inst.id, limit: 10 }),
        this.prisma.match.findMany({ where: { OR: [{ institutionId: inst.id }, { teamA: { institutionId: inst.id } }, { teamB: { institutionId: inst.id } }], status: { in: ['COMPLETED', 'LIVE', 'INNINGS_BREAK'] }, visibility: 'PUBLIC' }, orderBy: { scheduledAt: 'desc' }, take: 8, select: matchCard }),
        this.prisma.match.findMany({ where: { OR: [{ institutionId: inst.id }, { teamA: { institutionId: inst.id } }, { teamB: { institutionId: inst.id } }], status: 'UPCOMING', visibility: 'PUBLIC' }, orderBy: { scheduledAt: 'asc' }, take: 8, select: matchCard }),
        this.prisma.tournament.findMany({ where: { hostInstitutionId: inst.id, status: { in: ['REGISTRATION_OPEN', 'REGISTRATION_CLOSED', 'ONGOING', 'COMPLETED'] } }, orderBy: { startsOn: 'desc' }, take: 8 }),
        this.prisma.playerAffiliation.findMany({ where: { institutionId: inst.id, isCurrent: true }, select: { playerId: true, departmentId: true, hostelId: true, department: { select: { name: true } }, hostel: { select: { name: true } } } }),
      ]);
      // department / hall aggregate batting & bowling from finalized matches
      const rows = await this.perf.load({ playerIds: affs.map((a) => a.playerId) });
      const sumBy = (key: 'departmentId' | 'hostelId') => {
        const out = new Map<string, { name: string; players: Set<string>; runs: number; wickets: number; matches: Set<string> }>();
        const affOf = new Map(affs.map((a) => [a.playerId, a]));
        for (const r of rows) {
          const a = affOf.get(r.playerId);
          const k = a?.[key];
          if (!a || !k) continue;
          const cur = out.get(k) ?? { name: (key === 'departmentId' ? a.department?.name : a.hostel?.name) ?? '', players: new Set(), runs: 0, wickets: 0, matches: new Set() };
          cur.players.add(r.playerId);
          cur.runs += r.batting?.runs ?? 0;
          cur.wickets += r.bowling?.wickets ?? 0;
          cur.matches.add(r.matchId);
          out.set(k, cur);
        }
        return [...out.entries()].map(([id, v]) => ({ id, name: v.name, players: v.players.size, runs: v.runs, wickets: v.wickets, matches: v.matches.size })).sort((a, b) => b.runs + b.wickets * 20 - (a.runs + a.wickets * 20));
      };
      const totals = aggregate(rows);
      return {
        stats: { players: affs.length, runs: totals.runs, wickets: totals.wickets, matches: new Set(rows.map((r) => r.matchId)).size },
        departmentPerformance: sumBy('departmentId'),
        hostelPerformance: sumBy('hostelId'),
        departmentRanking: depts.entries,
        hostelRanking: hostels.entries,
        teamRankings: teamRank.entries,
        topPlayers: topPlayers.entries,
        recentMatches: recent,
        upcomingMatches: upcoming,
        tournaments,
      };
    });
  }

  @Get('dashboard/me')
  async me(@CurrentUser() user: AuthUser) {
    const player = user.playerId ? await this.prisma.player.findUnique({ where: { id: user.playerId } }) : null;
    const summary = player ? await this.stats.profileSummary(player.id) : null;
    const myTeams = await this.prisma.team.findMany({ where: { isActive: true, OR: [{ createdById: user.id }, { members: { some: { leftAt: null, player: { userId: user.id } } } }] }, select: { id: true, name: true, logoUrl: true, institution: { select: { name: true } } } });
    const teamIds = myTeams.map((t) => t.id);
    const [upcoming, scoring, invitations, managedInstitutions, managedTournaments, pendingCorrections] = await Promise.all([
      this.prisma.match.findMany({ where: { status: { in: ['UPCOMING', 'LIVE', 'INNINGS_BREAK'] }, OR: [{ teamAId: { in: teamIds } }, { teamBId: { in: teamIds } }] }, orderBy: { scheduledAt: 'asc' }, take: 8, select: matchCard }),
      this.prisma.match.findMany({ where: { status: { in: ['UPCOMING', 'LIVE', 'INNINGS_BREAK'] }, OR: [{ officials: { some: { userId: user.id, role: 'SCORER' } } }, { createdById: user.id }] }, orderBy: { scheduledAt: 'asc' }, take: 10, select: matchCard }),
      user.playerId ? this.prisma.teamInvitation.count({ where: { playerId: user.playerId, status: 'PENDING' } }) : 0,
      this.prisma.institution.findMany({ where: { id: { in: user.roles.filter((r) => r.role === 'INSTITUTION_ADMIN').map((r) => r.institutionId!) } }, select: { id: true, name: true, slug: true, verificationStatus: true } }),
      this.prisma.tournament.findMany({ where: { OR: [{ organizerId: user.id }, { roles: { some: { userId: user.id } } }] }, select: { id: true, name: true, slug: true, status: true }, orderBy: { startsOn: 'desc' }, take: 10 }),
      this.prisma.scoreCorrection.count({ where: { status: 'PENDING', match: { institutionId: { in: user.roles.filter((r) => r.role === 'INSTITUTION_ADMIN').map((r) => r.institutionId!) } } } }),
    ]);
    return { player: player && { cricketId: player.cricketId, displayName: player.displayName, photoUrl: player.photoUrl, playingRole: player.playingRole }, summary, teams: myTeams, upcoming, scoring, pendingInvitations: invitations, managedInstitutions, managedTournaments, pendingCorrections };
  }
}
