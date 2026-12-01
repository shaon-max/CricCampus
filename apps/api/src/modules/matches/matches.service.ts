import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../../common/access.service';
import { AuditService } from '../../common/audit.service';
import type { AuthUser } from '../../common/auth.decorators';
import { dhakaYear, shortId, slugify } from '../../common/utils';
import type { MatchVisibility } from '../../generated/prisma/enums';

export interface CreateMatchInput {
  institutionId: string;
  teamAId: string;
  teamBId: string;
  scheduledAt: Date;
  venue?: string;
  oversPerInnings: number;
  ballsPerOver?: number;
  playersPerSide?: number;
  matchType?: string;
  visibility?: MatchVisibility;
  rules?: Record<string, unknown>;
  tournamentId?: string;
  allowDuplicate?: boolean;
  isDemo?: boolean;
}

@Injectable()
export class MatchesService {
  constructor(private readonly prisma: PrismaService, private readonly access: AccessService, private readonly audit: AuditService) {}

  async canCreate(user: AuthUser, institutionId: string, teamIds: string[]) {
    if (this.access.isInstitutionAdmin(user, institutionId)) return true;
    if (user.roles.some((r) => r.institutionId === institutionId && ['TOURNAMENT_ORGANIZER', 'MATCH_SCORER'].includes(r.role))) return true;
    for (const t of teamIds) if (await this.access.canManageTeam(user, t)) return true;
    return false;
  }

  /** Shared by friendly matches and tournament fixtures (no duplicate match engine). */
  async create(user: AuthUser, dto: CreateMatchInput, opts: { skipPermission?: boolean } = {}) {
    if (dto.teamAId === dto.teamBId) throw new BadRequestException('A team cannot play itself');
    const [a, b] = await Promise.all([this.prisma.team.findUnique({ where: { id: dto.teamAId } }), this.prisma.team.findUnique({ where: { id: dto.teamBId } })]);
    if (!a || !b) throw new BadRequestException('Both teams must exist');
    if (!a.isActive || !b.isActive) throw new BadRequestException('Inactive team');
    if (a.institutionId !== dto.institutionId && b.institutionId !== dto.institutionId && !dto.tournamentId) {
      throw new ForbiddenException('At least one team must belong to the organising institution');
    }
    if (!opts.skipPermission && !(await this.canCreate(user, dto.institutionId, [a.id, b.id]))) throw new ForbiddenException('You cannot create matches for this institution');
    if (!dto.allowDuplicate) {
      const day = new Date(dto.scheduledAt);
      const start = new Date(day.getTime() - 12 * 3600_000);
      const end = new Date(day.getTime() + 12 * 3600_000);
      const dupe = await this.prisma.match.findFirst({
        where: { status: { not: 'CANCELLED' }, scheduledAt: { gte: start, lte: end }, OR: [{ teamAId: a.id, teamBId: b.id }, { teamAId: b.id, teamBId: a.id }] },
      });
      if (dupe) throw new ConflictException({ message: 'A match between these teams is already scheduled around this time (possible duplicate submission).', duplicateOf: dupe.publicSlug });
    }
    const slug = `${slugify(a.shortName || a.name).slice(0, 20)}-vs-${slugify(b.shortName || b.name).slice(0, 20)}-${shortId(6)}`;
    const m = await this.prisma.match.create({
      data: {
        publicSlug: slug,
        institutionId: dto.institutionId,
        tournamentId: dto.tournamentId,
        teamAId: a.id,
        teamBId: b.id,
        teamANameSnapshot: a.name,
        teamBNameSnapshot: b.name,
        venue: dto.venue,
        scheduledAt: dto.scheduledAt,
        season: dhakaYear(dto.scheduledAt),
        oversPerInnings: dto.oversPerInnings,
        ballsPerOver: dto.ballsPerOver ?? 6,
        playersPerSide: dto.playersPerSide ?? 11,
        matchType: dto.matchType ?? (dto.tournamentId ? 'TOURNAMENT' : 'FRIENDLY'),
        visibility: dto.visibility ?? 'PUBLIC',
        rules: (dto.rules ?? {}) as never,
        createdById: user.id,
        isDemo: dto.isDemo ?? false,
        officials: { create: { userId: user.id, role: 'SCORER' } },
      },
    });
    await this.audit.log({ actorId: user.id, action: 'MATCH.CREATED', entityType: 'Match', entityId: m.id, after: m });
    return m;
  }
}
