import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async idFromIdentifier(identifier: string) {
    const id = identifier.toLowerCase().trim();
    const u = await this.prisma.user.findFirst({ where: { OR: [{ email: id }, { username: id }] }, select: { id: true } });
    return u?.id ?? null;
  }

  /** The signed-in user's own view (includes private fields). */
  async me(userId: string) {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        roles: { include: { institution: { select: { id: true, name: true, slug: true } }, tournament: { select: { id: true, name: true, slug: true } } } },
        player: {
          include: {
            affiliations: {
              where: { isCurrent: true },
              include: { institution: { select: { id: true, name: true, slug: true, type: true } }, department: true, hostel: true },
            },
          },
        },
      },
    });
    if (!u) throw new NotFoundException();
    const unread = await this.prisma.notification.count({ where: { userId, readAt: null } });
    const pendingJoin = await this.prisma.institutionJoinRequest.findMany({ where: { userId, status: 'PENDING' }, include: { institution: { select: { name: true, slug: true } } } });
    return {
      id: u.id,
      email: u.email,
      username: u.username,
      fullName: u.fullName,
      phone: u.phone,
      locale: u.locale,
      emailVerified: !!u.emailVerifiedAt,
      createdAt: u.createdAt,
      roles: u.roles.map((r) => ({ role: r.role, institution: r.institution, tournament: r.tournament })),
      player: u.player
        ? {
            id: u.player.id,
            cricketId: u.player.cricketId,
            displayName: u.player.displayName,
            photoUrl: u.player.photoUrl,
            playingRole: u.player.playingRole,
            battingStyle: u.player.battingStyle,
            bowlingStyle: u.player.bowlingStyle,
            bio: u.player.bio,
            isPublic: u.player.isPublic,
            isVerified: u.player.isVerified,
            privacy: { showInstitution: u.player.showInstitution, showDepartment: u.player.showDepartment, showHostel: u.player.showHostel, showBatch: u.player.showBatch },
            affiliation: u.player.affiliations[0] ?? null,
          }
        : null,
      unreadNotifications: unread,
      pendingJoinRequests: pendingJoin.map((j) => ({ id: j.id, institution: j.institution })),
    };
  }

  async updateMe(userId: string, data: { fullName?: string; phone?: string | null; locale?: 'en' | 'bn' }) {
    await this.prisma.user.update({ where: { id: userId }, data });
    return this.me(userId);
  }
}
