import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, Public, type AuthUser } from '../../common/auth.decorators';
import { AccessService } from '../../common/access.service';
import { AuditService, NotificationService } from '../../common/audit.service';
import { saveImage, uploadOptions } from '../../common/upload';
import { V } from '../../common/zod.pipe';
import { PrismaService } from '../../prisma/prisma.service';
import type { Prisma } from '../../generated/prisma/client';

const CreateTeam = z.object({
  institutionId: z.string(),
  name: z.string().min(2).max(80),
  shortName: z.string().max(6).optional(),
  scope: z.enum(['INSTITUTION', 'DEPARTMENT', 'HOSTEL', 'MIXED']).default('INSTITUTION'),
  departmentId: z.string().optional(),
  hostelId: z.string().optional(),
});
const UpdateTeam = z.object({ name: z.string().min(2).max(80).optional(), shortName: z.string().max(6).optional(), isActive: z.boolean().optional() });
const AddMember = z.object({ playerId: z.string().optional(), cricketId: z.string().optional(), role: z.enum(['CAPTAIN', 'VICE_CAPTAIN', 'PLAYER']).default('PLAYER'), isSubstitute: z.boolean().default(false) });
const UpdMember = z.object({ role: z.enum(['CAPTAIN', 'VICE_CAPTAIN', 'PLAYER']).optional(), isSubstitute: z.boolean().optional() });
const Invite = z.object({ cricketId: z.string() });

@ApiTags('teams')
@Controller()
export class TeamsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
  ) {}

  @Public()
  @Get('teams')
  async list(@CurrentUser() user: AuthUser | undefined, @Query('institutionId') institutionId?: string, @Query('q') q?: string, @Query('mine') mine?: string) {
    const where: Prisma.TeamWhereInput = { isActive: true };
    if (institutionId) where.institutionId = institutionId;
    if (q) where.name = { contains: q, mode: 'insensitive' };
    if (mine === '1') {
      if (!user) return [];
      where.OR = [{ createdById: user.id }, { members: { some: { leftAt: null, player: { userId: user.id } } } }];
    }
    const teams = await this.prisma.team.findMany({
      where,
      include: { institution: { select: { name: true, slug: true, shortName: true } }, department: true, hostel: true, _count: { select: { members: { where: { leftAt: null } } } } },
      orderBy: { name: 'asc' },
      take: 200,
    });
    return teams;
  }

  @Public()
  @Get('teams/:id')
  async get(@CurrentUser() user: AuthUser | undefined, @Param('id') id: string) {
    const team = await this.prisma.team.findUnique({
      where: { id },
      include: {
        institution: { select: { id: true, name: true, slug: true, logoUrl: true } },
        department: true,
        hostel: true,
        members: { where: { leftAt: null }, include: { player: { select: { id: true, cricketId: true, displayName: true, photoUrl: true, playingRole: true, isGuest: true, userId: true } } }, orderBy: [{ role: 'asc' }] },
      },
    });
    if (!team) throw new NotFoundException('Team not found');
    const matches = await this.prisma.match.findMany({
      where: { OR: [{ teamAId: id }, { teamBId: id }], status: { in: ['COMPLETED', 'LIVE', 'INNINGS_BREAK', 'UPCOMING'] }, visibility: 'PUBLIC' },
      orderBy: { scheduledAt: 'desc' },
      take: 30,
      select: { id: true, publicSlug: true, teamAId: true, teamBId: true, teamANameSnapshot: true, teamBNameSnapshot: true, status: true, scheduledAt: true, resultText: true, winnerTeamId: true, resultType: true, verificationStatus: true, innings: { select: { number: true, runs: true, wickets: true, legalBalls: true, battingTeamId: true } } },
    });
    const done = matches.filter((m) => m.status === 'COMPLETED');
    const won = done.filter((m) => m.winnerTeamId === id).length;
    const tied = done.filter((m) => m.resultType === 'TIE').length;
    const nr = done.filter((m) => m.resultType === 'NO_RESULT').length;
    const lost = done.length - won - tied - nr;
    const canManage = await this.access.canManageTeam(user, id);
    return {
      ...team,
      members: team.members.map((m) => ({ ...m, player: { ...m.player, userId: undefined, hasAccount: !!m.player.userId } })),
      record: { played: done.length, won, lost, tied, noResult: nr, winPct: done.length ? Math.round((won / (done.length - nr || 1)) * 1000) / 10 : null },
      matches,
      viewer: { canManage },
    };
  }

  @Post('teams')
  async create(@CurrentUser() user: AuthUser, @Body(V(CreateTeam)) dto: z.infer<typeof CreateTeam>) {
    const member = await this.access.isInstitutionMember(user, dto.institutionId);
    if (!member) throw new ForbiddenException('You must be a member of the institution to create its team');
    if (dto.scope === 'DEPARTMENT' && !dto.departmentId) throw new BadRequestException('Select the department');
    if (dto.scope === 'HOSTEL' && !dto.hostelId) throw new BadRequestException('Select the hall/hostel');
    if (dto.departmentId && !(await this.prisma.department.findFirst({ where: { id: dto.departmentId, institutionId: dto.institutionId } }))) throw new BadRequestException('Invalid department');
    if (dto.hostelId && !(await this.prisma.hostel.findFirst({ where: { id: dto.hostelId, institutionId: dto.institutionId } }))) throw new BadRequestException('Invalid hall');
    const dupe = await this.prisma.team.findFirst({ where: { institutionId: dto.institutionId, name: { equals: dto.name, mode: 'insensitive' } } });
    if (dupe) throw new ConflictException('A team with this name already exists in this institution');
    const team = await this.prisma.team.create({ data: { ...dto, createdById: user.id } });
    if (user.playerId) {
      const aff = await this.prisma.playerAffiliation.findFirst({ where: { playerId: user.playerId, institutionId: dto.institutionId, isCurrent: true } });
      if (aff) await this.prisma.teamMember.create({ data: { teamId: team.id, playerId: user.playerId, role: 'CAPTAIN' } });
    }
    await this.audit.log({ actorId: user.id, action: 'TEAM.CREATED', entityType: 'Team', entityId: team.id, after: team });
    return team;
  }

  @Patch('teams/:id')
  async update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(UpdateTeam)) dto: z.infer<typeof UpdateTeam>) {
    await this.access.assertCanManageTeam(user, id);
    return this.prisma.team.update({ where: { id }, data: dto });
  }

  @Post('teams/:id/logo')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  async logo(@CurrentUser() user: AuthUser, @Param('id') id: string, @UploadedFile() file: Express.Multer.File) {
    await this.access.assertCanManageTeam(user, id);
    const logoUrl = saveImage(file, 'logos');
    await this.prisma.team.update({ where: { id }, data: { logoUrl } });
    return { logoUrl };
  }

  private async resolvePlayer(dto: { playerId?: string; cricketId?: string }) {
    const p = await this.prisma.player.findFirst({ where: dto.playerId ? { id: dto.playerId } : { cricketId: (dto.cricketId ?? '').toUpperCase() } });
    if (!p) throw new NotFoundException('Player not found');
    return p;
  }

  private async setRole(teamId: string, playerId: string, role: 'CAPTAIN' | 'VICE_CAPTAIN' | 'PLAYER') {
    if (role !== 'PLAYER') await this.prisma.teamMember.updateMany({ where: { teamId, role, NOT: { playerId } }, data: { role: 'PLAYER' } });
  }

  @Post('teams/:id/members')
  async addMember(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(AddMember)) dto: z.infer<typeof AddMember>) {
    await this.access.assertCanManageTeam(user, id);
    const team = await this.prisma.team.findUniqueOrThrow({ where: { id } });
    const player = await this.resolvePlayer(dto);
    const aff = await this.prisma.playerAffiliation.findFirst({ where: { playerId: player.id, institutionId: team.institutionId, isCurrent: true } });
    if (!aff) throw new ForbiddenException('Player is not a current member of this team’s institution. Send an invitation after they join the institution.');
    const existing = await this.prisma.teamMember.findUnique({ where: { teamId_playerId: { teamId: id, playerId: player.id } } });
    if (existing && !existing.leftAt) throw new ConflictException('Player is already in the squad');
    await this.setRole(id, player.id, dto.role);
    const m = existing
      ? await this.prisma.teamMember.update({ where: { id: existing.id }, data: { leftAt: null, role: dto.role, isSubstitute: dto.isSubstitute, joinedAt: new Date() } })
      : await this.prisma.teamMember.create({ data: { teamId: id, playerId: player.id, role: dto.role, isSubstitute: dto.isSubstitute } });
    if (player.userId) await this.notify.notify([player.userId], { type: 'TEAM', title: 'Added to a team', body: `You were added to ${team.name}`, link: `/teams/${team.id}` });
    return m;
  }

  @Patch('teams/:id/members/:playerId')
  async updMember(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('playerId') playerId: string, @Body(V(UpdMember)) dto: z.infer<typeof UpdMember>) {
    await this.access.assertCanManageTeam(user, id);
    if (dto.role) await this.setRole(id, playerId, dto.role);
    return this.prisma.teamMember.update({ where: { teamId_playerId: { teamId: id, playerId } }, data: dto });
  }

  @Delete('teams/:id/members/:playerId')
  async removeMember(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('playerId') playerId: string) {
    const self = user.playerId === playerId;
    if (!self) await this.access.assertCanManageTeam(user, id);
    await this.prisma.teamMember.update({ where: { teamId_playerId: { teamId: id, playerId } }, data: { leftAt: new Date(), role: 'PLAYER' } });
    return { ok: true };
  }

  @Post('teams/:id/invitations')
  async invite(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(Invite)) dto: z.infer<typeof Invite>) {
    await this.access.assertCanManageTeam(user, id);
    const team = await this.prisma.team.findUniqueOrThrow({ where: { id } });
    const player = await this.resolvePlayer({ cricketId: dto.cricketId });
    if (!player.userId) throw new BadRequestException('Guest players have no account — add them directly instead');
    const inSquad = await this.prisma.teamMember.findFirst({ where: { teamId: id, playerId: player.id, leftAt: null } });
    if (inSquad) throw new ConflictException('Player is already in the squad');
    const pending = await this.prisma.teamInvitation.findFirst({ where: { teamId: id, playerId: player.id, status: 'PENDING' } });
    if (pending) return pending;
    const inv = await this.prisma.teamInvitation.create({ data: { teamId: id, playerId: player.id, invitedById: user.id, expiresAt: new Date(Date.now() + 14 * 86_400_000) } });
    await this.notify.notify([player.userId], { type: 'TEAM_INVITE', title: 'Team invitation', body: `${team.name} invited you to join their squad`, link: '/teams?tab=invitations' });
    return inv;
  }

  @Get('teams/:id/invitations')
  async invitations(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.access.assertCanManageTeam(user, id);
    const rows = await this.prisma.teamInvitation.findMany({ where: { teamId: id }, orderBy: { createdAt: 'desc' } });
    const players = await this.prisma.player.findMany({ where: { id: { in: rows.map((r) => r.playerId!).filter(Boolean) } }, select: { id: true, cricketId: true, displayName: true } });
    return rows.map((r) => ({ ...r, player: players.find((p) => p.id === r.playerId) }));
  }

  @Get('me/team-invitations')
  async myInvitations(@CurrentUser() user: AuthUser) {
    if (!user.playerId) return [];
    return this.prisma.teamInvitation.findMany({ where: { playerId: user.playerId, status: 'PENDING', expiresAt: { gt: new Date() } }, include: { team: { include: { institution: { select: { name: true } } } } } });
  }

  @Post('team-invitations/:id/:action')
  async respond(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('action') action: string) {
    const inv = await this.prisma.teamInvitation.findUnique({ where: { id }, include: { team: true } });
    if (!inv || inv.playerId !== user.playerId || inv.status !== 'PENDING') throw new NotFoundException('Invitation not found');
    if (inv.expiresAt < new Date()) throw new BadRequestException('Invitation expired');
    if (action !== 'accept' && action !== 'decline') throw new BadRequestException('Unknown action');
    if (action === 'accept') {
      const aff = await this.prisma.playerAffiliation.findFirst({ where: { playerId: user.playerId!, institutionId: inv.team.institutionId, isCurrent: true } });
      if (!aff) throw new ForbiddenException('Join the team’s institution first');
      const existing = await this.prisma.teamMember.findUnique({ where: { teamId_playerId: { teamId: inv.teamId, playerId: user.playerId! } } });
      if (existing) await this.prisma.teamMember.update({ where: { id: existing.id }, data: { leftAt: null, joinedAt: new Date() } });
      else await this.prisma.teamMember.create({ data: { teamId: inv.teamId, playerId: user.playerId! } });
    }
    await this.prisma.teamInvitation.update({ where: { id }, data: { status: action === 'accept' ? 'APPROVED' : 'REJECTED' } });
    await this.notify.notify([inv.invitedById], { type: 'TEAM_INVITE', title: `Invitation ${action}ed`, body: `${user.fullName} ${action}ed the invitation to ${inv.team.name}`, link: `/teams/${inv.teamId}` });
    return { ok: true };
  }
}
