import { Body, Controller, Get, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, type AuthUser } from '../../common/auth.decorators';
import { V } from '../../common/zod.pipe';
import { saveImage, uploadOptions } from '../../common/upload';
import { PrismaService } from '../../prisma/prisma.service';
import { UsersService } from './users.service';

const UpdateMe = z.object({ fullName: z.string().min(2).max(100).optional(), phone: z.string().max(20).nullable().optional(), locale: z.enum(['en', 'bn']).optional() });

@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService, private readonly prisma: PrismaService) {}

  @Get('me')
  me(@CurrentUser() u: AuthUser) {
    return this.users.me(u.id);
  }

  @Patch('me')
  update(@CurrentUser() u: AuthUser, @Body(V(UpdateMe)) dto: z.infer<typeof UpdateMe>) {
    return this.users.updateMe(u.id, dto);
  }

  @Post('me/avatar')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  async avatar(@CurrentUser() u: AuthUser, @UploadedFile() file: Express.Multer.File) {
    const url = saveImage(file, 'avatars');
    if (u.playerId) await this.prisma.player.update({ where: { id: u.playerId }, data: { photoUrl: url } });
    return { photoUrl: url };
  }

  /** Lookup users by username/email (for granting roles or assigning scorers). */
  @Get('search')
  async search(@Query('q') q = '') {
    if (q.trim().length < 2) return [];
    return this.prisma.user.findMany({
      where: { OR: [{ username: { contains: q.trim().toLowerCase() } }, { email: { contains: q.trim().toLowerCase() } }, { fullName: { contains: q.trim(), mode: 'insensitive' } }] },
      select: { id: true, username: true, fullName: true, player: { select: { cricketId: true, photoUrl: true } } },
      take: 10,
    });
  }

  @Get('me/notifications')
  notifications(@CurrentUser() u: AuthUser) {
    return this.prisma.notification.findMany({ where: { userId: u.id }, orderBy: { createdAt: 'desc' }, take: 100 });
  }

  @Post('me/notifications/read')
  async readAll(@CurrentUser() u: AuthUser, @Body() body: { ids?: string[] }) {
    await this.prisma.notification.updateMany({ where: { userId: u.id, readAt: null, ...(body?.ids?.length ? { id: { in: body.ids } } : {}) }, data: { readAt: new Date() } });
    return { ok: true };
  }
}
