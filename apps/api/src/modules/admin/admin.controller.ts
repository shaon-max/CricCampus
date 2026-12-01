import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, type AuthUser } from '../../common/auth.decorators';
import { AccessService } from '../../common/access.service';
import { AuditService, NotificationService } from '../../common/audit.service';
import { invalidateCache } from '../../common/cache';
import { JobsService } from '../../common/jobs.service';
import { V } from '../../common/zod.pipe';
import { PrismaService } from '../../prisma/prisma.service';
import { LiveGateway } from '../matches/live.gateway';
import type { Prisma } from '../../generated/prisma/client';

const Dispute = z.object({
  type: z.enum(['WRONG_SCORE', 'FAKE_MATCH', 'DUPLICATE_PLAYER', 'IDENTITY_CLAIM', 'INELIGIBLE_PLAYER', 'OTHER']),
  matchId: z.string().optional(),
  cricketId: z.string().optional(),
  description: z.string().min(10).max(2000),
});
const DisputeUpd = z.object({ status: z.enum(['OPEN', 'UNDER_REVIEW', 'RESOLVED', 'DISMISSED']).optional(), resolution: z.string().max(2000).optional(), assigneeId: z.string().nullable().optional() });

@ApiTags('admin')
@Controller()
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly jobs: JobsService,
    private readonly live: LiveGateway,
  ) {}

  // ------------------------------------------------------------ disputes (any user can file)

  @Post('disputes')
  async file(@CurrentUser() user: AuthUser, @Body(V(Dispute)) dto: z.infer<typeof Dispute>) {
    let playerId: string | undefined;
    if (dto.cricketId) {
      const p = await this.prisma.player.findFirst({ where: { cricketId: dto.cricketId.toUpperCase() } });
      if (!p) throw new NotFoundException('Player not found');
      playerId = p.id;
    }
    if (dto.matchId) {
      const m = await this.prisma.match.findFirst({ where: { OR: [{ id: dto.matchId }, { publicSlug: dto.matchId }] } });
      if (!m) throw new NotFoundException('Match not found');
      dto.matchId = m.id;
    }
    const recent = await this.prisma.disputeReport.count({ where: { reporterId: user.id, createdAt: { gte: new Date(Date.now() - 86_400_000) } } });
    if (recent >= 10) throw new BadRequestException('Too many reports today');
    const d = await this.prisma.disputeReport.create({ data: { type: dto.type, matchId: dto.matchId, playerId, description: dto.description, reporterId: user.id } });
    const supers = await this.prisma.userRole.findMany({ where: { role: 'SUPER_ADMIN' } });
    await this.notify.notify(supers.map((s) => s.userId), { type: 'DISPUTE', title: 'New dispute report', body: dto.type.replace(/_/g, ' '), link: '/admin/disputes' });
    await this.audit.log({ actorId: user.id, action: 'DISPUTE.FILED', entityType: 'DisputeReport', entityId: d.id });
    return d;
  }

  @Get('disputes')
  async disputes(@CurrentUser() user: AuthUser, @Query('status') status?: string) {
    const where: Prisma.DisputeReportWhereInput = status ? { status: status as never } : {};
    if (!this.access.isSuper(user)) {
      const inst = user.roles.filter((r) => r.role === 'INSTITUTION_ADMIN').map((r) => r.institutionId!);
      where.OR = [{ reporterId: user.id }, { match: { institutionId: { in: inst } } }];
    }
    const rows = await this.prisma.disputeReport.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { match: { select: { id: true, publicSlug: true, teamANameSnapshot: true, teamBNameSnapshot: true, verificationStatus: true, institutionId: true } }, reporter: { select: { username: true, fullName: true } }, assignee: { select: { username: true } } },
    });
    const players = await this.prisma.player.findMany({ where: { id: { in: rows.map((r) => r.playerId!).filter(Boolean) } }, select: { id: true, cricketId: true, displayName: true } });
    return rows.map((r) => ({ ...r, player: players.find((p) => p.id === r.playerId) ?? null }));
  }

  @Patch('disputes/:id')
  async updateDispute(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(DisputeUpd)) dto: z.infer<typeof DisputeUpd>) {
    const d = await this.prisma.disputeReport.findUnique({ where: { id }, include: { match: true } });
    if (!d) throw new NotFoundException();
    const ok = this.access.isSuper(user) || (d.match && this.access.isInstitutionAdmin(user, d.match.institutionId));
    if (!ok) throw new ForbiddenException();
    const resolved = dto.status === 'RESOLVED' || dto.status === 'DISMISSED';
    const u = await this.prisma.disputeReport.update({ where: { id }, data: { ...dto, resolvedAt: resolved ? new Date() : null } });
    await this.audit.log({ actorId: user.id, action: 'DISPUTE.UPDATED', entityType: 'DisputeReport', entityId: id, before: d, after: u });
    if (resolved) await this.notify.notify([d.reporterId], { type: 'DISPUTE', title: `Report ${dto.status!.toLowerCase()}`, body: dto.resolution ?? '', link: '/disputes' });
    return u;
  }

  // ------------------------------------------------------------ national super admin

  @Get('admin/overview')
  async overview(@CurrentUser() user: AuthUser) {
    this.access.assertSuper(user);
    const [users, players, institutions, pendingInst, suspended, teams, matches, live, finalized, tournaments, pendingTournaments, openDisputes, pendingCorrections, recentAudit, byStatus, byType] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.player.count(),
      this.prisma.institution.count(),
      this.prisma.institution.count({ where: { verificationStatus: 'PENDING' } }),
      this.prisma.institution.count({ where: { verificationStatus: 'SUSPENDED' } }),
      this.prisma.team.count(),
      this.prisma.match.count(),
      this.prisma.match.count({ where: { status: { in: ['LIVE', 'INNINGS_BREAK'] } } }),
      this.prisma.match.count({ where: { verificationStatus: 'FINALIZED' } }),
      this.prisma.tournament.count({ where: { status: { in: ['REGISTRATION_OPEN', 'REGISTRATION_CLOSED', 'ONGOING'] } } }),
      this.prisma.tournament.count({ where: { status: 'PENDING_APPROVAL' } }),
      this.prisma.disputeReport.count({ where: { status: { in: ['OPEN', 'UNDER_REVIEW'] } } }),
      this.prisma.scoreCorrection.count({ where: { status: 'PENDING' } }),
      this.prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 15, include: { actor: { select: { username: true } } } }),
      this.prisma.match.groupBy({ by: ['status'], _count: true }),
      this.prisma.institution.groupBy({ by: ['type'], _count: true }),
    ]);
    return {
      totals: { users, players, institutions, pendingInst, suspended, teams, matches, live, finalized, tournaments, pendingTournaments, openDisputes, pendingCorrections },
      matchesByStatus: byStatus.map((b) => ({ status: b.status, count: b._count })),
      institutionsByType: byType.map((b) => ({ type: b.type, count: b._count })),
      recentAudit,
      sockets: await this.live.stats(),
      jobs: this.jobs.list().slice(0, 10),
    };
  }

  @Get('admin/institutions')
  async institutions(@CurrentUser() user: AuthUser, @Query('status') status?: string) {
    this.access.assertSuper(user);
    return this.prisma.institution.findMany({
      where: status ? { verificationStatus: status as never } : {},
      orderBy: { createdAt: 'desc' },
      include: { district: true, verifications: { orderBy: { createdAt: 'desc' }, take: 3 }, roles: { where: { role: 'INSTITUTION_ADMIN' }, include: { user: { select: { username: true, email: true, fullName: true } } } }, _count: { select: { teams: true, matches: true, affiliations: { where: { isCurrent: true } } } } },
    });
  }

  @Post('admin/institutions/:id/:action')
  async institutionAction(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('action') action: string, @Body() body: { notes?: string }) {
    this.access.assertSuper(user);
    const map: Record<string, 'VERIFIED' | 'REJECTED' | 'SUSPENDED'> = { verify: 'VERIFIED', reject: 'REJECTED', suspend: 'SUSPENDED', reinstate: 'VERIFIED' };
    const status = map[action];
    if (!status) throw new BadRequestException('Unknown action');
    const before = await this.prisma.institution.findUniqueOrThrow({ where: { id } });
    const inst = await this.prisma.institution.update({ where: { id }, data: { verificationStatus: status } });
    await this.prisma.institutionVerification.updateMany({ where: { institutionId: id, status: 'PENDING' }, data: { status: status === 'VERIFIED' ? 'VERIFIED' : 'REJECTED', reviewedById: user.id, reviewedAt: new Date(), notes: body?.notes } });
    await this.audit.log({ actorId: user.id, action: `INSTITUTION.${action.toUpperCase()}`, entityType: 'Institution', entityId: id, before: { status: before.verificationStatus }, after: { status, notes: body?.notes } });
    const admins = await this.prisma.userRole.findMany({ where: { institutionId: id, role: 'INSTITUTION_ADMIN' } });
    await this.notify.notify(admins.map((a) => a.userId), { type: 'INSTITUTION_VERIFICATION', title: `Institution ${status.toLowerCase()}`, body: `${inst.name}${body?.notes ? `: ${body.notes}` : ''}`, link: `/manage/institutions/${id}` });
    invalidateCache('');
    return inst;
  }

  @Get('admin/tournaments')
  async tournaments(@CurrentUser() user: AuthUser, @Query('status') status = 'PENDING_APPROVAL') {
    this.access.assertSuper(user);
    return this.prisma.tournament.findMany({ where: { status: status as never }, orderBy: { createdAt: 'desc' }, include: { hostInstitution: { select: { name: true } }, organizer: { select: { username: true, fullName: true } }, district: true, _count: { select: { teams: true, matches: true } } } });
  }

  @Get('admin/users')
  async users(@CurrentUser() user: AuthUser, @Query('q') q = '') {
    this.access.assertSuper(user);
    return this.prisma.user.findMany({
      where: q ? { OR: [{ username: { contains: q.toLowerCase() } }, { email: { contains: q.toLowerCase() } }, { fullName: { contains: q, mode: 'insensitive' } }] } : {},
      take: 50,
      orderBy: { createdAt: 'desc' },
      select: { id: true, username: true, email: true, fullName: true, isActive: true, createdAt: true, lastLoginAt: true, emailVerifiedAt: true, roles: { include: { institution: { select: { name: true } } } }, player: { select: { cricketId: true } } },
    });
  }

  @Post('admin/users/:id/roles')
  async grantGlobal(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(z.object({ role: z.enum(['SUPER_ADMIN', 'TOURNAMENT_ORGANIZER', 'MATCH_SCORER']) }))) dto: { role: 'SUPER_ADMIN' | 'TOURNAMENT_ORGANIZER' | 'MATCH_SCORER' }) {
    this.access.assertSuper(user);
    const exists = await this.prisma.userRole.findFirst({ where: { userId: id, role: dto.role, institutionId: null, tournamentId: null } });
    if (exists) return exists;
    const r = await this.prisma.userRole.create({ data: { userId: id, role: dto.role, grantedById: user.id } });
    await this.audit.log({ actorId: user.id, action: 'ROLE.GRANTED_GLOBAL', entityType: 'UserRole', entityId: r.id, after: r });
    return r;
  }

  @Post('admin/roles/:roleId/revoke')
  async revoke(@CurrentUser() user: AuthUser, @Param('roleId') roleId: string) {
    this.access.assertSuper(user);
    const r = await this.prisma.userRole.findUniqueOrThrow({ where: { id: roleId } });
    if (r.role === 'SUPER_ADMIN' && (await this.prisma.userRole.count({ where: { role: 'SUPER_ADMIN' } })) <= 1) throw new BadRequestException('Cannot remove the last super admin');
    await this.prisma.userRole.delete({ where: { id: roleId } });
    await this.audit.log({ actorId: user.id, action: 'ROLE.REVOKED', entityType: 'UserRole', entityId: roleId, before: r });
    return { ok: true };
  }

  @Post('admin/users/:id/:action')
  async userAction(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('action') action: string) {
    this.access.assertSuper(user);
    if (!['disable', 'enable'].includes(action)) throw new BadRequestException('Unknown action');
    if (id === user.id) throw new BadRequestException('You cannot disable yourself');
    const u = await this.prisma.user.update({ where: { id }, data: { isActive: action === 'enable' } });
    if (action === 'disable') await this.prisma.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.audit.log({ actorId: user.id, action: `USER.${action.toUpperCase()}D`, entityType: 'User', entityId: id });
    return { id: u.id, isActive: u.isActive };
  }

  @Get('admin/audit')
  async auditLog(@CurrentUser() user: AuthUser, @Query('action') action?: string, @Query('entityType') entityType?: string, @Query('take') take = '100') {
    this.access.assertSuper(user);
    return this.prisma.auditLog.findMany({
      where: { ...(action ? { action: { contains: action.toUpperCase() } } : {}), ...(entityType ? { entityType } : {}) },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Number(take) || 100, 500),
      include: { actor: { select: { username: true } } },
    });
  }

  /** Heuristic anti-fraud signals. These are flags for human review, not verdicts. */
  @Get('admin/suspicious')
  async suspicious(@CurrentUser() user: AuthUser) {
    this.access.assertSuper(user);
    const flags: { severity: 'HIGH' | 'MEDIUM' | 'LOW'; kind: string; message: string; link?: string }[] = [];
    // 1. implausible batting rates / team scoring
    const hot = await this.prisma.battingInnings.findMany({ where: { balls: { gt: 0 }, innings: { match: { status: 'COMPLETED' } } }, select: { runs: true, balls: true, playerId: true, innings: { select: { match: { select: { publicSlug: true, teamANameSnapshot: true, teamBNameSnapshot: true } } } } } });
    for (const b of hot) if (b.balls >= 10 && b.runs / b.balls > 3.5) flags.push({ severity: 'HIGH', kind: 'IMPLAUSIBLE_STRIKE_RATE', message: `${b.runs} off ${b.balls} balls in ${b.innings.match.teamANameSnapshot} vs ${b.innings.match.teamBNameSnapshot}`, link: `/match/live/${b.innings.match.publicSlug}` });
    // 2. players in >3 matches on one day
    const squads = await this.prisma.matchSquad.findMany({ where: { isPlayingXI: true, match: { status: { in: ['COMPLETED', 'LIVE'] } } }, select: { playerId: true, displayName: true, match: { select: { scheduledAt: true } } } });
    const perDay = new Map<string, { n: number; name: string }>();
    for (const s of squads) {
      const k = `${s.playerId}:${s.match.scheduledAt.toISOString().slice(0, 10)}`;
      const cur = perDay.get(k) ?? { n: 0, name: s.displayName };
      cur.n++;
      perDay.set(k, cur);
    }
    for (const [k, v] of perDay) if (v.n > 3) flags.push({ severity: 'MEDIUM', kind: 'TOO_MANY_MATCHES_IN_A_DAY', message: `${v.name} played ${v.n} matches on ${k.split(':')[1]}` });
    // 3. matches scored implausibly fast (many deliveries entered within 2 minutes)
    const quick = await this.prisma.ballEvent.groupBy({ by: ['matchId'], where: { type: 'DELIVERY' }, _count: true, _min: { createdAt: true }, _max: { createdAt: true } });
    const quickIds = quick.filter((q) => q._count >= 60 && q._max.createdAt!.getTime() - q._min.createdAt!.getTime() < 120_000).map((q) => q.matchId);
    const quickMatches = await this.prisma.match.findMany({ where: { id: { in: quickIds }, isDemo: false }, select: { publicSlug: true, teamANameSnapshot: true, teamBNameSnapshot: true } });
    for (const m of quickMatches) flags.push({ severity: 'MEDIUM', kind: 'BULK_ENTERED_SCORE', message: `${m.teamANameSnapshot} vs ${m.teamBNameSnapshot}: 60+ balls entered within 2 minutes`, link: `/match/live/${m.publicSlug}` });
    // 4. possible duplicate player profiles in an institution
    const affs = await this.prisma.playerAffiliation.findMany({ where: { isCurrent: true }, select: { institutionId: true, player: { select: { displayName: true, cricketId: true } }, institution: { select: { name: true } } } });
    const names = new Map<string, string[]>();
    for (const a of affs) {
      const k = `${a.institutionId}:${a.player.displayName.trim().toLowerCase()}`;
      names.set(k, [...(names.get(k) ?? []), `${a.player.cricketId}@${a.institution.name}`]);
    }
    for (const [, ids] of names) if (ids.length > 1) flags.push({ severity: 'LOW', kind: 'POSSIBLE_DUPLICATE_PLAYER', message: `Same name in one institution: ${ids.join(', ')}` });
    // 5. brute-force login attempts
    const failed = await this.prisma.auditLog.groupBy({ by: ['entityId'], where: { action: 'AUTH.LOGIN_FAILED', createdAt: { gte: new Date(Date.now() - 86_400_000) } }, _count: true });
    for (const f of failed) if (f._count >= 5) flags.push({ severity: 'HIGH', kind: 'FAILED_LOGINS', message: `${f._count} failed logins in 24h for account ${f.entityId}` });
    // 6. unverified institutions with finalized matches feeding rankings
    const unv = await this.prisma.institution.findMany({ where: { verificationStatus: { in: ['PENDING', 'REJECTED'] }, matches: { some: { verificationStatus: 'FINALIZED' } } }, select: { name: true, id: true, _count: { select: { matches: true } } } });
    for (const i of unv) flags.push({ severity: 'LOW', kind: 'UNVERIFIED_INSTITUTION_ACTIVITY', message: `${i.name} (not verified) has finalized matches`, link: '/admin/institutions' });
    const order = { HIGH: 0, MEDIUM: 1, LOW: 2 };
    return flags.sort((a, b) => order[a.severity] - order[b.severity]).slice(0, 300);
  }

  @Get('admin/monitoring')
  async monitoring(@CurrentUser() user: AuthUser) {
    this.access.assertSuper(user);
    const t0 = Date.now();
    await this.prisma.$queryRaw`SELECT 1`;
    const dbLatencyMs = Date.now() - t0;
    const mem = process.memoryUsage();
    return {
      uptimeSeconds: Math.round(process.uptime()),
      node: process.version,
      memoryMb: { rss: Math.round(mem.rss / 1e6), heapUsed: Math.round(mem.heapUsed / 1e6) },
      dbLatencyMs,
      sockets: await this.live.stats(),
      jobs: this.jobs.list(),
      liveMatches: await this.prisma.match.findMany({ where: { status: { in: ['LIVE', 'INNINGS_BREAK'] } }, select: { publicSlug: true, teamANameSnapshot: true, teamBNameSnapshot: true, eventVersion: true, updatedAt: true } }),
    };
  }
}
