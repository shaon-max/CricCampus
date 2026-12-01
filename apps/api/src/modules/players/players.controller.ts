import { Body, Controller, ForbiddenException, Get, Header, Param, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import { CurrentUser, Public, type AuthUser } from '../../common/auth.decorators';
import { AccessService } from '../../common/access.service';
import { V } from '../../common/zod.pipe';
import { config } from '../../config';
import { PrismaService } from '../../prisma/prisma.service';
import { battingStyle, bowlingStyle, playingRole } from '../auth/auth.dto';
import { InstitutionsService } from '../institutions/institutions.service';
import { StatsService } from '../stats/stats.service';
import { PlayersService } from './players.service';
import type { Prisma } from '../../generated/prisma/client';

const UpdatePlayer = z.object({
  displayName: z.string().min(2).max(100).optional(),
  playingRole: playingRole.nullable().optional(),
  battingStyle: battingStyle.nullable().optional(),
  bowlingStyle: bowlingStyle.nullable().optional(),
  bio: z.string().max(500).nullable().optional(),
  isPublic: z.boolean().optional(),
  showInstitution: z.boolean().optional(),
  showDepartment: z.boolean().optional(),
  showHostel: z.boolean().optional(),
  showBatch: z.boolean().optional(),
});
const Affil = z.object({ departmentId: z.string().nullable().optional(), hostelId: z.string().nullable().optional(), batch: z.string().max(20).nullable().optional(), studentId: z.string().max(40).nullable().optional() });
const Guest = z.object({ displayName: z.string().min(2).max(100), institutionId: z.string(), playingRole: playingRole.optional(), battingStyle: battingStyle.optional(), bowlingStyle: bowlingStyle.optional(), departmentId: z.string().optional(), hostelId: z.string().optional() });
const Claim = z.object({ method: z.enum(['STUDENT_ID', 'INSTITUTION_ADMIN', 'CAPTAIN_ATTEST']), evidence: z.string().max(500).optional() });

@ApiTags('players')
@Controller()
export class PlayersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly players: PlayersService,
    private readonly stats: StatsService,
    private readonly access: AccessService,
    private readonly inst: InstitutionsService,
  ) {}

  @Public()
  @Get('players')
  async search(@Query('q') q?: string, @Query('institutionId') institutionId?: string, @Query('role') role?: string, @Query('take') take = '30') {
    const where: Prisma.PlayerWhereInput = { isPublic: true };
    if (q) where.OR = [{ displayName: { contains: q, mode: 'insensitive' } }, { cricketId: { contains: q.toUpperCase() } }];
    if (institutionId) where.affiliations = { some: { institutionId, isCurrent: true } };
    if (role) where.playingRole = role as never;
    const rows = await this.prisma.player.findMany({
      where,
      take: Math.min(Number(take) || 30, 100),
      orderBy: { displayName: 'asc' },
      include: { affiliations: { where: { isCurrent: true }, include: { institution: { select: { name: true, slug: true, shortName: true } } } }, ratings: { where: { category: 'OVERALL' } } },
    });
    return rows.map((p) => ({
      id: p.id,
      cricketId: p.cricketId,
      displayName: p.displayName,
      photoUrl: p.photoUrl,
      playingRole: p.playingRole,
      isGuest: p.isGuest,
      institution: p.showInstitution ? p.affiliations[0]?.institution ?? null : null,
      overallRating: p.ratings[0] ? Number(p.ratings[0].rating) : null,
    }));
  }

  @Public()
  @Get('players/:cricketId')
  async profile(@CurrentUser() user: AuthUser | undefined, @Param('cricketId') cricketId: string) {
    const p = await this.players.byCricketId(cricketId);
    const isOwner = !!user && p.userId === user.id;
    const aff = await this.prisma.playerAffiliation.findFirst({ where: { playerId: p.id, isCurrent: true }, include: { institution: true, department: true, hostel: true } });
    const isAdmin = !!aff && this.access.isInstitutionAdmin(user, aff.institutionId);
    const full = p.isPublic || isOwner || isAdmin;
    const base = {
      id: p.id,
      cricketId: p.cricketId,
      displayName: p.displayName,
      photoUrl: p.photoUrl,
      isVerified: p.isVerified,
      isGuest: p.isGuest,
      isPublic: p.isPublic,
      isDemo: p.isDemo,
      viewer: { isOwner, isAdmin },
    };
    if (!full) return { ...base, private: true };
    const showAll = isOwner || isAdmin;
    return {
      ...base,
      playingRole: p.playingRole,
      battingStyle: p.battingStyle,
      bowlingStyle: p.bowlingStyle,
      bio: p.bio,
      memberSince: p.createdAt,
      institution: aff && (p.showInstitution || showAll) ? { id: aff.institution.id, name: aff.institution.name, slug: aff.institution.slug, logoUrl: aff.institution.logoUrl, verified: aff.institution.verificationStatus === 'VERIFIED' } : null,
      department: aff && (p.showDepartment || showAll) ? aff.department?.name ?? null : null,
      hostel: aff && (p.showHostel || showAll) ? aff.hostel?.name ?? null : null,
      batch: aff && (p.showBatch || showAll) ? aff.batch : null,
      ...(await this.stats.profileSummary(p.id)),
    };
  }

  @Patch('players/me')
  async updateMe(@CurrentUser() user: AuthUser, @Body(V(UpdatePlayer)) dto: z.infer<typeof UpdatePlayer>) {
    if (!user.playerId) throw new ForbiddenException('No player profile');
    // Cricket ID is never editable here — permanent identity.
    return this.prisma.player.update({ where: { id: user.playerId }, data: dto });
  }

  @Patch('players/me/affiliation')
  async affiliation(@CurrentUser() user: AuthUser, @Body(V(Affil)) dto: z.infer<typeof Affil>) {
    if (!user.playerId) throw new ForbiddenException('No player profile');
    const cur = await this.prisma.playerAffiliation.findFirst({ where: { playerId: user.playerId, isCurrent: true } });
    if (!cur) throw new ForbiddenException('Join an institution first');
    return this.prisma.$transaction((tx) =>
      this.inst.setAffiliation(tx, user.playerId!, cur.institutionId, { departmentId: dto.departmentId ?? undefined, hostelId: dto.hostelId ?? undefined, batch: dto.batch ?? undefined, studentId: dto.studentId ?? undefined }, cur.verified),
    );
  }

  @Post('players/me/leave-institution')
  async leave(@CurrentUser() user: AuthUser) {
    if (!user.playerId) throw new ForbiddenException();
    await this.prisma.playerAffiliation.updateMany({ where: { playerId: user.playerId, isCurrent: true }, data: { isCurrent: false, endedAt: new Date() } });
    return { ok: true };
  }

  @Get('players/me/qr')
  async myQr(@CurrentUser() user: AuthUser) {
    if (!user.playerId) throw new ForbiddenException();
    const qr = await this.players.activeQr(user.playerId);
    return { token: qr.token, verifyUrl: `${config.webUrl}/verify/${qr.token}` };
  }

  @Post('players/me/qr/regenerate')
  async regenQr(@CurrentUser() user: AuthUser) {
    if (!user.playerId) throw new ForbiddenException();
    const qr = await this.players.regenerateQr(user.playerId);
    return { token: qr.token, verifyUrl: `${config.webUrl}/verify/${qr.token}` };
  }

  /** Public QR image for a player's card (encodes the verification URL). */
  @Public()
  @Get('players/:cricketId/qr.svg')
  @Header('Content-Type', 'image/svg+xml')
  @Header('Cache-Control', 'public, max-age=300')
  async qrSvg(@Param('cricketId') cricketId: string) {
    const p = await this.players.byCricketId(cricketId);
    const qr = await this.players.activeQr(p.id);
    return QRCode.toString(`${config.webUrl}/verify/${qr.token}`, { type: 'svg', margin: 1, width: 240, color: { dark: '#0b1530', light: '#ffffff' } });
  }

  @Public()
  @Get('verify/:token')
  verify(@Param('token') token: string) {
    return this.players.verifyToken(token);
  }

  @Post('players/guest')
  guest(@CurrentUser() user: AuthUser, @Body(V(Guest)) dto: z.infer<typeof Guest>) {
    return this.players.createGuest(user, dto);
  }

  @Post('players/:cricketId/claim')
  claim(@CurrentUser() user: AuthUser, @Param('cricketId') cricketId: string, @Body(V(Claim)) dto: z.infer<typeof Claim>) {
    return this.players.claim(user, cricketId, dto);
  }

  @Get('institutions/:id/claims')
  async claims(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    this.access.assertInstitutionAdmin(user, id);
    const rows = await this.prisma.playerVerification.findMany({
      where: { status: 'PENDING', player: { affiliations: { some: { institutionId: id, isCurrent: true } } } },
      include: { player: true },
      orderBy: { createdAt: 'desc' },
    });
    const users = await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.claimantUserId!).filter(Boolean) } }, select: { id: true, username: true, fullName: true, email: true } });
    return rows.map((r) => ({ ...r, claimant: users.find((u) => u.id === r.claimantUserId) }));
  }

  @Post('claims/:id/approve')
  approve(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.players.reviewClaim(user, id, true);
  }

  @Post('claims/:id/reject')
  reject(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.players.reviewClaim(user, id, false);
  }

  /** Recent matches of a player (public). */
  @Public()
  @Get('players/:cricketId/matches')
  async matches(@Param('cricketId') cricketId: string) {
    const p = await this.players.byCricketId(cricketId);
    if (!p.isPublic) return [];
    return this.stats.matchLog(p.id, 50);
  }

  @Get('qr')
  @Public()
  async anyQr(@Query('url') url: string, @Res() res: Response) {
    // Only for our own site URLs (match/tournament share QR codes)
    if (!url || !url.startsWith(config.webUrl)) throw new ForbiddenException('QR codes can only point to CricCampus pages');
    res.type('image/svg+xml').set('Cache-Control', 'public, max-age=3600');
    res.send(await QRCode.toString(url, { type: 'svg', margin: 1, width: 240, color: { dark: '#0b1530', light: '#ffffff' } }));
  }
}
