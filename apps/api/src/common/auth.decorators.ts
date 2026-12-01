import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { RoleName } from '../generated/prisma/enums';

export const IS_PUBLIC = 'isPublic';
/** Route can be called without login. If a valid session exists, req.user is still populated. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export interface AuthRole {
  role: RoleName;
  institutionId: string | null;
  tournamentId: string | null;
}

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  fullName: string;
  emailVerified: boolean;
  playerId: string | null;
  roles: AuthRole[];
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser | undefined => {
  return ctx.switchToHttp().getRequest().user;
});
