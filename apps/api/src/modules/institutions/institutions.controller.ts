import { Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, Public, type AuthUser } from '../../common/auth.decorators';
import { AccessService } from '../../common/access.service';
import { AuditService } from '../../common/audit.service';
import { saveImage, uploadOptions } from '../../common/upload';
import { inviteCode } from '../../common/utils';
import { V } from '../../common/zod.pipe';
import { PrismaService } from '../../prisma/prisma.service';
import { InstitutionsService } from './institutions.service';
import type { Prisma } from '../../generated/prisma/client';

const InstType = z.enum(['UNIVERSITY', 'COLLEGE', 'SCHOOL', 'CLUB', 'COMMUNITY_ORG']);
const Ownership = z.enum(['PUBLIC', 'PRIVATE', 'GOVERNMENT', 'NON_GOVERNMENT']);
const CreateInst = z.object({
  name: z.string().min(3).max(150),
  nameBn: z.string().max(150).optional(),
  shortName: z.string().max(20).optional(),
  type: InstType,
  ownership: Ownership.optional(),
  districtId: z.string().optional(),
  website: z.string().url().max(200).optional().or(z.literal('').transform(() => undefined)),
  description: z.string().max(1000).optional(),
});
const UpdateInst = CreateInst.partial();
const NamedUnit = z.object({ name: z.string().min(2).max(120), nameBn: z.string().max(120).optional(), shortName: z.string().max(20).optional() });
const HostelUnit = NamedUnit.extend({ isHall: z.boolean().optional() });
const Aff = z.object({ studentId: z.string().max(40).optional(), departmentId: z.string().optional(), hostelId: z.string().optional(), batch: z.string().max(20).optional() });
const JoinCode = Aff.extend({ inviteCode: z.string().min(4).max(20) });
const JoinReq = z.object({ studentId: z.string().max(40).optional(), message: z.string().max(300).optional() });
const Grant = z.object({ userId: z.string(), role: z.enum(['INSTITUTION_ADMIN', 'TOURNAMENT_ORGANIZER', 'MATCH_SCORER', 'COMMENTATOR', 'TEAM_CAPTAIN']) });
const Verify = z.object({ documentUrl: z.string().max(500).optional(), notes: z.string().max(1000).optional() });

@ApiTags('institutions')
@Controller()
export class InstitutionsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly svc: InstitutionsService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  @Public()
  @Get('districts')
  districts() {
    return this.prisma.district.findMany({ orderBy: [{ division: 'asc' }, { name: 'asc' }] });
  }

  @Public()
  @Get('institutions')
  async list(
    @CurrentUser() user: AuthUser | undefined,
    @Query('q') q?: string,
    @Query('type') type?: string,
    @Query('division') division?: string,
    @Query('districtId') districtId?: string,
    @Query('status') status?: string,
  ) {
    const where: Prisma.InstitutionWhereInput = {};
    if (q) where.OR = [{ name: { contains: q, mode: 'insensitive' } }, { shortName: { contains: q, mode: 'insensitive' } }, { nameBn: { contains: q } }];
    if (type) where.type = type as never;
    if (districtId) where.districtId = districtId;
    if (division) where.district = { division: division as never };
    if (this.access.isSuper(user) && status) where.verificationStatus = status as never;
    else if (!this.access.isSuper(user)) where.verificationStatus = { not: 'SUSPENDED' };
    const rows = await this.prisma.institution.findMany({
      where,
      orderBy: [{ verificationStatus: 'asc' }, { name: 'asc' }],
      include: { district: true, _count: { select: { teams: true, matches: true, affiliations: { where: { isCurrent: true } } } } },
      take: 200,
    });
    return rows.map(({ inviteCode: _ic, ...r }) => ({ ...r, playerCount: r._count.affiliations }));
  }

  @Public()
  @Get('institutions/:idOrSlug')
  async get(@CurrentUser() user: AuthUser | undefined, @Param('idOrSlug') idOrSlug: string) {
    const inst = await this.svc.findOrThrow(idOrSlug);
    const isAdmin = this.access.isInstitutionAdmin(user, inst.id);
    if (inst.verificationStatus === 'SUSPENDED' && !isAdmin) throw new NotFoundException('Institution not found');
    const [departments, hostels, district, counts, isMember] = await Promise.all([
      this.prisma.department.findMany({ where: { institutionId: inst.id }, orderBy: { name: 'asc' } }),
      this.prisma.hostel.findMany({ where: { institutionId: inst.id }, orderBy: { name: 'asc' } }),
      inst.districtId ? this.prisma.district.findUnique({ where: { id: inst.districtId } }) : null,
      this.prisma.institution.findUnique({ where: { id: inst.id }, select: { _count: { select: { teams: true, matches: true, affiliations: { where: { isCurrent: true } } } } } }),
      this.access.isInstitutionMember(user, inst.id),
    ]);
    const { inviteCode: code, ...pub } = inst;
    return {
      ...pub,
      district,
      departments,
      hostels,
      playerCount: counts?._count.affiliations ?? 0,
      teamCount: counts?._count.teams ?? 0,
      matchCount: counts?._count.matches ?? 0,
      viewer: { isAdmin, isMember },
      inviteCode: isAdmin ? code : undefined,
    };
  }

  @Post('institutions')
  create(@CurrentUser() user: AuthUser, @Body(V(CreateInst)) dto: z.infer<typeof CreateInst>) {
    return this.svc.create(user, dto as never);
  }

  @Patch('institutions/:id')
  async update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(UpdateInst)) dto: z.infer<typeof UpdateInst>) {
    this.access.assertInstitutionAdmin(user, id);
    const before = await this.prisma.institution.findUnique({ where: { id } });
    const after = await this.prisma.institution.update({ where: { id }, data: dto });
    await this.audit.log({ actorId: user.id, action: 'INSTITUTION.UPDATED', entityType: 'Institution', entityId: id, before, after });
    return after;
  }

  @Post('institutions/:id/logo')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  async logo(@CurrentUser() user: AuthUser, @Param('id') id: string, @UploadedFile() file: Express.Multer.File) {
    this.access.assertInstitutionAdmin(user, id);
    const logoUrl = saveImage(file, 'logos');
    await this.prisma.institution.update({ where: { id }, data: { logoUrl } });
    return { logoUrl };
  }

  @Post('institutions/:id/invite-code/regenerate')
  async regen(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    this.access.assertInstitutionAdmin(user, id);
    const r = await this.prisma.institution.update({ where: { id }, data: { inviteCode: inviteCode() } });
    await this.audit.log({ actorId: user.id, action: 'INSTITUTION.INVITE_REGENERATED', entityType: 'Institution', entityId: id });
    return { inviteCode: r.inviteCode };
  }

  // ---- departments & hostels
  @Post('institutions/:id/departments')
  async addDept(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(NamedUnit)) dto: z.infer<typeof NamedUnit>) {
    this.access.assertInstitutionAdmin(user, id);
    return this.prisma.department.create({ data: { ...dto, institutionId: id } });
  }

  @Patch('departments/:id')
  async updDept(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(NamedUnit.partial())) dto: Partial<z.infer<typeof NamedUnit>>) {
    const d = await this.prisma.department.findUniqueOrThrow({ where: { id } });
    this.access.assertInstitutionAdmin(user, d.institutionId);
    return this.prisma.department.update({ where: { id }, data: dto });
  }

  @Delete('departments/:id')
  async delDept(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const d = await this.prisma.department.findUniqueOrThrow({ where: { id }, include: { _count: { select: { affiliations: true, teams: true } } } });
    this.access.assertInstitutionAdmin(user, d.institutionId);
    if (d._count.affiliations || d._count.teams) throw new NotFoundException('Department is in use by players or teams and cannot be deleted');
    await this.prisma.department.delete({ where: { id } });
    return { ok: true };
  }

  @Post('institutions/:id/hostels')
  async addHostel(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(HostelUnit)) dto: z.infer<typeof HostelUnit>) {
    this.access.assertInstitutionAdmin(user, id);
    const { shortName: _s, ...data } = dto;
    return this.prisma.hostel.create({ data: { ...data, institutionId: id } });
  }

  @Patch('hostels/:id')
  async updHostel(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(HostelUnit.partial())) dto: Partial<z.infer<typeof HostelUnit>>) {
    const h = await this.prisma.hostel.findUniqueOrThrow({ where: { id } });
    this.access.assertInstitutionAdmin(user, h.institutionId);
    const { shortName: _s, ...data } = dto;
    return this.prisma.hostel.update({ where: { id }, data });
  }

  @Delete('hostels/:id')
  async delHostel(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const h = await this.prisma.hostel.findUniqueOrThrow({ where: { id }, include: { _count: { select: { affiliations: true, teams: true } } } });
    this.access.assertInstitutionAdmin(user, h.institutionId);
    if (h._count.affiliations || h._count.teams) throw new NotFoundException('Hall is in use by players or teams and cannot be deleted');
    await this.prisma.hostel.delete({ where: { id } });
    return { ok: true };
  }

  // ---- joining
  @Post('institutions/join')
  join(@CurrentUser() user: AuthUser, @Body(V(JoinCode)) dto: z.infer<typeof JoinCode>) {
    const { inviteCode: code, ...opts } = dto;
    return this.svc.joinWithCode(user.id, code, opts);
  }

  @Post('institutions/:id/join-requests')
  requestJoin(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(JoinReq)) dto: z.infer<typeof JoinReq>) {
    return this.svc.requestJoin(user.id, id, dto);
  }

  @Get('institutions/:id/join-requests')
  async requests(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('status') status = 'PENDING') {
    this.access.assertInstitutionAdmin(user, id);
    return this.prisma.institutionJoinRequest.findMany({
      where: { institutionId: id, status: status as never },
      include: { user: { select: { id: true, username: true, fullName: true, email: true, player: { select: { cricketId: true, photoUrl: true } } } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Post('join-requests/:id/approve')
  approve(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(Aff)) dto: z.infer<typeof Aff>) {
    return this.svc.reviewJoin(user, id, true, dto);
  }

  @Post('join-requests/:id/reject')
  reject(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.svc.reviewJoin(user, id, false);
  }

  // ---- members & roles
  @Public()
  @Get('institutions/:id/members')
  async members(@CurrentUser() user: AuthUser | undefined, @Param('id') id: string, @Query('q') q?: string) {
    const isAdmin = this.access.isInstitutionAdmin(user, id);
    const isMember = isAdmin || (await this.access.isInstitutionMember(user, id));
    const rows = await this.prisma.playerAffiliation.findMany({
      where: { institutionId: id, isCurrent: true, ...(q ? { player: { displayName: { contains: q, mode: 'insensitive' } } } : {}), ...(isMember ? {} : { player: { isPublic: true } }) },
      include: { player: { include: { user: { select: { id: true, username: true } } } }, department: true, hostel: true },
      orderBy: { player: { displayName: 'asc' } },
      take: 500,
    });
    return rows.map((a) => ({
      playerId: a.player.id,
      cricketId: a.player.cricketId,
      displayName: a.player.displayName,
      photoUrl: a.player.photoUrl,
      playingRole: a.player.playingRole,
      isGuest: a.player.isGuest,
      userId: isMember ? a.player.user?.id : undefined,
      username: isMember ? a.player.user?.username : undefined,
      department: a.player.showDepartment || isMember ? a.department?.name : undefined,
      hostel: a.player.showHostel || isMember ? a.hostel?.name : undefined,
      batch: a.player.showBatch || isMember ? a.batch : undefined,
      studentId: isAdmin ? a.studentId : undefined,
      verified: a.verified,
    }));
  }

  @Get('institutions/:id/roles')
  async roles(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    this.access.assertInstitutionAdmin(user, id);
    return this.prisma.userRole.findMany({ where: { institutionId: id }, include: { user: { select: { id: true, username: true, fullName: true } } }, orderBy: { role: 'asc' } });
  }

  @Post('institutions/:id/roles')
  grant(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(Grant)) dto: z.infer<typeof Grant>) {
    return this.svc.grantRole(user, id, dto.userId, dto.role);
  }

  @Delete('institutions/:id/roles/:roleId')
  revoke(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('roleId') roleId: string) {
    return this.svc.revokeRole(user, id, roleId);
  }

  @Post('institutions/:id/verification')
  async submitVerification(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(Verify)) dto: z.infer<typeof Verify>) {
    this.access.assertInstitutionAdmin(user, id);
    return this.prisma.institutionVerification.create({ data: { institutionId: id, submittedById: user.id, ...dto } });
  }
}
