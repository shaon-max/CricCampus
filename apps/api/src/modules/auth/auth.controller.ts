import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { config } from '../../config';
import { CurrentUser, Public, type AuthUser } from '../../common/auth.decorators';
import { V } from '../../common/zod.pipe';
import { ACCESS_COOKIE, REFRESH_COOKIE } from './auth.guard';
import { AuthService } from './auth.service';
import { ChangePasswordSchema, EmailSchema, LoginSchema, RegisterSchema, ResetSchema, TokenSchema, type RegisterDto } from './auth.dto';
import { UsersService } from '../users/users.service';

function setCookies(res: Response, t: { access: string; refresh: string }) {
  const base = { httpOnly: true, sameSite: 'lax' as const, secure: config.isProd };
  res.cookie(ACCESS_COOKIE, t.access, { ...base, path: '/', maxAge: config.accessTtlSeconds * 1000 });
  res.cookie(REFRESH_COOKIE, t.refresh, { ...base, path: '/api/auth', maxAge: config.refreshTtlDays * 86_400_000 });
}
const meta = (req: Request) => ({ ua: req.headers['user-agent'], ip: req.ip });

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly users: UsersService) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('register')
  async register(@Body(V(RegisterSchema)) dto: RegisterDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const r = await this.auth.register(dto, meta(req));
    setCookies(res, r.tokens);
    return { user: await this.users.me(r.userId), devVerificationUrl: r.devVerificationUrl };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('login')
  async login(@Body(V(LoginSchema)) dto: { identifier: string; password: string }, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const t = await this.auth.login(dto.identifier, dto.password, meta(req));
    setCookies(res, t);
    const userId = (await this.users.idFromIdentifier(dto.identifier))!;
    return { user: await this.users.me(userId), accessToken: t.access };
  }

  @Public()
  @HttpCode(200)
  @Post('refresh')
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const t = await this.auth.refresh(req.cookies?.[REFRESH_COOKIE], meta(req));
    setCookies(res, t);
    return { ok: true };
  }

  @Public()
  @HttpCode(200)
  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(req.cookies?.[REFRESH_COOKIE]);
    res.clearCookie(ACCESS_COOKIE, { path: '/' });
    res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
    return { ok: true };
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.users.me(user.id);
  }

  @Public()
  @HttpCode(200)
  @Post('verify-email')
  verify(@Body(V(TokenSchema)) dto: { token: string }) {
    return this.auth.verifyEmail(dto.token);
  }

  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @HttpCode(200)
  @Post('resend-verification')
  async resend(@CurrentUser() user: AuthUser) {
    const url = await this.auth.sendVerification(user.id, user.email);
    return { ok: true, devVerificationUrl: config.isProd ? undefined : url };
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  @Post('forgot-password')
  forgot(@Body(V(EmailSchema)) dto: { email: string }) {
    return this.auth.forgotPassword(dto.email);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  @Post('reset-password')
  reset(@Body(V(ResetSchema)) dto: { token: string; password: string }) {
    return this.auth.resetPassword(dto.token, dto.password);
  }

  @HttpCode(200)
  @Post('change-password')
  change(@CurrentUser() user: AuthUser, @Body(V(ChangePasswordSchema)) dto: { currentPassword: string; newPassword: string }) {
    return this.auth.changePassword(user.id, dto.currentPassword, dto.newPassword);
  }
}
