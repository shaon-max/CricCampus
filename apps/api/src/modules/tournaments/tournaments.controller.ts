import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, Public, type AuthUser } from '../../common/auth.decorators';
import { AccessService } from '../../common/access.service';
import { AuditService } from '../../common/audit.service';
import { saveImage, uploadOptions } from '../../common/upload';
import { V } from '../../common/zod.pipe';
import { PrismaService } from '../../prisma/prisma.service';
import { LeaderboardService } from '../rankings/leaderboard.service';
import { TournamentsService } from './tournaments.service';
import type { Prisma } from '../../generated/prisma/client';

const Category = z.enum(['HALL_FEST', 'INTER_HALL', 'INTER_DEPARTMENT', 'INTER_COLLEGE', 'INTER_UNIVERSITY', 'INTER_SCHOOL', 'DISTRICT', 'DIVISIONAL', 'NATIONAL_CHAMPIONSHIP', 'FRIENDLY_LEAGUE']);
const Format = z.enum(['KNOCKOUT', 'ROUND_ROBIN', 'GROUP_STAGE', 'GROUP_STAGE_KNOCKOUT', 'LEAGUE', 'CUSTOM']);
const Level = z.enum(['INSTITUTION', 'DISTRICT', 'DIVISION', 'NATIONAL']);
const Division = z.enum(['BARISHAL', 'CHATTOGRAM', 'DHAKA', 'KHULNA', 'MYMENSINGH', 'RAJSHAHI', 'RANGPUR', 'SYLHET']);
const MatchRules = z.object({
  oversPerInnings: z.number().int().min(1).max(50),
  ballsPerOver: z.number().int().min(4).max(8).optional(),
  playersPerSide: z.number().int().min(2).max(15).optional(),
  wideRuns: z.number().int().min(0).max(5).optional(),
  noBallRuns: z.number().int().min(0).max(5).optional(),
  freeHitOnNoBall: z.boolean().optional(),
  maxOversPerBowler: z.number().int().min(1).max(50).nullable().optional(),
});
const Points = z.object({ win: z.number().int().min(0).max(10), tie: z.number().int().min(0).max(10), noResult: z.number().int().min(0).max(10), loss: z.number().int().min(-5).max(10) });
const CreateT = z.object({
  name: z.string().min(3).max(120),
  category: Category,
  format: Format,
  level: Level.default('INSTITUTION'),
  hostInstitutionId: z.string().optional(),
  districtId: z.string().optional(),
  division: Division.optional(),
  seasonId: z.string().optional(),
  venue: z.string().max(150).optional(),
  startsOn: z.coerce.date(),
  endsOn: z.coerce.date().optional(),
  registrationDeadline: z.coerce.date().optional(),
  maxTeams: z.number().int().min(2).max(256).optional(),
  squadMin: z.number().int().min(2).max(30).default(11),
  squadMax: z.number().int().min(2).max(30).default(15),
  matchRules: MatchRules,
  pointsRules: Points.default({ win: 2, tie: 1, noResult: 1, loss: 0 }),
  rulesText: z.string().max(5000).optional(),
});
const UpdateT = CreateT.partial().omit({ level: true, hostInstitutionId: true });
const Register = z.object({ teamId: z.string(), playerIds: z.array(z.string()).min(2).max(30) });
const Gen = z.object({ groupCount: z.number().int().min(1).max(16).optional(), advancePerGroup: z.number().int().min(1).max(8).optional(), doubleRound: z.boolean().optional(), startDate: z.coerce.date().optional(), matchesPerDay: z.number().int().min(1).max(6).optional(), venue: z.string().max(150).optional(), seedTeamIds: z.array(z.string()).optional() });
const FixtureUpd = z.object({ scheduledAt: z.coerce.date().optional(), venue: z.string().max(150).optional() });
const Official = z.object({ userId: z.string(), role: z.enum(['TOURNAMENT_ORGANIZER', 'MATCH_SCORER', 'COMMENTATOR']) });
const Award = z.object({ type: z.enum(['FAIR_PLAY', 'BEST_TEAM', 'PLAYER_OF_THE_TOURNAMENT', 'BEST_BATTER', 'BEST_BOWLER', 'BEST_ALL_ROUNDER', 'BEST_FIELDER', 'EMERGING_PLAYER']), playerId: z.string().optional(), teamId: z.string().optional(), note: z.string().max(300).optional() });

@ApiTags('tournaments')
@Controller()
export class TournamentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly svc: TournamentsService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly lb: LeaderboardService,
  ) {}

  @Public()
  @Get('tournaments')
  async list(@CurrentUser() user: AuthUser | undefined, @Query() q: Record<string, string>) {
    const where: Prisma.TournamentWhereInput = {};
    if (q.category) where.category = q.category as never;
    if (q.level) where.level = q.level as never;
    if (q.division) where.division = q.division as never;
    if (q.institutionId) where.hostInstitutionId = q.institutionId;
    if (q.q) where.name = { contains: q.q, mode: 'insensitive' };
    if (q.mine === '1' && user) where.OR = [{ organizerId: user.id }, { roles: { some: { userId: user.id } } }];
    else where.status = q.status ? (q.status as never) : { in: ['REGISTRATION_OPEN', 'REGISTRATION_CLOSED', 'ONGOING', 'COMPLETED'] };
    return this.prisma.tournament.findMany({
      where,
      orderBy: [{ startsOn: 'desc' }],
      take: 100,
      include: { hostInstitution: { select: { name: true, slug: true } }, district: true, season: true, _count: { select: { teams: true, matches: true } } },
    });
  }

  @Public()
  @Get('tournaments/:id')
  async get(@CurrentUser() user: AuthUser | undefined, @Param('id') id: string) {
    const t = await this.svc.find(id);
    const canManage = await this.access.canManageTournament(user, t.id);
    const canApprove = !!user && this.svc.canApprove(user, t);
    if (['DRAFT', 'PENDING_APPROVAL'].includes(t.status) && !canManage && !canApprove) throw new NotFoundException('Tournament not found');
    const [host, district, season, teams, registrations, stages, points, awards, qualifications, organizer] = await Promise.all([
      t.hostInstitutionId ? this.prisma.institution.findUnique({ where: { id: t.hostInstitutionId }, select: { id: true, name: true, slug: true, logoUrl: true } }) : null,
      t.districtId ? this.prisma.district.findUnique({ where: { id: t.districtId } }) : null,
      t.seasonId ? this.prisma.tournamentSeason.findUnique({ where: { id: t.seasonId } }) : null,
      this.prisma.tournamentTeam.findMany({ where: { tournamentId: t.id }, include: { team: { include: { institution: { select: { name: true, slug: true } } } } }, orderBy: { seed: 'asc' } }),
      this.prisma.tournamentRegistration.findMany({
        where: { tournamentId: t.id, ...(canManage ? {} : { status: 'APPROVED' }) },
        include: { team: { select: { id: true, name: true, logoUrl: true, institution: { select: { name: true } } } }, squad: { include: { player: { select: { id: true, cricketId: true, displayName: true } } } } },
        orderBy: { createdAt: 'asc' },
      }),
      this.svc.fixtures(t.id),
      this.prisma.pointsTableEntry.findMany({ where: { tournamentId: t.id }, orderBy: [{ groupId: 'asc' }, { position: 'asc' }] }),
      this.prisma.tournamentAward.findMany({ where: { tournamentId: t.id, matchId: null }, include: { player: { select: { cricketId: true, displayName: true, photoUrl: true } } } }),
      this.prisma.tournamentQualification.findMany({ where: { OR: [{ tournamentId: t.id }, { toTournamentId: t.id }] } }),
      this.prisma.user.findUnique({ where: { id: t.organizerId }, select: { id: true, username: true, fullName: true } }),
    ]);
    const teamNames = new Map(teams.map((x) => [x.teamId, x.team.name]));
    return {
      ...t,
      host, district, season, organizer,
      teams,
      registrations,
      stages,
      standings: points.map((p) => ({ ...p, nrr: Number(p.nrr), teamName: teamNames.get(p.teamId) ?? '' })),
      awards: awards.map((a) => ({ ...a, teamName: a.teamId ? teamNames.get(a.teamId) ?? null : null })),
      qualifications,
      champion: t.championTeamId ? { id: t.championTeamId, name: teamNames.get(t.championTeamId) } : null,
      runnerUp: t.runnerUpTeamId ? { id: t.runnerUpTeamId, name: teamNames.get(t.runnerUpTeamId) } : null,
      viewer: { canManage, canApprove },
    };
  }

  @Public()
  @Get('tournaments/:id/leaderboard')
  async leaderboard(@Param('id') id: string, @Query('metric') metric = 'runs') {
    const t = await this.svc.find(id);
    return this.lb.players({ metric, tournamentId: t.id, limit: 25, minMatches: 1 });
  }

  @Post('tournaments')
  create(@CurrentUser() user: AuthUser, @Body(V(CreateT)) dto: z.infer<typeof CreateT>) {
    if (dto.squadMin > dto.squadMax) throw new BadRequestException('squadMin cannot exceed squadMax');
    if (dto.matchRules.playersPerSide && dto.squadMin < dto.matchRules.playersPerSide) dto.squadMin = dto.matchRules.playersPerSide;
    return this.svc.create(user, dto as never);
  }

  @Patch('tournaments/:id')
  async update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(UpdateT)) dto: z.infer<typeof UpdateT>) {
    const t = await this.svc.find(id);
    await this.access.assertCanManageTournament(user, t.id);
    if (['ONGOING', 'COMPLETED', 'CANCELLED'].includes(t.status) && (dto.matchRules || dto.format || dto.pointsRules)) throw new BadRequestException('Format and rules are locked once the tournament starts');
    return this.prisma.tournament.update({ where: { id: t.id }, data: dto as never });
  }

  @Post('tournaments/:id/logo')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  async logo(@CurrentUser() user: AuthUser, @Param('id') id: string, @UploadedFile() file: Express.Multer.File) {
    await this.access.assertCanManageTournament(user, id);
    const logoUrl = saveImage(file, 'logos');
    await this.prisma.tournament.update({ where: { id }, data: { logoUrl } });
    return { logoUrl };
  }

  @Post('tournaments/:id/submit')
  submit(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.svc.submit(user, id);
  }

  @Post('tournaments/:id/approve')
  approve(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.svc.review(user, id, true);
  }

  @Post('tournaments/:id/reject')
  reject(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: { reason?: string }) {
    return this.svc.review(user, id, false, body?.reason?.slice(0, 500));
  }

  @Post('tournaments/:id/cancel')
  async cancel(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const t = await this.svc.find(id);
    await this.access.assertCanManageTournament(user, t.id);
    if (t.status === 'COMPLETED') throw new BadRequestException('Completed tournaments cannot be cancelled');
    await this.prisma.match.updateMany({ where: { tournamentId: t.id, status: 'UPCOMING' }, data: { status: 'CANCELLED' } });
    await this.audit.log({ actorId: user.id, action: 'TOURNAMENT.CANCELLED', entityType: 'Tournament', entityId: t.id });
    return this.prisma.tournament.update({ where: { id: t.id }, data: { status: 'CANCELLED' } });
  }

  @Post('tournaments/:id/close-registration')
  async close(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const t = await this.svc.find(id);
    await this.access.assertCanManageTournament(user, t.id);
    if (t.status !== 'REGISTRATION_OPEN') throw new BadRequestException('Registration is not open');
    return this.prisma.tournament.update({ where: { id: t.id }, data: { status: 'REGISTRATION_CLOSED' } });
  }

  @Post('tournaments/:id/reopen-registration')
  async reopenReg(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const t = await this.svc.find(id);
    await this.access.assertCanManageTournament(user, t.id);
    if (t.status !== 'REGISTRATION_CLOSED') throw new BadRequestException('Registration is not closed');
    return this.prisma.tournament.update({ where: { id: t.id }, data: { status: 'REGISTRATION_OPEN' } });
  }

  @Post('tournaments/:id/registrations')
  register(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(Register)) dto: z.infer<typeof Register>) {
    return this.svc.register(user, id, dto);
  }

  @Post('tournament-registrations/:id/approve')
  approveReg(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.svc.reviewRegistration(user, id, true);
  }

  @Post('tournament-registrations/:id/reject')
  rejectReg(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: { notes?: string }) {
    return this.svc.reviewRegistration(user, id, false, body?.notes?.slice(0, 300));
  }

  @Delete('tournament-registrations/:id')
  async withdraw(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const reg = await this.prisma.tournamentRegistration.findUnique({ where: { id } });
    if (!reg) throw new NotFoundException();
    await this.access.assertCanManageTeam(user, reg.teamId);
    if (reg.status !== 'PENDING') throw new BadRequestException('Only pending registrations can be withdrawn');
    await this.prisma.tournamentRegistration.delete({ where: { id } });
    return { ok: true };
  }

  @Post('tournaments/:id/generate-fixtures')
  generate(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(Gen)) dto: z.infer<typeof Gen>) {
    return this.svc.generateFixtures(user, id, dto);
  }

  @Patch('fixtures/:id')
  async updFixture(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(FixtureUpd)) dto: z.infer<typeof FixtureUpd>) {
    const f = await this.prisma.fixture.findUnique({ where: { id }, include: { stage: true, match: true } });
    if (!f) throw new NotFoundException();
    await this.access.assertCanManageTournament(user, f.stage.tournamentId);
    if (f.match && f.match.status !== 'UPCOMING') throw new BadRequestException('Match already started');
    await this.prisma.fixture.update({ where: { id }, data: dto });
    if (f.matchId) await this.prisma.match.update({ where: { id: f.matchId }, data: dto });
    return { ok: true };
  }

  @Post('fixtures/:id/winner')
  winner(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(z.object({ teamId: z.string(), reason: z.string().min(3).max(200) }))) dto: { teamId: string; reason: string }) {
    return this.svc.setFixtureWinner(user, id, dto.teamId, dto.reason);
  }

  @Post('tournaments/:id/officials')
  async official(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(Official)) dto: z.infer<typeof Official>) {
    const t = await this.svc.find(id);
    await this.access.assertCanManageTournament(user, t.id);
    const exists = await this.prisma.userRole.findFirst({ where: { userId: dto.userId, role: dto.role, tournamentId: t.id } });
    if (exists) return exists;
    const r = await this.prisma.userRole.create({ data: { userId: dto.userId, role: dto.role, tournamentId: t.id, grantedById: user.id } });
    await this.audit.log({ actorId: user.id, action: 'TOURNAMENT.OFFICIAL_ASSIGNED', entityType: 'Tournament', entityId: t.id, after: dto });
    return r;
  }

  @Get('tournaments/:id/officials')
  async officials(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const t = await this.svc.find(id);
    await this.access.assertCanManageTournament(user, t.id);
    return this.prisma.userRole.findMany({ where: { tournamentId: t.id }, include: { user: { select: { id: true, username: true, fullName: true } } } });
  }

  @Delete('tournaments/:id/officials/:roleId')
  async removeOfficial(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('roleId') roleId: string) {
    const t = await this.svc.find(id);
    await this.access.assertCanManageTournament(user, t.id);
    await this.prisma.userRole.deleteMany({ where: { id: roleId, tournamentId: t.id } });
    return { ok: true };
  }

  @Post('tournaments/:id/awards/generate')
  async genAwards(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const t = await this.svc.find(id);
    await this.access.assertCanManageTournament(user, t.id);
    return this.svc.generateAwards(t.id);
  }

  @Post('tournaments/:id/awards')
  async manualAward(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(Award)) dto: z.infer<typeof Award>) {
    const t = await this.svc.find(id);
    await this.access.assertCanManageTournament(user, t.id);
    if (!dto.playerId && !dto.teamId) throw new BadRequestException('Choose a player or team');
    await this.prisma.tournamentAward.deleteMany({ where: { tournamentId: t.id, type: dto.type, matchId: null } });
    const a = await this.prisma.tournamentAward.create({ data: { tournamentId: t.id, type: dto.type, playerId: dto.playerId, teamId: dto.teamId, isAutomatic: false, basis: { note: dto.note ?? 'Awarded by organizer', awardedBy: user.username } as never } });
    await this.audit.log({ actorId: user.id, action: 'TOURNAMENT.AWARD_SET', entityType: 'Tournament', entityId: t.id, after: dto });
    return a;
  }

  @Post('tournaments/:id/qualify')
  qualify(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(z.object({ teamId: z.string(), toTournamentId: z.string() }))) dto: { teamId: string; toTournamentId: string }) {
    return this.svc.qualify(user, id, dto.teamId, dto.toTournamentId);
  }

  @Post('tournaments/:id/recompute')
  async recompute(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const t = await this.svc.find(id);
    await this.access.assertCanManageTournament(user, t.id);
    await this.svc.recomputeStandings(t.id);
    await this.svc.advance(t.id);
    return { ok: true };
  }

  // ------------------------------------------------------------ national championship & seasons

  @Public()
  @Get('championship')
  async championship(@Query('seasonId') seasonId?: string) {
    const season = seasonId ? await this.prisma.tournamentSeason.findUnique({ where: { id: seasonId } }) : await this.prisma.tournamentSeason.findFirst({ orderBy: { startsOn: 'desc' } });
    const where: Prisma.TournamentWhereInput = { level: { in: ['DISTRICT', 'DIVISION', 'NATIONAL'] }, status: { notIn: ['DRAFT', 'PENDING_APPROVAL'] }, ...(season ? { seasonId: season.id } : {}) };
    const tournaments = await this.prisma.tournament.findMany({ where, include: { district: true, _count: { select: { teams: true, matches: true } } }, orderBy: [{ level: 'desc' }, { startsOn: 'asc' }] });
    const quals = await this.prisma.tournamentQualification.findMany({ where: { tournamentId: { in: tournaments.map((t) => t.id) }, toTournamentId: { not: null } } });
    const teams = await this.prisma.team.findMany({ where: { id: { in: [...quals.map((q) => q.teamId), ...tournaments.map((t) => t.championTeamId!).filter(Boolean)] } }, select: { id: true, name: true, institution: { select: { name: true } } } });
    return {
      season,
      seasons: await this.prisma.tournamentSeason.findMany({ orderBy: { startsOn: 'desc' } }),
      national: tournaments.filter((t) => t.level === 'NATIONAL'),
      divisional: tournaments.filter((t) => t.level === 'DIVISION'),
      district: tournaments.filter((t) => t.level === 'DISTRICT'),
      qualifications: quals.map((q) => ({ ...q, team: teams.find((t) => t.id === q.teamId) })),
      champions: tournaments.filter((t) => t.championTeamId).map((t) => ({ tournament: { name: t.name, slug: t.slug, level: t.level }, team: teams.find((x) => x.id === t.championTeamId) })),
    };
  }

  @Public()
  @Get('seasons')
  seasons() {
    return this.prisma.tournamentSeason.findMany({ orderBy: { startsOn: 'desc' } });
  }

  @Post('admin/seasons')
  async createSeason(@CurrentUser() user: AuthUser, @Body(V(z.object({ name: z.string().min(2).max(30), startsOn: z.coerce.date(), endsOn: z.coerce.date() }))) dto: { name: string; startsOn: Date; endsOn: Date }) {
    this.access.assertSuper(user);
    if (dto.endsOn <= dto.startsOn) throw new BadRequestException('Season must end after it starts');
    return this.prisma.tournamentSeason.create({ data: dto });
  }

  @Get('me/tournaments')
  async mine(@CurrentUser() user: AuthUser) {
    if (!user.playerId) return [];
    const squads = await this.prisma.tournamentSquadPlayer.findMany({
      where: { playerId: user.playerId },
      include: { tournament: { select: { id: true, name: true, slug: true, status: true, startsOn: true, category: true, championTeamId: true } }, registration: { select: { status: true, team: { select: { id: true, name: true } } } } },
    });
    const awards = await this.prisma.tournamentAward.findMany({ where: { playerId: user.playerId, tournamentId: { not: null }, matchId: null } });
    return squads.map((s) => ({ ...s.tournament, team: s.registration.team, registrationStatus: s.registration.status, won: s.tournament.championTeamId === s.registration.team.id, awards: awards.filter((a) => a.tournamentId === s.tournament.id).map((a) => a.type) }));
  }

  @Get('tournaments/:id/can-register')
  async canRegister(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const t = await this.svc.find(id);
    const teams = await this.prisma.team.findMany({ where: { isActive: true, OR: [{ createdById: user.id }, { members: { some: { leftAt: null, role: { in: ['CAPTAIN', 'VICE_CAPTAIN'] }, player: { userId: user.id } } } }] }, include: { members: { where: { leftAt: null }, include: { player: { select: { id: true, displayName: true, cricketId: true } } } } } });
    const out = [];
    for (const team of teams) {
      let eligible = true;
      let reason: string | null = null;
      try {
        await this.svc.checkEligibility(t, team.id);
      } catch (e) {
        eligible = false;
        reason = (e as Error).message;
      }
      out.push({ id: team.id, name: team.name, eligible, reason, members: team.members.map((m) => m.player) });
    }
    if (!out.length) throw new ForbiddenException('You do not captain any team');
    return { tournament: { id: t.id, squadMin: t.squadMin, squadMax: t.squadMax, status: t.status }, teams: out };
  }
}
