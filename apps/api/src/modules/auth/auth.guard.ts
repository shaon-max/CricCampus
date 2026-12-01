import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import jwt from 'jsonwebtoken';
import type { Request } from 'express';
import { IS_PUBLIC, type AuthUser } from '../../common/auth.decorators';
import { config } from '../../config';
import { PrismaService } from '../../prisma/prisma.service';

export const ACCESS_COOKIE = 'cc_at';
export const REFRESH_COOKIE = 'cc_rt';
export const CSRF_HEADER = 'x-cc-csrf';

export function readAccessToken(req: { headers: Record<string, unknown>; cookies?: Record<string, string> }): string | null {
  const h = req.headers['authorization'];
  if (typeof h === 'string' && h.startsWith('Bearer ')) return h.slice(7);
  return req.cookies?.[ACCESS_COOKIE] ?? null;
}

export async function resolveUser(prisma: PrismaService, token: string | null): Promise<AuthUser | null> {
  if (!token) return null;
  let sub: string;
  try {
    const payload = jwt.verify(token, config.jwtAccessSecret) as { sub: string; typ: string };
    if (payload.typ !== 'access') return null;
    sub = payload.sub;
  } catch {
    return null;
  }
  const u = await prisma.user.findUnique({ where: { id: sub }, include: { roles: true, player: { select: { id: true } } } });
  if (!u || !u.isActive) return null;
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    fullName: u.fullName,
    emailVerified: !!u.emailVerifiedAt,
    playerId: u.player?.id ?? null,
    roles: u.roles.map((r) => ({ role: r.role, institutionId: r.institutionId, tournamentId: r.tournamentId })),
  };
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true;
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    const fromCookie = !req.headers.authorization && !!req.cookies?.[ACCESS_COOKIE];
    const user = await resolveUser(this.prisma, readAccessToken(req as never));
    if (user) req.user = user;
    // CSRF: cookie-authenticated state-changing requests must carry the custom header
    // (cannot be sent cross-site without a CORS preflight, which we restrict).
    if (fromCookie && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers[CSRF_HEADER] !== '1') {
      if (!isPublic || user) throw new ForbiddenException('Missing CSRF header');
    }
    if (isPublic) return true;
    if (!user) throw new UnauthorizedException('Login required');
    return true;
  }
}
