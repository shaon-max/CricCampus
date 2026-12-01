import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../../config';
import { PrismaService } from '../../prisma/prisma.service';
import { MailerService } from '../../common/mailer.service';
import { AuditService } from '../../common/audit.service';
import { randomToken, sha256 } from '../../common/utils';
import { PlayersService } from '../players/players.service';
import { InstitutionsService } from '../institutions/institutions.service';
import type { RegisterDto } from './auth.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: MailerService,
    private readonly audit: AuditService,
    private readonly players: PlayersService,
    private readonly institutions: InstitutionsService,
  ) {}

  signAccess(userId: string) {
    return jwt.sign({ sub: userId, typ: 'access' }, config.jwtAccessSecret, { expiresIn: config.accessTtlSeconds });
  }

  async createSession(userId: string, meta: { ua?: string; ip?: string }) {
    const refresh = randomToken(48);
    await this.prisma.session.create({
      data: { userId, refreshHash: sha256(refresh), userAgent: meta.ua?.slice(0, 250), ip: meta.ip, expiresAt: new Date(Date.now() + config.refreshTtlDays * 86_400_000) },
    });
    return { access: this.signAccess(userId), refresh };
  }

  async register(dto: RegisterDto, meta: { ua?: string; ip?: string }) {
    const email = dto.email.toLowerCase().trim();
    const username = dto.username.toLowerCase().trim();
    const exists = await this.prisma.user.findFirst({ where: { OR: [{ email }, { username }] } });
    if (exists) throw new ConflictException(exists.email === email ? 'Email already registered' : 'Username already taken');

    let inviteInstitutionId: string | null = null;
    if (dto.inviteCode) {
      const inst = await this.prisma.institution.findUnique({ where: { inviteCode: dto.inviteCode.trim().toUpperCase() } });
      if (!inst) throw new BadRequestException('Invalid invitation code');
      if (inst.verificationStatus === 'SUSPENDED') throw new BadRequestException('This institution is suspended');
      inviteInstitutionId = inst.id;
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const user = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.create({ data: { email, username, passwordHash, fullName: dto.fullName.trim(), phone: dto.phone, locale: dto.locale ?? 'en' } });
      await tx.userRole.create({ data: { userId: u.id, role: 'PLAYER' } });
      await this.players.createIdentity(tx, {
        userId: u.id,
        displayName: dto.fullName.trim(),
        playingRole: dto.playingRole,
        battingStyle: dto.battingStyle,
        bowlingStyle: dto.bowlingStyle,
      });
      return u;
    });

    if (inviteInstitutionId) {
      await this.institutions.joinWithCode(user.id, dto.inviteCode!, { studentId: dto.studentId, departmentId: dto.departmentId, hostelId: dto.hostelId, batch: dto.batch });
    } else if (dto.institutionId) {
      await this.institutions.requestJoin(user.id, dto.institutionId, { studentId: dto.studentId, message: 'Requested during registration' });
    }

    const verifyUrl = await this.sendVerification(user.id, email);
    await this.audit.log({ actorId: user.id, action: 'AUTH.REGISTER', entityType: 'User', entityId: user.id, ip: meta.ip });
    const tokens = await this.createSession(user.id, meta);
    return { userId: user.id, tokens, devVerificationUrl: config.isProd ? undefined : verifyUrl };
  }

  async sendVerification(userId: string, email: string) {
    const token = randomToken(32);
    await this.prisma.emailVerificationToken.create({ data: { userId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 48 * 3600_000) } });
    const url = `${config.webUrl}/verify-email?token=${token}`;
    await this.mailer.send(email, 'Verify your CricCampus email', `Welcome to CricCampus!\n\nVerify your email: ${url}\n\nThis link expires in 48 hours.`);
    return url;
  }

  async verifyEmail(token: string) {
    const rec = await this.prisma.emailVerificationToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!rec || rec.usedAt || rec.expiresAt < new Date()) throw new BadRequestException('Invalid or expired verification link');
    await this.prisma.$transaction([
      this.prisma.emailVerificationToken.update({ where: { id: rec.id }, data: { usedAt: new Date() } }),
      this.prisma.user.update({ where: { id: rec.userId }, data: { emailVerifiedAt: new Date() } }),
    ]);
    return { ok: true };
  }

  async login(identifier: string, password: string, meta: { ua?: string; ip?: string }) {
    const id = identifier.toLowerCase().trim();
    const user = await this.prisma.user.findFirst({ where: { OR: [{ email: id }, { username: id }] } });
    // constant-ish time: always run bcrypt
    const ok = await bcrypt.compare(password, user?.passwordHash ?? '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinva');
    if (!user || !ok) {
      await this.audit.log({ actorId: user?.id, action: 'AUTH.LOGIN_FAILED', entityType: 'User', entityId: user?.id ?? id, ip: meta.ip });
      throw new UnauthorizedException('Invalid email/username or password');
    }
    if (!user.isActive) throw new UnauthorizedException('Account disabled');
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    return this.createSession(user.id, meta);
  }

  async refresh(refreshToken: string | undefined, meta: { ua?: string; ip?: string }) {
    if (!refreshToken) throw new UnauthorizedException('No session');
    const s = await this.prisma.session.findUnique({ where: { refreshHash: sha256(refreshToken) } });
    if (!s || s.revokedAt || s.expiresAt < new Date()) throw new UnauthorizedException('Session expired');
    // rotation: revoke old, issue new
    await this.prisma.session.update({ where: { id: s.id }, data: { revokedAt: new Date() } });
    return this.createSession(s.userId, meta);
  }

  async logout(refreshToken: string | undefined) {
    if (refreshToken) await this.prisma.session.updateMany({ where: { refreshHash: sha256(refreshToken) }, data: { revokedAt: new Date() } });
  }

  async forgotPassword(email: string) {
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
    if (!user) return { ok: true }; // do not reveal whether the email exists
    const token = randomToken(32);
    await this.prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 3600_000) } });
    const url = `${config.webUrl}/reset-password?token=${token}`;
    await this.mailer.send(user.email, 'Reset your CricCampus password', `Reset your password: ${url}\n\nThis link expires in 1 hour. If you did not request it, ignore this email.`);
    return { ok: true, devResetUrl: config.isProd ? undefined : url };
  }

  async resetPassword(token: string, password: string) {
    const rec = await this.prisma.passwordResetToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!rec || rec.usedAt || rec.expiresAt < new Date()) throw new BadRequestException('Invalid or expired reset link');
    const passwordHash = await bcrypt.hash(password, 12);
    await this.prisma.$transaction([
      this.prisma.passwordResetToken.update({ where: { id: rec.id }, data: { usedAt: new Date() } }),
      this.prisma.user.update({ where: { id: rec.userId }, data: { passwordHash } }),
      this.prisma.session.updateMany({ where: { userId: rec.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.log({ actorId: rec.userId, action: 'AUTH.PASSWORD_RESET', entityType: 'User', entityId: rec.userId });
    return { ok: true };
  }

  async changePassword(userId: string, current: string, next: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await bcrypt.compare(current, u.passwordHash))) throw new BadRequestException('Current password is incorrect');
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await bcrypt.hash(next, 12) } });
    return { ok: true };
  }
}
