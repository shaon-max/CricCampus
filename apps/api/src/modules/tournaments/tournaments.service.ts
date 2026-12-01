import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { computeStandings, knockoutBracket, matchImpact, roundName, roundRobin, splitIntoGroups, type TournamentMatchResult } from '@criccampus/scoring-engine';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../../common/access.service';
import { AuditService, NotificationService } from '../../common/audit.service';
import { EventsService } from '../../common/events.service';
import { invalidateCache } from '../../common/cache';
import type { AuthUser } from '../../common/auth.decorators';
import { shortId, slugify } from '../../common/utils';
import { MatchesService } from '../matches/matches.service';
import { aggregate, PerfService, toPerformance } from '../stats/perf.service';
import type { Fixture, Tournament } from '../../generated/prisma/client';
import type { AwardType, StageType } from '../../generated/prisma/enums';

export interface GenerateOpts {
  groupCount?: number;
  advancePerGroup?: number;
  doubleRound?: boolean;
  startDate?: Date;
  matchesPerDay?: number;
  venue?: string;
  seedTeamIds?: string[];
}

const LEVEL_ORDER = { INSTITUTION: 0, DISTRICT: 1, DIVISION: 2, NATIONAL: 3 } as const;

@Injectable()
export class TournamentsService implements OnModuleInit {
  private readonly log = new Logger('Tournaments');
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly events: EventsService,
    private readonly matches: MatchesService,
    private readonly perf: PerfService,
  ) {}

  onModuleInit() {
    this.events.on('tournaments', 20, async (e) => {
      const m = await this.prisma.match.findUnique({ where: { id: e.matchId } });
      if (!m?.tournamentId) return;
      await this.recomputeStandings(m.tournamentId);
      if (e.type !== 'match.unfinalized') await this.advance(m.tournamentId);
      invalidateCache('');
    });
  }

  async find(idOrSlug: string) {
    const t = await this.prisma.tournament.findFirst({ where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }] } });
    if (!t) throw new NotFoundException('Tournament not found');
    return t;
  }

  // ------------------------------------------------------------ create & approve

  async create(user: AuthUser, dto: Record<string, unknown> & { name: string; level: keyof typeof LEVEL_ORDER; hostInstitutionId?: string; category: string; districtId?: string; division?: string }) {
    if (dto.level === 'INSTITUTION') {
      if (!dto.hostInstitutionId) throw new BadRequestException('Institution-level tournaments need a host institution');
      const ok = this.access.isInstitutionAdmin(user, dto.hostInstitutionId) || this.access.has(user, 'TOURNAMENT_ORGANIZER', { institutionId: dto.hostInstitutionId });
      if (!ok) throw new ForbiddenException('Only the host institution’s admins or organizers can create its tournaments');
    } else {
      const ok = this.access.isSuper(user) || user.roles.some((r) => r.role === 'INSTITUTION_ADMIN' || r.role === 'TOURNAMENT_ORGANIZER');
      if (!ok) throw new ForbiddenException('You need an organizer or institution admin role to create district/divisional/national tournaments');
      if (dto.level === 'DISTRICT' && !dto.districtId) throw new BadRequestException('Select the district');
      if (dto.level === 'DIVISION' && !dto.division) throw new BadRequestException('Select the division');
    }
    let slug = slugify(dto.name);
    while (await this.prisma.tournament.findUnique({ where: { slug } })) slug = `${slugify(dto.name)}-${shortId(4)}`;
    const t = await this.prisma.tournament.create({ data: { ...(dto as object), slug, organizerId: user.id, status: 'DRAFT' } as never });
    await this.audit.log({ actorId: user.id, action: 'TOURNAMENT.CREATED', entityType: 'Tournament', entityId: t.id, after: t });
    return t;
  }

  canApprove(user: AuthUser, t: Tournament) {
    if (this.access.isSuper(user)) return true;
    return t.level === 'INSTITUTION' && !!t.hostInstitutionId && this.access.isInstitutionAdmin(user, t.hostInstitutionId);
  }

  async submit(user: AuthUser, id: string) {
    const t = await this.find(id);
    await this.access.assertCanManageTournament(user, t.id);
    if (t.status !== 'DRAFT') throw new BadRequestException('Only drafts can be submitted');
    const auto = this.canApprove(user, t);
    const updated = await this.prisma.tournament.update({
      where: { id: t.id },
      data: auto ? { status: 'REGISTRATION_OPEN', approvedById: user.id, approvedAt: new Date() } : { status: 'PENDING_APPROVAL' },
    });
    await this.audit.log({ actorId: user.id, action: auto ? 'TOURNAMENT.AUTO_APPROVED' : 'TOURNAMENT.SUBMITTED', entityType: 'Tournament', entityId: t.id });
    if (!auto) {
      const approvers = await this.prisma.userRole.findMany({ where: { OR: [{ role: 'SUPER_ADMIN' }, ...(t.hostInstitutionId && t.level === 'INSTITUTION' ? [{ role: 'INSTITUTION_ADMIN' as const, institutionId: t.hostInstitutionId }] : [])] } });
      await this.notify.notify(approvers.map((a) => a.userId), { type: 'TOURNAMENT_APPROVAL', title: 'Tournament awaiting approval', body: t.name, link: '/admin/tournaments' });
    }
    return updated;
  }

  async review(user: AuthUser, id: string, approve: boolean, reason?: string) {
    const t = await this.find(id);
    if (!this.canApprove(user, t)) throw new ForbiddenException('You cannot approve this tournament');
    if (t.status !== 'PENDING_APPROVAL') throw new BadRequestException('Tournament is not awaiting approval');
    const updated = await this.prisma.tournament.update({
      where: { id: t.id },
      data: approve ? { status: 'REGISTRATION_OPEN', approvedById: user.id, approvedAt: new Date(), rejectionReason: null } : { status: 'DRAFT', rejectionReason: reason ?? 'Rejected' },
    });
    await this.audit.log({ actorId: user.id, action: approve ? 'TOURNAMENT.APPROVED' : 'TOURNAMENT.REJECTED', entityType: 'Tournament', entityId: t.id, after: { reason } });
    await this.notify.notify([t.organizerId], { type: 'TOURNAMENT_APPROVAL', title: approve ? 'Tournament approved' : 'Tournament needs changes', body: approve ? `${t.name} is open for registration` : `${t.name}: ${reason ?? ''}`, link: `/tournaments/${t.slug}` });
    return updated;
  }

  // ------------------------------------------------------------ registration

  /** Eligibility rules per category/level (the "competition rules" automation). */
  async checkEligibility(t: Tournament, teamId: string) {
    const team = await this.prisma.team.findUnique({ where: { id: teamId }, include: { institution: { include: { district: true } } } });
    if (!team) throw new NotFoundException('Team not found');
    const inst = team.institution;
    if (inst.verificationStatus === 'SUSPENDED') throw new ForbiddenException('Team’s institution is suspended');
    const fail = (m: string) => {
      throw new BadRequestException(`Not eligible: ${m}`);
    };
    if (t.level === 'INSTITUTION' && team.institutionId !== t.hostInstitutionId) fail('only teams from the host institution can enter');
    if ((t.category === 'INTER_HALL' || t.category === 'HALL_FEST') && t.level === 'INSTITUTION' && team.scope !== 'HOSTEL') fail('hall tournaments require hall teams');
    if (t.category === 'INTER_DEPARTMENT' && team.scope !== 'DEPARTMENT') fail('inter-department tournaments require department teams');
    if (t.category === 'INTER_UNIVERSITY' && inst.type !== 'UNIVERSITY') fail('university teams only');
    if (t.category === 'INTER_COLLEGE' && inst.type !== 'COLLEGE') fail('college teams only');
    if (t.category === 'INTER_SCHOOL' && inst.type !== 'SCHOOL') fail('school teams only');
    if (t.level === 'DISTRICT' && inst.districtId !== t.districtId) fail('team’s institution is not in this district');
    if (t.level === 'DIVISION' && inst.district?.division !== t.division) fail('team’s institution is not in this division');
    if (t.level === 'NATIONAL' && inst.verificationStatus !== 'VERIFIED') fail('national events require a verified institution');
    return team;
  }

  async register(user: AuthUser, id: string, dto: { teamId: string; playerIds: string[] }, opts: { qualifiedFrom?: string } = {}) {
    const t = await this.find(id);
    if (!opts.qualifiedFrom) {
      await this.access.assertCanManageTeam(user, dto.teamId);
      if (t.status !== 'REGISTRATION_OPEN') throw new BadRequestException('Registration is not open');
      if (t.registrationDeadline && t.registrationDeadline < new Date()) throw new BadRequestException('Registration deadline has passed');
    }
    await this.checkEligibility(t, dto.teamId);
    if (t.maxTeams) {
      const approved = await this.prisma.tournamentRegistration.count({ where: { tournamentId: t.id, status: 'APPROVED' } });
      if (approved >= t.maxTeams) throw new BadRequestException('Tournament is full');
    }
    const ids = [...new Set(dto.playerIds)];
    if (ids.length < t.squadMin || ids.length > t.squadMax) throw new BadRequestException(`Squad must have ${t.squadMin}–${t.squadMax} players`);
    const members = await this.prisma.teamMember.count({ where: { teamId: dto.teamId, leftAt: null, playerId: { in: ids } } });
    if (members !== ids.length) throw new BadRequestException('All squad players must be current team members');
    const existing = await this.prisma.tournamentRegistration.findUnique({ where: { tournamentId_teamId: { tournamentId: t.id, teamId: dto.teamId } } });
    if (existing && existing.status !== 'REJECTED' && existing.status !== 'CANCELLED') throw new ConflictException('Team already registered');
    const clash = await this.prisma.tournamentSquadPlayer.findFirst({ where: { tournamentId: t.id, playerId: { in: ids }, ...(existing ? { NOT: { registrationId: existing.id } } : {}) }, include: { player: true } });
    if (clash) throw new ConflictException(`${clash.player.displayName} is already registered with another team in this tournament`);
    const reg = await this.prisma.$transaction(async (tx) => {
      if (existing) await tx.tournamentRegistration.delete({ where: { id: existing.id } });
      return tx.tournamentRegistration.create({
        data: { tournamentId: t.id, teamId: dto.teamId, submittedById: user.id, notes: opts.qualifiedFrom ? `Qualified from ${opts.qualifiedFrom}` : undefined, squad: { create: ids.map((playerId) => ({ tournamentId: t.id, playerId })) } },
      });
    });
    await this.notify.notify([t.organizerId], { type: 'TOURNAMENT_REGISTRATION', title: 'New team registration', body: t.name, link: `/tournaments/${t.slug}/manage?tab=registrations` });
    return reg;
  }

  async reviewRegistration(user: AuthUser, regId: string, approve: boolean, notes?: string) {
    const reg = await this.prisma.tournamentRegistration.findUnique({ where: { id: regId }, include: { tournament: true, team: true } });
    if (!reg) throw new NotFoundException();
    await this.access.assertCanManageTournament(user, reg.tournamentId);
    if (reg.status !== 'PENDING') throw new BadRequestException('Already reviewed');
    if (approve && reg.tournament.maxTeams) {
      const approved = await this.prisma.tournamentRegistration.count({ where: { tournamentId: reg.tournamentId, status: 'APPROVED' } });
      if (approved >= reg.tournament.maxTeams) throw new BadRequestException('Tournament is full');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.tournamentRegistration.update({ where: { id: reg.id }, data: { status: approve ? 'APPROVED' : 'REJECTED', reviewedById: user.id, reviewedAt: new Date(), notes: notes ?? reg.notes } });
      if (approve) await tx.tournamentTeam.upsert({ where: { tournamentId_teamId: { tournamentId: reg.tournamentId, teamId: reg.teamId } }, create: { tournamentId: reg.tournamentId, teamId: reg.teamId }, update: {} });
      else await tx.tournamentSquadPlayer.deleteMany({ where: { registrationId: reg.id } });
    });
    const managers = await this.prisma.teamMember.findMany({ where: { teamId: reg.teamId, leftAt: null, role: { in: ['CAPTAIN', 'VICE_CAPTAIN'] } }, include: { player: true } });
    await this.notify.notify([reg.submittedById, ...managers.map((m) => m.player.userId)], { type: 'TOURNAMENT_REGISTRATION', title: approve ? 'Registration approved' : 'Registration rejected', body: `${reg.team.name} — ${reg.tournament.name}`, link: `/tournaments/${reg.tournament.slug}` });
    await this.audit.log({ actorId: user.id, action: approve ? 'TOURNAMENT.REGISTRATION_APPROVED' : 'TOURNAMENT.REGISTRATION_REJECTED', entityType: 'TournamentRegistration', entityId: reg.id });
    return { ok: true };
  }

  // ------------------------------------------------------------ fixtures

  async generateFixtures(user: AuthUser, id: string, opts: GenerateOpts) {
    const t = await this.find(id);
    await this.access.assertCanManageTournament(user, t.id);
    if (!['REGISTRATION_OPEN', 'REGISTRATION_CLOSED', 'ONGOING'].includes(t.status)) throw new BadRequestException('Tournament must be approved first');
    const started = await this.prisma.match.count({ where: { tournamentId: t.id, status: { not: 'UPCOMING' } } });
    if (started) throw new BadRequestException('Fixtures cannot be regenerated after matches have started');
    const teams = await this.prisma.tournamentTeam.findMany({ where: { tournamentId: t.id }, include: { team: true } });
    if (teams.length < 2) throw new BadRequestException('At least 2 approved teams are needed');
    let order = teams.map((x) => x.teamId);
    if (opts.seedTeamIds?.length) {
      const seeded = opts.seedTeamIds.filter((s) => order.includes(s));
      order = [...seeded, ...order.filter((x) => !seeded.includes(x))];
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.match.deleteMany({ where: { tournamentId: t.id, status: 'UPCOMING' } });
      await tx.tournamentStage.deleteMany({ where: { tournamentId: t.id } });
      await tx.pointsTableEntry.deleteMany({ where: { tournamentId: t.id } });
      await tx.tournamentQualification.deleteMany({ where: { tournamentId: t.id } });
      await tx.tournamentTeam.updateMany({ where: { tournamentId: t.id }, data: { groupId: null, eliminated: false } });
      await tx.tournamentTeam.updateMany({ where: { tournamentId: t.id }, data: { seed: null } });
      for (const [i, teamId] of order.entries()) await tx.tournamentTeam.update({ where: { tournamentId_teamId: { tournamentId: t.id, teamId } }, data: { seed: i + 1 } });

      const fmt = t.format;
      let stageOrder = 1;
      const addKnockout = async (entrants: { teamId?: string; source?: string }[], name = 'Knockout') => {
        const bracket = knockoutBracket(entrants.map((_, i) => `E${i}`));
        const totalRounds = Math.max(...bracket.map((b) => b.round));
        const stageByRound = new Map<number, string>();
        for (let r = 1; r <= totalRounds; r++) {
          const type = roundName(r, totalRounds) as StageType;
          const s = await tx.tournamentStage.create({ data: { tournamentId: t.id, type, name: type === 'CUSTOM' ? `${name} round ${r}` : type.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()), order: stageOrder++ } });
          stageByRound.set(r, s.id);
        }
        const idBySlot = new Map<string, string>();
        for (const b of bracket) {
          const ent = (e: string | null) => (e ? entrants[Number(e.slice(1))] : null);
          const a = ent(b.teamA);
          const bb = ent(b.teamB);
          const f = await tx.fixture.create({
            data: {
              stageId: stageByRound.get(b.round)!, round: b.round, slot: b.slot,
              teamAId: a?.teamId ?? null, teamBId: bb?.teamId ?? null,
              sourceA: b.sourceA ? `WINNER:${idBySlot.get(`${b.sourceA.round}:${b.sourceA.slot}`)}` : a?.source ?? null,
              sourceB: b.sourceB ? `WINNER:${idBySlot.get(`${b.sourceB.round}:${b.sourceB.slot}`)}` : bb?.source ?? null,
              winnerTeamId: b.isBye && a?.teamId ? a.teamId : null,
            },
          });
          idBySlot.set(`${b.round}:${b.slot}`, f.id);
        }
      };

      if (fmt === 'KNOCKOUT') {
        await addKnockout(order.map((teamId) => ({ teamId })));
      } else if (fmt === 'ROUND_ROBIN' || fmt === 'LEAGUE' || fmt === 'CUSTOM') {
        const s = await tx.tournamentStage.create({ data: { tournamentId: t.id, type: 'LEAGUE', name: fmt === 'ROUND_ROBIN' ? 'Round robin' : 'League', order: stageOrder++ } });
        const g = await tx.tournamentGroup.create({ data: { stageId: s.id, name: 'League' } });
        await tx.tournamentTeam.updateMany({ where: { tournamentId: t.id }, data: { groupId: g.id } });
        for (const f of roundRobin(order, opts.doubleRound ?? fmt === 'LEAGUE')) await tx.fixture.create({ data: { stageId: s.id, groupId: g.id, round: f.round, slot: f.slot, teamAId: f.teamA, teamBId: f.teamB } });
      } else {
        // GROUP_STAGE or GROUP_STAGE_KNOCKOUT
        const groupCount = Math.max(1, Math.min(opts.groupCount ?? (order.length >= 8 ? 4 : 2), Math.floor(order.length / 2)));
        const advance = Math.max(1, opts.advancePerGroup ?? 2);
        const s = await tx.tournamentStage.create({ data: { tournamentId: t.id, type: 'GROUP', name: 'Group stage', order: stageOrder++, advanceCount: fmt === 'GROUP_STAGE_KNOCKOUT' ? advance : null } });
        const groups = splitIntoGroups(order, groupCount);
        const groupIds: string[] = [];
        for (const [gi, members] of groups.entries()) {
          const g = await tx.tournamentGroup.create({ data: { stageId: s.id, name: `Group ${String.fromCharCode(65 + gi)}` } });
          groupIds.push(g.id);
          await tx.tournamentTeam.updateMany({ where: { tournamentId: t.id, teamId: { in: members } }, data: { groupId: g.id } });
          for (const f of roundRobin(members, opts.doubleRound)) await tx.fixture.create({ data: { stageId: s.id, groupId: g.id, round: f.round, slot: gi * 100 + f.slot, teamAId: f.teamA, teamBId: f.teamB } });
        }
        if (fmt === 'GROUP_STAGE_KNOCKOUT') {
          // cross-over: A1 v B2, B1 v A2 … ; entrants ordered so the bracket keeps group winners apart
          const entrants: { source: string }[] = [];
          for (let pos = 1; pos <= advance; pos++) for (let gi = 0; gi < groupIds.length; gi++) entrants.push({ source: `GROUP:${groupIds[pos % 2 === 1 ? gi : groupIds.length - 1 - gi]}:${pos}` });
          await addKnockout(entrants, 'Playoffs');
        }
      }
      await tx.tournament.update({ where: { id: t.id }, data: { status: 'ONGOING' } });
    });
    await this.scheduleReadyFixtures(user, t.id, opts);
    await this.advance(t.id);
    await this.audit.log({ actorId: user.id, action: 'TOURNAMENT.FIXTURES_GENERATED', entityType: 'Tournament', entityId: t.id, after: opts });
    return this.fixtures(t.id);
  }

  /** Creates a Match (through the shared match engine) for every fixture whose two teams are known. */
  async scheduleReadyFixtures(user: AuthUser | null, tournamentId: string, opts: GenerateOpts = {}) {
    const t = await this.prisma.tournament.findUniqueOrThrow({ where: { id: tournamentId } });
    const fixtures = await this.prisma.fixture.findMany({ where: { stage: { tournamentId }, matchId: null, teamAId: { not: null }, teamBId: { not: null }, winnerTeamId: null }, include: { stage: true }, orderBy: [{ stage: { order: 'asc' } }, { round: 'asc' }, { slot: 'asc' }] });
    const rules = (t.matchRules ?? {}) as { oversPerInnings?: number; ballsPerOver?: number; playersPerSide?: number; [k: string]: unknown };
    const perDay = Math.max(1, opts.matchesPerDay ?? 2);
    const lastScheduled = await this.prisma.match.findFirst({ where: { tournamentId }, orderBy: { scheduledAt: 'desc' } });
    let cursor = opts.startDate ?? (lastScheduled ? new Date(lastScheduled.scheduledAt.getTime() + 86_400_000) : t.startsOn);
    let slotOfDay = 0;
    const organizer = user ?? ({ id: t.organizerId, roles: [], username: 'system', email: '', fullName: 'system', emailVerified: true, playerId: null } as AuthUser);
    for (const f of fixtures) {
      if (f.teamAId === f.teamBId) continue;
      const day = new Date(cursor);
      // 09:30 and 14:30 Asia/Dhaka (UTC+6) slots
      const hourUtc = slotOfDay === 0 ? 3 : slotOfDay === 1 ? 8 : 3 + slotOfDay * 3;
      day.setUTCHours(hourUtc, 30, 0, 0);
      const scheduledAt = f.scheduledAt ?? day;
      const hostInstitution = t.hostInstitutionId ?? (await this.prisma.team.findUniqueOrThrow({ where: { id: f.teamAId! } })).institutionId;
      const m = await this.matches.create(
        organizer,
        {
          institutionId: hostInstitution, teamAId: f.teamAId!, teamBId: f.teamBId!, scheduledAt, venue: f.venue ?? opts.venue ?? t.venue ?? undefined,
          oversPerInnings: rules.oversPerInnings ?? 10, ballsPerOver: rules.ballsPerOver ?? 6, playersPerSide: rules.playersPerSide ?? 11,
          rules, tournamentId: t.id, allowDuplicate: true, matchType: f.stage.type, isDemo: t.isDemo,
        },
        { skipPermission: true },
      );
      await this.prisma.fixture.update({ where: { id: f.id }, data: { matchId: m.id, scheduledAt } });
      slotOfDay++;
      if (slotOfDay >= perDay) {
        slotOfDay = 0;
        cursor = new Date(cursor.getTime() + 86_400_000);
      }
    }
  }

  async fixtures(tournamentId: string) {
    return this.prisma.tournamentStage.findMany({
      where: { tournamentId },
      orderBy: { order: 'asc' },
      include: {
        groups: { include: { teams: { include: { team: { select: { id: true, name: true, logoUrl: true, shortName: true } } } } } },
        fixtures: {
          orderBy: [{ round: 'asc' }, { slot: 'asc' }],
          include: { match: { select: { id: true, publicSlug: true, status: true, scheduledAt: true, venue: true, resultText: true, winnerTeamId: true, verificationStatus: true, teamANameSnapshot: true, teamBNameSnapshot: true, innings: { select: { number: true, runs: true, wickets: true, legalBalls: true, battingTeamId: true } } } } },
        },
      },
    });
  }

  // ------------------------------------------------------------ standings & progression

  async recomputeStandings(tournamentId: string) {
    const t = await this.prisma.tournament.findUniqueOrThrow({ where: { id: tournamentId } });
    const rules = { win: 2, tie: 1, noResult: 1, loss: 0, ...((t.pointsRules ?? {}) as object) };
    const groups = await this.prisma.tournamentGroup.findMany({ where: { stage: { tournamentId } }, include: { teams: true, fixtures: { include: { match: { include: { innings: true } } } } } });
    await this.prisma.pointsTableEntry.deleteMany({ where: { tournamentId } });
    for (const g of groups) {
      const results: TournamentMatchResult[] = [];
      for (const f of g.fixtures) {
        const m = f.match;
        if (!m || m.verificationStatus !== 'FINALIZED' || !['COMPLETED', 'ABANDONED'].includes(m.status)) continue;
        const i1 = m.innings.find((i) => i.number === 1);
        const i2 = m.innings.find((i) => i.number === 2);
        const firstTeam = i1?.battingTeamId ?? m.teamAId;
        const secondTeam = firstTeam === m.teamAId ? m.teamBId : m.teamAId;
        results.push({
          matchId: m.id, oversQuota: m.oversPerInnings, ballsPerOver: m.ballsPerOver,
          first: { teamId: firstTeam, runs: i1?.runs ?? 0, legalBalls: i1?.legalBalls ?? 0, allOut: i1?.endReason === 'ALL_OUT' },
          second: { teamId: secondTeam, runs: i2?.runs ?? 0, legalBalls: i2?.legalBalls ?? 0, allOut: i2?.endReason === 'ALL_OUT' },
          outcome: m.resultType === 'WIN' ? { type: 'WIN', winnerTeamId: m.winnerTeamId! } : m.resultType === 'TIE' ? { type: 'TIE' } : { type: 'NO_RESULT' },
        });
      }
      const table = computeStandings(g.teams.map((x) => x.teamId), results, rules);
      await this.prisma.pointsTableEntry.createMany({
        data: table.map((r, i) => ({
          tournamentId, groupId: g.id, teamId: r.teamId, played: r.played, won: r.won, lost: r.lost, tied: r.tied, noResult: r.noResult, points: r.points,
          runsFor: r.runsFor, ballsFaced: r.ballsFaced, runsAgainst: r.runsAgainst, ballsBowled: r.ballsBowled, nrr: r.nrr, position: i + 1,
        })),
      });
    }
  }

  private async fixtureWinner(f: Fixture & { match: { status: string; verificationStatus: string; winnerTeamId: string | null; resultType: string | null } | null }) {
    if (f.winnerTeamId) return f.winnerTeamId;
    const m = f.match;
    if (m && m.verificationStatus === 'FINALIZED' && m.status === 'COMPLETED' && m.resultType === 'WIN' && m.winnerTeamId) {
      await this.prisma.fixture.update({ where: { id: f.id }, data: { winnerTeamId: m.winnerTeamId } });
      return m.winnerTeamId;
    }
    return null;
  }

  /** Fill knockout slots from winners / group positions, schedule new matches, crown champion. */
  async advance(tournamentId: string): Promise<void> {
    const t = await this.prisma.tournament.findUniqueOrThrow({ where: { id: tournamentId } });
    const stages = await this.prisma.tournamentStage.findMany({ where: { tournamentId }, orderBy: { order: 'asc' }, include: { fixtures: { include: { match: true } }, groups: { include: { points: true } } } });
    const allFixtures = stages.flatMap((s) => s.fixtures);
    const winners = new Map<string, string>();
    for (const f of allFixtures) {
      const w = await this.fixtureWinner(f);
      if (w) winners.set(f.id, w);
    }
    // group stage complete?
    const groupStage = stages.find((s) => s.type === 'GROUP');
    const groupDone = !!groupStage && groupStage.fixtures.every((f) => f.match && f.match.verificationStatus === 'FINALIZED' && ['COMPLETED', 'ABANDONED'].includes(f.match.status));
    if (groupStage && groupDone && groupStage.advanceCount) {
      for (const g of groupStage.groups) {
        const sorted = [...g.points].sort((a, b) => (a.position ?? 99) - (b.position ?? 99));
        for (const [i, row] of sorted.entries()) {
          if (i < groupStage.advanceCount) {
            await this.prisma.tournamentQualification.upsert({ where: { tournamentId_teamId_fromStageId: { tournamentId, teamId: row.teamId, fromStageId: groupStage.id } }, create: { tournamentId, teamId: row.teamId, fromStageId: groupStage.id, position: i + 1 }, update: { position: i + 1 } });
          } else {
            await this.prisma.tournamentTeam.updateMany({ where: { tournamentId, teamId: row.teamId }, data: { eliminated: true } });
          }
        }
      }
    }
    const resolve = (source: string | null): string | null => {
      if (!source) return null;
      if (source.startsWith('WINNER:')) return winners.get(source.slice(7)) ?? null;
      if (source.startsWith('GROUP:') && groupDone) {
        const [, gid, pos] = source.split(':');
        const g = groupStage!.groups.find((x) => x.id === gid);
        return g?.points.find((p) => p.position === Number(pos))?.teamId ?? null;
      }
      return null;
    };
    let byeResolved = false;
    for (const f of allFixtures) {
      const a = f.teamAId ?? resolve(f.sourceA);
      const b = f.teamBId ?? resolve(f.sourceB);
      const data: Record<string, string | null> = {};
      if (!f.teamAId && a) data.teamAId = a;
      if (!f.teamBId && b) data.teamBId = b;
      // first-round bye whose single entrant just became known (e.g. a group qualifier): it advances
      if (a && !b && !f.sourceB && !f.teamBId && !f.winnerTeamId && f.round === 1 && !f.groupId) {
        data.winnerTeamId = a;
        byeResolved = true;
      }
      if (Object.keys(data).length) await this.prisma.fixture.update({ where: { id: f.id }, data });
    }
    if (byeResolved) return this.advance(tournamentId);
    // eliminate knockout losers
    for (const f of allFixtures.filter((x) => x.groupId === null)) {
      const w = winners.get(f.id);
      if (w && f.teamAId && f.teamBId) {
        const loser = w === f.teamAId ? f.teamBId : f.teamAId;
        await this.prisma.tournamentTeam.updateMany({ where: { tournamentId, teamId: loser }, data: { eliminated: true } });
      }
    }
    await this.scheduleReadyFixtures(null, tournamentId);

    // completion
    const final = stages.find((s) => s.type === 'FINAL');
    let champion: string | null = null;
    let runnerUp: string | null = null;
    if (final) {
      const ff = await this.prisma.fixture.findFirst({ where: { stageId: final.id }, include: { match: true } });
      const w = ff ? await this.fixtureWinner(ff) : null;
      if (ff && w) {
        champion = w;
        runnerUp = w === ff.teamAId ? ff.teamBId : ff.teamAId;
      }
    } else if (stages.length && allFixtures.length && allFixtures.every((f) => f.match && f.match.verificationStatus === 'FINALIZED' && ['COMPLETED', 'ABANDONED'].includes(f.match.status))) {
      const table = await this.prisma.pointsTableEntry.findMany({ where: { tournamentId }, orderBy: [{ points: 'desc' }, { nrr: 'desc' }] });
      champion = table[0]?.teamId ?? null;
      runnerUp = table[1]?.teamId ?? null;
    }
    if (champion && t.status !== 'COMPLETED') {
      await this.prisma.tournament.update({ where: { id: tournamentId }, data: { status: 'COMPLETED', championTeamId: champion, runnerUpTeamId: runnerUp } });
      await this.generateAwards(tournamentId);
      await this.audit.log({ action: 'TOURNAMENT.COMPLETED', entityType: 'Tournament', entityId: tournamentId, after: { champion, runnerUp } });
    }
  }

  async setFixtureWinner(user: AuthUser, fixtureId: string, teamId: string, reason: string) {
    const f = await this.prisma.fixture.findUnique({ where: { id: fixtureId }, include: { stage: true, match: true } });
    if (!f) throw new NotFoundException();
    await this.access.assertCanManageTournament(user, f.stage.tournamentId);
    if (f.groupId) throw new BadRequestException('Group matches are decided by points; only knockout ties need a manual winner');
    if (teamId !== f.teamAId && teamId !== f.teamBId) throw new BadRequestException('Team not in this fixture');
    if (f.match && !(f.match.resultType === 'TIE' || f.match.resultType === 'NO_RESULT')) throw new BadRequestException('Only tied or no-result knockout matches can be decided manually (e.g. super over / bowl-out played separately)');
    await this.prisma.fixture.update({ where: { id: f.id }, data: { winnerTeamId: teamId } });
    await this.audit.log({ actorId: user.id, action: 'TOURNAMENT.FIXTURE_WINNER_SET', entityType: 'Fixture', entityId: f.id, after: { teamId, reason } });
    await this.advance(f.stage.tournamentId);
    return { ok: true };
  }

  // ------------------------------------------------------------ awards

  async generateAwards(tournamentId: string) {
    const rows = await this.perf.loadUncached({ tournamentId });
    if (!rows.length) return [];
    const byPlayer = this.perf.byPlayer(rows);
    const careerCounts = new Map<string, number>();
    for (const pid of byPlayer.keys()) careerCounts.set(pid, (await this.perf.load({ playerIds: [pid] })).filter((r) => r.playerId === pid).length);
    const scored = [...byPlayer.entries()].map(([playerId, prs]) => {
      const a = aggregate(prs);
      const impacts = prs.map((p) => matchImpact(toPerformance(p)));
      const sum = (k: 'batting' | 'bowling' | 'fielding' | 'total') => Math.round(impacts.reduce((s, i) => s + i[k], 0) * 100) / 100;
      return { playerId, teamId: prs[prs.length - 1].teamId, a, bat: sum('batting'), bowl: sum('bowling'), field: sum('fielding'), total: sum('total') };
    });
    const pick = (arr: typeof scored, key: (x: (typeof scored)[number]) => number, tie?: (x: (typeof scored)[number]) => number) =>
      [...arr].sort((x, y) => key(y) - key(x) || (tie ? tie(y) - tie(x) : 0))[0];
    const awards: { type: AwardType; playerId?: string; teamId?: string; basis: Record<string, unknown> }[] = [];
    const pot = pick(scored, (x) => x.total);
    awards.push({ type: 'PLAYER_OF_THE_TOURNAMENT', playerId: pot.playerId, teamId: pot.teamId, basis: { totalImpact: pot.total, runs: pot.a.runs, wickets: pot.a.wickets } });
    const bat = pick(scored, (x) => x.a.runs, (x) => x.a.strikeRate ?? 0);
    awards.push({ type: 'BEST_BATTER', playerId: bat.playerId, teamId: bat.teamId, basis: { runs: bat.a.runs, strikeRate: bat.a.strikeRate, average: bat.a.battingAverage } });
    const bowl = pick(scored.filter((x) => x.a.legalBallsBowled > 0), (x) => x.a.wickets, (x) => -(x.a.economy ?? 99));
    if (bowl) awards.push({ type: 'BEST_BOWLER', playerId: bowl.playerId, teamId: bowl.teamId, basis: { wickets: bowl.a.wickets, economy: bowl.a.economy, best: bowl.a.bestFigures } });
    const ar = pick(scored.filter((x) => x.bat > 0 && x.bowl > 0), (x) => Math.sqrt(x.bat * x.bowl));
    if (ar) awards.push({ type: 'BEST_ALL_ROUNDER', playerId: ar.playerId, teamId: ar.teamId, basis: { battingImpact: ar.bat, bowlingImpact: ar.bowl, runs: ar.a.runs, wickets: ar.a.wickets } });
    const fld = pick(scored, (x) => x.a.dismissals, (x) => x.field);
    if (fld && fld.a.dismissals > 0) awards.push({ type: 'BEST_FIELDER', playerId: fld.playerId, teamId: fld.teamId, basis: { catches: fld.a.catches, runOuts: fld.a.runOuts, stumpings: fld.a.stumpings } });
    const emerging = pick(scored.filter((x) => (careerCounts.get(x.playerId) ?? 0) <= 10), (x) => x.total);
    if (emerging) awards.push({ type: 'EMERGING_PLAYER', playerId: emerging.playerId, teamId: emerging.teamId, basis: { careerMatches: careerCounts.get(emerging.playerId), totalImpact: emerging.total } });
    const t = await this.prisma.tournament.findUniqueOrThrow({ where: { id: tournamentId } });
    const table = await this.prisma.pointsTableEntry.findMany({ where: { tournamentId }, orderBy: [{ points: 'desc' }, { nrr: 'desc' }] });
    const bestTeam = table[0]?.teamId ?? t.championTeamId;
    if (bestTeam) awards.push({ type: 'BEST_TEAM', teamId: bestTeam, basis: { points: table[0]?.points ?? null, nrr: table[0] ? Number(table[0].nrr) : null } });
    if (t.championTeamId) awards.push({ type: 'CHAMPION', teamId: t.championTeamId, basis: {} });
    if (t.runnerUpTeamId) awards.push({ type: 'RUNNER_UP', teamId: t.runnerUpTeamId, basis: {} });
    await this.prisma.tournamentAward.deleteMany({ where: { tournamentId, isAutomatic: true, matchId: null } });
    await this.prisma.tournamentAward.createMany({ data: awards.map((a) => ({ tournamentId, type: a.type, playerId: a.playerId, teamId: a.teamId, basis: a.basis as never, isAutomatic: true })) });
    const users = await this.prisma.player.findMany({ where: { id: { in: awards.map((a) => a.playerId!).filter(Boolean) }, userId: { not: null } }, select: { userId: true } });
    await this.notify.notify(users.map((u) => u.userId), { type: 'AWARD', title: 'Tournament award', body: `You won an award at ${t.name}`, link: `/tournaments/${t.slug}?tab=awards` });
    return awards;
  }

  // ------------------------------------------------------------ national qualification path

  async qualify(user: AuthUser, fromTournamentId: string, teamId: string, toTournamentId: string) {
    const from = await this.find(fromTournamentId);
    const to = await this.find(toTournamentId);
    await this.access.assertCanManageTournament(user, from.id);
    const intoChampionship = to.category === 'NATIONAL_CHAMPIONSHIP' && from.category !== 'NATIONAL_CHAMPIONSHIP';
    if (!intoChampionship && LEVEL_ORDER[to.level] <= LEVEL_ORDER[from.level]) throw new BadRequestException('Teams can only qualify to a higher-level competition');
    const participated = await this.prisma.tournamentTeam.findUnique({ where: { tournamentId_teamId: { tournamentId: from.id, teamId } } });
    if (!participated) throw new BadRequestException('Team did not play in this tournament');
    if (!['REGISTRATION_OPEN', 'REGISTRATION_CLOSED'].includes(to.status)) throw new BadRequestException('Target tournament is not accepting teams');
    const squad = await this.prisma.tournamentSquadPlayer.findMany({ where: { tournamentId: from.id, registration: { teamId } } });
    const stage = await this.prisma.tournamentStage.findFirst({ where: { tournamentId: from.id }, orderBy: { order: 'desc' } });
    await this.prisma.tournamentQualification.upsert({
      where: { tournamentId_teamId_fromStageId: { tournamentId: from.id, teamId, fromStageId: stage?.id ?? 'final' } },
      create: { tournamentId: from.id, teamId, fromStageId: stage?.id ?? 'final', position: from.championTeamId === teamId ? 1 : 2, toTournamentId: to.id },
      update: { toTournamentId: to.id },
    });
    const reg = await this.register(user, to.id, { teamId, playerIds: squad.map((s) => s.playerId) }, { qualifiedFrom: from.name });
    await this.audit.log({ actorId: user.id, action: 'TOURNAMENT.TEAM_QUALIFIED', entityType: 'Tournament', entityId: to.id, after: { teamId, from: from.id } });
    return reg;
  }
}
