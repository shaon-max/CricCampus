import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService, NotificationService } from '../../common/audit.service';
import { AccessService } from '../../common/access.service';
import type { AuthUser } from '../../common/auth.decorators';
import { dhakaYear, formatCricketId, randomToken } from '../../common/utils';
import type { BattingStyle, BowlingStyle, PlayingRole } from '../../generated/prisma/enums';

@Injectable()
export class PlayersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
  ) {}

  /** Creates a player with a permanent, never-reused Cricket ID from a DB sequence. */
  async createIdentity(
    tx: Tx,
    data: { userId?: string; displayName: string; playingRole?: PlayingRole; battingStyle?: BattingStyle; bowlingStyle?: BowlingStyle; isGuest?: boolean; createdById?: string; isDemo?: boolean },
  ) {
    const rows = await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT nextval(pg_get_serial_sequence('"Player"', 'cricketIdNumber')) AS n`);
    const n = Number(rows[0].n);
    const player = await tx.player.create({
      data: {
        cricketIdNumber: n,
        cricketId: formatCricketId(dhakaYear(new Date()), n),
        userId: data.userId,
        displayName: data.displayName,
        playingRole: data.playingRole,
        battingStyle: data.battingStyle,
        bowlingStyle: data.bowlingStyle,
        isGuest: data.isGuest ?? false,
        createdById: data.createdById,
        isDemo: data.isDemo ?? false,
      },
    });
    await tx.playerQRCode.create({ data: { playerId: player.id, token: randomToken(18) } });
    return player;
  }

  async byCricketId(cricketId: string) {
    const p = await this.prisma.player.findFirst({ where: { OR: [{ cricketId: cricketId.toUpperCase() }, { id: cricketId }] } });
    if (!p) throw new NotFoundException('Player not found');
    return p;
  }

  async activeQr(playerId: string) {
    let qr = await this.prisma.playerQRCode.findFirst({ where: { playerId, revokedAt: null }, orderBy: { createdAt: 'desc' } });
    if (!qr) qr = await this.prisma.playerQRCode.create({ data: { playerId, token: randomToken(18) } });
    return qr;
  }

  async regenerateQr(playerId: string) {
    await this.prisma.playerQRCode.updateMany({ where: { playerId, revokedAt: null }, data: { revokedAt: new Date() } });
    return this.prisma.playerQRCode.create({ data: { playerId, token: randomToken(18) } });
  }

  async verifyToken(token: string) {
    const qr = await this.prisma.playerQRCode.findUnique({
      where: { token },
      include: { player: { include: { affiliations: { where: { isCurrent: true }, include: { institution: true } } } } },
    });
    if (!qr) return { valid: false, reason: 'UNKNOWN_CODE' as const };
    if (qr.revokedAt) return { valid: false, reason: 'REVOKED' as const, cricketId: qr.player.cricketId };
    const p = qr.player;
    const aff = p.affiliations[0];
    return {
      valid: true,
      cricketId: p.cricketId,
      displayName: p.displayName,
      photoUrl: p.photoUrl,
      playingRole: p.playingRole,
      isVerified: p.isVerified,
      isGuest: p.isGuest,
      accountLinked: !!p.userId,
      institution: aff && p.showInstitution ? { name: aff.institution.name, slug: aff.institution.slug, verified: aff.institution.verificationStatus === 'VERIFIED', membershipVerified: aff.verified } : null,
      checkedAt: new Date().toISOString(),
    };
  }

  async createGuest(user: AuthUser, dto: { displayName: string; institutionId: string; playingRole?: PlayingRole; battingStyle?: BattingStyle; bowlingStyle?: BowlingStyle; departmentId?: string; hostelId?: string }) {
    const canCreate =
      this.access.isInstitutionAdmin(user, dto.institutionId) ||
      user.roles.some((r) => r.institutionId === dto.institutionId && ['MATCH_SCORER', 'TEAM_CAPTAIN', 'TOURNAMENT_ORGANIZER'].includes(r.role)) ||
      (await this.prisma.teamMember.findFirst({ where: { role: { in: ['CAPTAIN', 'VICE_CAPTAIN'] }, leftAt: null, player: { userId: user.id }, team: { institutionId: dto.institutionId } } })) ||
      (await this.prisma.team.findFirst({ where: { createdById: user.id, institutionId: dto.institutionId } }));
    if (!canCreate) throw new ForbiddenException('Only institution admins, captains or scorers can add guest players');
    const p = await this.prisma.$transaction(async (tx) => {
      const player = await this.createIdentity(tx, { ...dto, isGuest: true, createdById: user.id });
      await tx.playerAffiliation.create({ data: { playerId: player.id, institutionId: dto.institutionId, departmentId: dto.departmentId, hostelId: dto.hostelId, verified: false } });
      return player;
    });
    await this.audit.log({ actorId: user.id, action: 'PLAYER.GUEST_CREATED', entityType: 'Player', entityId: p.id });
    return p;
  }

  async claim(user: AuthUser, cricketId: string, dto: { method: string; evidence?: string }) {
    const target = await this.byCricketId(cricketId);
    if (!target.isGuest || target.userId) throw new BadRequestException('Only unclaimed guest profiles can be claimed');
    if (target.id === user.playerId) throw new BadRequestException('This is already your profile');
    const pending = await this.prisma.playerVerification.findFirst({ where: { playerId: target.id, claimantUserId: user.id, status: 'PENDING' } });
    if (pending) return pending;
    const v = await this.prisma.playerVerification.create({ data: { playerId: target.id, claimantUserId: user.id, method: dto.method, evidence: dto.evidence } });
    const aff = await this.prisma.playerAffiliation.findFirst({ where: { playerId: target.id, isCurrent: true } });
    if (aff) {
      const admins = await this.prisma.userRole.findMany({ where: { institutionId: aff.institutionId, role: 'INSTITUTION_ADMIN' } });
      await this.notify.notify(admins.map((a) => a.userId), { type: 'IDENTITY_CLAIM', title: 'Identity claim', body: `${user.fullName} claims ${target.displayName} (${target.cricketId})`, link: `/manage/institutions/${aff.institutionId}?tab=claims` });
    }
    return v;
  }

  /** Approve: move the user onto the guest profile (keeps its permanent Cricket ID and match history). */
  async reviewClaim(user: AuthUser, verificationId: string, approve: boolean) {
    const v = await this.prisma.playerVerification.findUnique({ where: { id: verificationId }, include: { player: true } });
    if (!v || v.status !== 'PENDING') throw new NotFoundException('Pending claim not found');
    const aff = await this.prisma.playerAffiliation.findFirst({ where: { playerId: v.playerId, isCurrent: true } });
    if (!this.access.isSuper(user) && !(aff && this.access.isInstitutionAdmin(user, aff.institutionId))) throw new ForbiddenException();
    if (!approve) {
      await this.prisma.playerVerification.update({ where: { id: v.id }, data: { status: 'REJECTED', reviewedById: user.id, reviewedAt: new Date() } });
      await this.notify.notify([v.claimantUserId], { type: 'IDENTITY_CLAIM', title: 'Claim declined', body: `Your claim for ${v.player.cricketId} was declined`, link: '/me/identity' });
      return { ok: true };
    }
    const claimant = await this.prisma.player.findUnique({ where: { userId: v.claimantUserId! }, include: { _count: { select: { squads: true } } } });
    if (claimant && claimant._count.squads > 0) {
      throw new BadRequestException('Claimant already has match records on another profile — resolve via a dispute report so an admin can merge manually');
    }
    await this.prisma.$transaction(async (tx) => {
      if (claimant) {
        await tx.player.update({ where: { id: claimant.id }, data: { userId: null } });
        // move non-match data then remove the empty profile (its Cricket ID is retired, never reused)
        await tx.playerAffiliation.deleteMany({ where: { playerId: claimant.id } });
        await tx.teamMember.deleteMany({ where: { playerId: claimant.id } });
        await tx.player.delete({ where: { id: claimant.id } });
      }
      await tx.player.update({ where: { id: v.playerId }, data: { userId: v.claimantUserId, isGuest: false, isVerified: true } });
      await tx.playerVerification.update({ where: { id: v.id }, data: { status: 'APPROVED', reviewedById: user.id, reviewedAt: new Date() } });
    });
    await this.audit.log({ actorId: user.id, action: 'PLAYER.CLAIM_APPROVED', entityType: 'Player', entityId: v.playerId, after: { userId: v.claimantUserId } });
    await this.notify.notify([v.claimantUserId], { type: 'IDENTITY_CLAIM', title: 'Claim approved', body: `You are now linked to ${v.player.cricketId}`, link: '/me/identity' });
    return { ok: true };
  }
}
