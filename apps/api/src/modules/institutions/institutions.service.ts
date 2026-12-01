import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService, NotificationService } from '../../common/audit.service';
import { inviteCode, slugify, shortId } from '../../common/utils';
import type { AuthUser } from '../../common/auth.decorators';
import { AccessService } from '../../common/access.service';
import type { RoleName } from '../../generated/prisma/enums';

export interface AffiliationOpts { studentId?: string | null; departmentId?: string | null; hostelId?: string | null; batch?: string | null }

@Injectable()
export class InstitutionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly access: AccessService,
  ) {}

  async uniqueSlug(name: string) {
    const base = slugify(name);
    let slug = base;
    while (await this.prisma.institution.findUnique({ where: { slug } })) slug = `${base}-${shortId(4)}`;
    return slug;
  }

  async findOrThrow(idOrSlug: string) {
    const inst = await this.prisma.institution.findFirst({ where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }] } });
    if (!inst) throw new NotFoundException('Institution not found');
    return inst;
  }

  /** Validates department/hostel belong to the institution, ends previous affiliation, creates new one. */
  async setAffiliation(tx: Tx, playerId: string, institutionId: string, opts: AffiliationOpts, verified: boolean) {
    if (opts.departmentId) {
      const d = await tx.department.findUnique({ where: { id: opts.departmentId } });
      if (!d || d.institutionId !== institutionId) throw new BadRequestException('Department does not belong to this institution');
    }
    if (opts.hostelId) {
      const h = await tx.hostel.findUnique({ where: { id: opts.hostelId } });
      if (!h || h.institutionId !== institutionId) throw new BadRequestException('Hall/hostel does not belong to this institution');
    }
    if (opts.studentId) {
      const dup = await tx.playerAffiliation.findFirst({ where: { institutionId, studentId: opts.studentId, NOT: { playerId } } });
      if (dup) throw new ConflictException('This student ID is already linked to another player profile. If it is yours, file an identity claim.');
    }
    const existing = await tx.playerAffiliation.findFirst({ where: { playerId, institutionId, isCurrent: true } });
    if (existing) {
      return tx.playerAffiliation.update({
        where: { id: existing.id },
        data: { departmentId: opts.departmentId ?? existing.departmentId, hostelId: opts.hostelId ?? existing.hostelId, batch: opts.batch ?? existing.batch, studentId: opts.studentId ?? existing.studentId, verified: verified || existing.verified },
      });
    }
    await tx.playerAffiliation.updateMany({ where: { playerId, isCurrent: true }, data: { isCurrent: false, endedAt: new Date() } });
    // Old history row for the same institution+studentId would clash on the unique key; clear its studentId.
    if (opts.studentId) await tx.playerAffiliation.updateMany({ where: { playerId, institutionId, studentId: opts.studentId }, data: { studentId: null } });
    return tx.playerAffiliation.create({
      data: { playerId, institutionId, departmentId: opts.departmentId ?? null, hostelId: opts.hostelId ?? null, batch: opts.batch ?? null, studentId: opts.studentId ?? null, verified },
    });
  }

  async playerIdOf(userId: string) {
    const p = await this.prisma.player.findUnique({ where: { userId } });
    if (!p) throw new BadRequestException('Your account has no player profile');
    return p.id;
  }

  async joinWithCode(userId: string, code: string, opts: AffiliationOpts) {
    const inst = await this.prisma.institution.findUnique({ where: { inviteCode: code.trim().toUpperCase() } });
    if (!inst) throw new BadRequestException('Invalid invitation code');
    if (inst.verificationStatus === 'SUSPENDED') throw new ForbiddenException('This institution is suspended');
    const playerId = await this.playerIdOf(userId);
    await this.prisma.$transaction(async (tx) => {
      await this.setAffiliation(tx, playerId, inst.id, opts, true);
      await tx.institutionJoinRequest.updateMany({ where: { userId, institutionId: inst.id, status: 'PENDING' }, data: { status: 'APPROVED', reviewedAt: new Date() } });
    });
    await this.audit.log({ actorId: userId, action: 'INSTITUTION.JOINED_WITH_CODE', entityType: 'Institution', entityId: inst.id });
    return { institutionId: inst.id, slug: inst.slug, name: inst.name };
  }

  async requestJoin(userId: string, institutionId: string, opts: { studentId?: string; message?: string }) {
    const inst = await this.findOrThrow(institutionId);
    if (inst.verificationStatus === 'SUSPENDED') throw new ForbiddenException('This institution is suspended');
    const playerId = await this.playerIdOf(userId);
    const member = await this.prisma.playerAffiliation.findFirst({ where: { playerId, institutionId: inst.id, isCurrent: true } });
    if (member) throw new ConflictException('You are already a member of this institution');
    const pending = await this.prisma.institutionJoinRequest.findFirst({ where: { userId, institutionId: inst.id, status: 'PENDING' } });
    if (pending) return pending;
    const req = await this.prisma.institutionJoinRequest.create({ data: { userId, institutionId: inst.id, studentId: opts.studentId, message: opts.message } });
    const admins = await this.prisma.userRole.findMany({ where: { institutionId: inst.id, role: 'INSTITUTION_ADMIN' } });
    await this.notify.notify(admins.map((a) => a.userId), { type: 'JOIN_REQUEST', title: 'New join request', body: `A player requested to join ${inst.name}`, link: `/manage/institutions/${inst.id}?tab=requests` });
    return req;
  }

  async reviewJoin(user: AuthUser, requestId: string, approve: boolean, opts: AffiliationOpts = {}) {
    const req = await this.prisma.institutionJoinRequest.findUnique({ where: { id: requestId }, include: { institution: true } });
    if (!req) throw new NotFoundException();
    this.access.assertInstitutionAdmin(user, req.institutionId);
    if (req.status !== 'PENDING') throw new BadRequestException('Request already reviewed');
    await this.prisma.$transaction(async (tx) => {
      await tx.institutionJoinRequest.update({ where: { id: req.id }, data: { status: approve ? 'APPROVED' : 'REJECTED', reviewedById: user.id, reviewedAt: new Date() } });
      if (approve) {
        const player = await tx.player.findUnique({ where: { userId: req.userId } });
        if (player) await this.setAffiliation(tx, player.id, req.institutionId, { ...opts, studentId: opts.studentId ?? req.studentId }, true);
      }
    });
    await this.audit.log({ actorId: user.id, action: approve ? 'INSTITUTION.JOIN_APPROVED' : 'INSTITUTION.JOIN_REJECTED', entityType: 'InstitutionJoinRequest', entityId: req.id });
    await this.notify.notify([req.userId], {
      type: 'JOIN_DECISION',
      title: approve ? 'Join request approved' : 'Join request declined',
      body: `${req.institution.name} ${approve ? 'approved' : 'declined'} your request.`,
      link: `/institutions/${req.institution.slug}`,
    });
    return { ok: true };
  }

  async create(user: AuthUser, dto: { name: string; nameBn?: string; shortName?: string; type: never; ownership?: never; districtId?: string; website?: string; description?: string }) {
    const dupe = await this.prisma.institution.findFirst({ where: { name: { equals: dto.name.trim(), mode: 'insensitive' } } });
    if (dupe) throw new ConflictException('An institution with this name already exists. Ask its admin for an invitation code.');
    const inst = await this.prisma.$transaction(async (tx) => {
      const created = await tx.institution.create({
        data: { ...dto, name: dto.name.trim(), slug: await this.uniqueSlug(dto.shortName || dto.name), inviteCode: inviteCode(), verificationStatus: 'PENDING' },
      });
      await tx.userRole.create({ data: { userId: user.id, role: 'INSTITUTION_ADMIN', institutionId: created.id } });
      if (user.playerId) await this.setAffiliation(tx, user.playerId, created.id, {}, true);
      return created;
    });
    await this.audit.log({ actorId: user.id, action: 'INSTITUTION.CREATED', entityType: 'Institution', entityId: inst.id, after: inst });
    const supers = await this.prisma.userRole.findMany({ where: { role: 'SUPER_ADMIN' } });
    await this.notify.notify(supers.map((s) => s.userId), { type: 'INSTITUTION_PENDING', title: 'Institution awaiting verification', body: inst.name, link: '/admin/institutions' });
    return inst;
  }

  async grantRole(user: AuthUser, institutionId: string, targetUserId: string, role: RoleName) {
    this.access.assertInstitutionAdmin(user, institutionId);
    const allowed: RoleName[] = ['INSTITUTION_ADMIN', 'TOURNAMENT_ORGANIZER', 'MATCH_SCORER', 'COMMENTATOR', 'TEAM_CAPTAIN'];
    if (!allowed.includes(role)) throw new BadRequestException('Role cannot be granted at institution level');
    const target = await this.prisma.user.findUnique({ where: { id: targetUserId } });
    if (!target) throw new NotFoundException('User not found');
    const existing = await this.prisma.userRole.findFirst({ where: { userId: targetUserId, role, institutionId, tournamentId: null } });
    if (existing) return existing;
    const r = await this.prisma.userRole.create({ data: { userId: targetUserId, role, institutionId, grantedById: user.id } });
    await this.audit.log({ actorId: user.id, action: 'ROLE.GRANTED', entityType: 'UserRole', entityId: r.id, after: r });
    await this.notify.notify([targetUserId], { type: 'ROLE', title: 'New role', body: `You are now ${role.replace(/_/g, ' ').toLowerCase()}`, link: '/dashboard' });
    return r;
  }

  async revokeRole(user: AuthUser, institutionId: string, roleId: string) {
    this.access.assertInstitutionAdmin(user, institutionId);
    const r = await this.prisma.userRole.findUnique({ where: { id: roleId } });
    if (!r || r.institutionId !== institutionId) throw new NotFoundException();
    if (r.role === 'INSTITUTION_ADMIN') {
      const admins = await this.prisma.userRole.count({ where: { institutionId, role: 'INSTITUTION_ADMIN' } });
      if (admins <= 1) throw new BadRequestException('An institution must keep at least one admin');
    }
    await this.prisma.userRole.delete({ where: { id: roleId } });
    await this.audit.log({ actorId: user.id, action: 'ROLE.REVOKED', entityType: 'UserRole', entityId: roleId, before: r });
    return { ok: true };
  }
}
