import { ForbiddenException, Global, Injectable, Module, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from './auth.decorators';
import type { RoleName } from '../generated/prisma/enums';

/**
 * Central authorization rules (RBAC + institution-level tenancy).
 * Every module calls these helpers instead of re-implementing checks.
 */
@Injectable()
export class AccessService {
  constructor(private readonly prisma: PrismaService) {}

  require(user: AuthUser | undefined): AuthUser {
    if (!user) throw new UnauthorizedException('Login required');
    return user;
  }

  isSuper(user?: AuthUser) {
    return !!user?.roles.some((r) => r.role === 'SUPER_ADMIN');
  }

  has(user: AuthUser | undefined, role: RoleName, scope: { institutionId?: string; tournamentId?: string } = {}) {
    if (!user) return false;
    return user.roles.some(
      (r) =>
        r.role === role &&
        (scope.institutionId === undefined || r.institutionId === scope.institutionId) &&
        (scope.tournamentId === undefined || r.tournamentId === scope.tournamentId),
    );
  }

  isInstitutionAdmin(user: AuthUser | undefined, institutionId: string) {
    return this.isSuper(user) || this.has(user, 'INSTITUTION_ADMIN', { institutionId });
  }

  assertInstitutionAdmin(user: AuthUser | undefined, institutionId: string) {
    this.require(user);
    if (!this.isInstitutionAdmin(user, institutionId)) throw new ForbiddenException('Institution admin permission required');
  }

  assertSuper(user: AuthUser | undefined) {
    this.require(user);
    if (!this.isSuper(user)) throw new ForbiddenException('Super admin permission required');
  }

  /** Member = current affiliation of the user's player, or any role scoped to the institution. */
  async isInstitutionMember(user: AuthUser | undefined, institutionId: string): Promise<boolean> {
    if (!user) return false;
    if (this.isSuper(user) || user.roles.some((r) => r.institutionId === institutionId)) return true;
    if (!user.playerId) return false;
    const aff = await this.prisma.playerAffiliation.findFirst({ where: { playerId: user.playerId, institutionId, isCurrent: true } });
    return !!aff;
  }

  async canManageTeam(user: AuthUser | undefined, teamId: string) {
    if (!user) return false;
    const team = await this.prisma.team.findUnique({ where: { id: teamId }, include: { members: { where: { leftAt: null, role: { in: ['CAPTAIN', 'VICE_CAPTAIN'] } }, include: { player: true } } } });
    if (!team) throw new NotFoundException('Team not found');
    if (this.isInstitutionAdmin(user, team.institutionId) || team.createdById === user.id) return true;
    return team.members.some((m) => m.player.userId === user.id);
  }

  async assertCanManageTeam(user: AuthUser | undefined, teamId: string) {
    this.require(user);
    if (!(await this.canManageTeam(user, teamId))) throw new ForbiddenException('You cannot manage this team');
  }

  async canManageTournament(user: AuthUser | undefined, tournamentId: string) {
    if (!user) return false;
    if (this.isSuper(user)) return true;
    const t = await this.prisma.tournament.findUnique({ where: { id: tournamentId } });
    if (!t) throw new NotFoundException('Tournament not found');
    if (t.organizerId === user.id) return true;
    if (this.has(user, 'TOURNAMENT_ORGANIZER', { tournamentId })) return true;
    return !!t.hostInstitutionId && this.isInstitutionAdmin(user, t.hostInstitutionId);
  }

  async assertCanManageTournament(user: AuthUser | undefined, tournamentId: string) {
    this.require(user);
    if (!(await this.canManageTournament(user, tournamentId))) throw new ForbiddenException('You cannot manage this tournament');
  }

  /** Who may configure a match (squads, toss, officials, finalize). */
  async canManageMatch(user: AuthUser | undefined, match: { id: string; institutionId: string; tournamentId: string | null; createdById: string }) {
    if (!user) return false;
    if (this.isInstitutionAdmin(user, match.institutionId) || match.createdById === user.id) return true;
    if (match.tournamentId && (await this.canManageTournament(user, match.tournamentId))) return true;
    return false;
  }

  /** Who may score: managers plus assigned SCORER officials. Never anyone else. */
  async canScore(user: AuthUser | undefined, match: { id: string; institutionId: string; tournamentId: string | null; createdById: string }) {
    if (!user) return false;
    if (await this.canManageMatch(user, match)) return true;
    if (match.tournamentId && this.has(user, 'MATCH_SCORER', { tournamentId: match.tournamentId })) return true;
    const off = await this.prisma.matchOfficial.findFirst({ where: { matchId: match.id, userId: user.id, role: 'SCORER' } });
    return !!off;
  }

  async canComment(user: AuthUser | undefined, match: { id: string; institutionId: string; tournamentId: string | null; createdById: string }) {
    if (!user) return false;
    if (await this.canScore(user, match)) return true;
    if (match.tournamentId && this.has(user, 'COMMENTATOR', { tournamentId: match.tournamentId })) return true;
    const off = await this.prisma.matchOfficial.findFirst({ where: { matchId: match.id, userId: user.id, role: 'COMMENTATOR' } });
    return !!off;
  }

  async canViewMatch(user: AuthUser | undefined, match: { id: string; institutionId: string; tournamentId: string | null; createdById: string; visibility: string }) {
    if (match.visibility === 'PUBLIC') return true;
    if (!user) return false;
    if (await this.canScore(user, match)) return true;
    if (match.visibility === 'INSTITUTION') return this.isInstitutionMember(user, match.institutionId);
    // PRIVATE: squad players can view
    if (user.playerId) {
      const sq = await this.prisma.matchSquad.findFirst({ where: { matchId: match.id, playerId: user.playerId } });
      if (sq) return true;
    }
    return false;
  }
}

@Global()
@Module({ providers: [AccessService], exports: [AccessService] })
export class AccessModule {}
