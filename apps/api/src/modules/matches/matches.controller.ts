import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { autoCommentary, annotate, type ScoringEvent } from '@criccampus/scoring-engine';
import { z } from 'zod';
import { CurrentUser, Public, type AuthUser } from '../../common/auth.decorators';
import { AccessService } from '../../common/access.service';
import { AuditService, NotificationService } from '../../common/audit.service';
import { EventsService } from '../../common/events.service';
import { V } from '../../common/zod.pipe';
import { PrismaService } from '../../prisma/prisma.service';
import { LiveGateway } from './live.gateway';
import { MatchesService } from './matches.service';
import { engineConfig, ScoringService } from './scoring.service';
import type { Prisma } from '../../generated/prisma/client';

const Rules = z.object({
  wideRuns: z.number().int().min(0).max(5).optional(),
  noBallRuns: z.number().int().min(0).max(5).optional(),
  freeHitOnNoBall: z.boolean().optional(),
  maxOversPerBowler: z.number().int().min(1).max(50).nullable().optional(),
  caughtNewBatterOnStrike: z.boolean().optional(),
});
const CreateMatch = z.object({
  institutionId: z.string(),
  teamAId: z.string(),
  teamBId: z.string(),
  scheduledAt: z.coerce.date(),
  venue: z.string().max(150).optional(),
  oversPerInnings: z.number().int().min(1).max(50),
  ballsPerOver: z.number().int().min(4).max(8).optional(),
  playersPerSide: z.number().int().min(2).max(15).optional(),
  matchType: z.string().max(30).optional(),
  visibility: z.enum(['PUBLIC', 'INSTITUTION', 'PRIVATE']).optional(),
  rules: Rules.optional(),
  allowDuplicate: z.boolean().optional(),
});
const UpdateMatch = CreateMatch.omit({ institutionId: true, teamAId: true, teamBId: true, allowDuplicate: true }).partial();
const Squad = z.object({
  players: z
    .array(z.object({ playerId: z.string(), isPlayingXI: z.boolean().default(true), battingPosition: z.number().int().min(1).max(30).optional(), isCaptain: z.boolean().optional(), isWicketkeeper: z.boolean().optional() }))
    .max(30),
});
const Toss = z.object({ winnerTeamId: z.string(), decision: z.enum(['BAT', 'BOWL']) });
const Official = z.object({ userId: z.string(), role: z.enum(['SCORER', 'UMPIRE', 'REFEREE', 'COMMENTATOR']) });
const EventBody = z.object({ event: z.record(z.any()), expectedVersion: z.number().int().optional() });
const EditBody = EventBody.extend({ reason: z.string().min(3).max(300) });
const UndoBody = z.object({ expectedVersion: z.number().int().optional() });
const Commentary = z.object({ text: z.string().min(1).max(280), textBn: z.string().max(280).optional(), ballEventSeq: z.number().int().optional() });
const Share = z.object({ channel: z.enum(['LINK', 'QR', 'IMAGE_CARD', 'WHATSAPP', 'FACEBOOK', 'MESSENGER', 'OTHER']) });

const EVENT_TYPES = ['START_INNINGS', 'DELIVERY', 'NEW_BATTER', 'NEW_OVER', 'CHANGE_BOWLER_MID_OVER', 'RETIRE', 'PENALTY', 'END_INNINGS', 'ABANDON_MATCH'];
function asEvent(raw: Record<string, unknown>): ScoringEvent {
  if (!EVENT_TYPES.includes(String(raw.type))) throw new BadRequestException('Unknown event type');
  // strip client-supplied metadata; the server records who/when
  const { id: _i, createdBy: _c, createdAt: _t, ...rest } = raw;
  return rest as unknown as ScoringEvent;
}

const listSelect = {
  id: true, publicSlug: true, status: true, scheduledAt: true, venue: true, oversPerInnings: true, visibility: true, verificationStatus: true,
  teamAId: true, teamBId: true, teamANameSnapshot: true, teamBNameSnapshot: true, resultText: true, winnerTeamId: true, isDemo: true, matchType: true,
  institution: { select: { id: true, name: true, shortName: true, slug: true } },
  tournament: { select: { id: true, name: true, slug: true } },
  teamA: { select: { logoUrl: true, shortName: true } },
  teamB: { select: { logoUrl: true, shortName: true } },
  innings: { select: { number: true, battingTeamId: true, runs: true, wickets: true, legalBalls: true, target: true }, orderBy: { number: 'asc' as const } },
} satisfies Prisma.MatchSelect;

@ApiTags('matches')
@Controller()
export class MatchesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly matches: MatchesService,
    private readonly scoring: ScoringService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly events: EventsService,
    private readonly live: LiveGateway,
  ) {
    this.live.snapshotProvider = async (matchId) => {
      const m = await this.scoring.loadMatch(matchId);
      const { snapshot } = await this.scoring.scorecard(m);
      return { version: m.eventVersion, status: m.status, snapshot };
    };
  }

  private async perms(user: AuthUser | undefined, m: Parameters<AccessService['canScore']>[1] & { tournamentId: string | null }) {
    const [canManage, canScore, canComment] = await Promise.all([this.access.canManageMatch(user, m), this.access.canScore(user, m), this.access.canComment(user, m)]);
    const canFinalize = this.access.isInstitutionAdmin(user, m.institutionId) || (!!m.tournamentId && (await this.access.canManageTournament(user, m.tournamentId)));
    return { canManage, canScore, canComment, canFinalize };
  }

  // ------------------------------------------------------------ listing & detail

  @Public()
  @Get('matches')
  async list(
    @CurrentUser() user: AuthUser | undefined,
    @Query('status') status?: string,
    @Query('institutionId') institutionId?: string,
    @Query('tournamentId') tournamentId?: string,
    @Query('teamId') teamId?: string,
    @Query('mine') mine?: string,
    @Query('take') take = '40',
  ) {
    const where: Prisma.MatchWhereInput = {};
    if (status) where.status = { in: status.split(',') as never };
    if (institutionId) where.institutionId = institutionId;
    if (tournamentId) where.tournamentId = tournamentId;
    if (teamId) where.OR = [{ teamAId: teamId }, { teamBId: teamId }];
    if (mine === '1') {
      if (!user) return [];
      const adminInst = user.roles.filter((r) => r.role === 'INSTITUTION_ADMIN').map((r) => r.institutionId!).filter(Boolean);
      where.AND = [{ OR: [{ createdById: user.id }, { officials: { some: { userId: user.id } } }, { institutionId: { in: adminInst } }, ...(user.playerId ? [{ squads: { some: { playerId: user.playerId } } }] : [])] }];
    } else {
      where.visibility = 'PUBLIC';
    }
    const order: Prisma.MatchOrderByWithRelationInput = status === 'UPCOMING' ? { scheduledAt: 'asc' } : { scheduledAt: 'desc' };
    return this.prisma.match.findMany({ where, select: listSelect, orderBy: order, take: Math.min(Number(take) || 40, 200) });
  }

  @Public()
  @Get('matches/:id')
  async get(@CurrentUser() user: AuthUser | undefined, @Param('id') id: string) {
    const m = await this.prisma.match.findFirst({
      where: { OR: [{ id }, { publicSlug: id }] },
      include: {
        teamA: { include: { members: { where: { leftAt: null }, include: { player: { select: { id: true, cricketId: true, displayName: true, playingRole: true, photoUrl: true } } } } } },
        teamB: { include: { members: { where: { leftAt: null }, include: { player: { select: { id: true, cricketId: true, displayName: true, playingRole: true, photoUrl: true } } } } } },
        squads: { orderBy: [{ teamId: 'asc' }, { battingPosition: 'asc' }] },
        officials: { include: { user: { select: { id: true, username: true, fullName: true } } } },
        institution: { select: { id: true, name: true, slug: true } },
        tournament: { select: { id: true, name: true, slug: true } },
      },
    });
    if (!m) throw new NotFoundException('Match not found');
    if (!(await this.access.canViewMatch(user, m))) throw new ForbiddenException('This match is private');
    return { ...m, permissions: await this.perms(user, m) };
  }

  @Post('matches')
  create(@CurrentUser() user: AuthUser, @Body(V(CreateMatch)) dto: z.infer<typeof CreateMatch>) {
    return this.matches.create(user, dto);
  }

  private async managed(user: AuthUser, id: string) {
    const m = await this.scoring.loadMatch(id);
    if (!(await this.access.canManageMatch(user, m))) throw new ForbiddenException('You cannot manage this match');
    return m;
  }

  @Patch('matches/:id')
  async update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(UpdateMatch)) dto: z.infer<typeof UpdateMatch>) {
    const m = await this.managed(user, id);
    const structural = dto.oversPerInnings !== undefined || dto.ballsPerOver !== undefined || dto.playersPerSide !== undefined || dto.rules !== undefined;
    if (structural && m.status !== 'UPCOMING') throw new BadRequestException('Match format cannot change after the match starts');
    const data: Prisma.MatchUpdateInput = { ...dto, rules: dto.rules ? (dto.rules as never) : undefined };
    return this.prisma.match.update({ where: { id: m.id }, data });
  }

  @Put('matches/:id/squad/:teamId')
  async squad(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('teamId') teamId: string, @Body(V(Squad)) dto: z.infer<typeof Squad>) {
    const m = await this.scoring.loadMatch(id);
    const canTeam = await this.access.canManageTeam(user, teamId).catch(() => false);
    if (!(await this.access.canManageMatch(user, m)) && !canTeam) throw new ForbiddenException('Only the match organiser or the team captain can pick the squad');
    if (teamId !== m.teamAId && teamId !== m.teamBId) throw new BadRequestException('Team is not in this match');
    if (m.status !== 'UPCOMING') throw new BadRequestException('Squads are locked once the match starts');
    const ids = dto.players.map((p) => p.playerId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('A player is listed more than once');
    const xi = dto.players.filter((p) => p.isPlayingXI);
    if (xi.length > m.playersPerSide) throw new BadRequestException(`Playing XI cannot exceed ${m.playersPerSide} players`);
    if (xi.length < 2) throw new BadRequestException('Select at least 2 playing members');
    if (dto.players.filter((p) => p.isCaptain).length > 1) throw new BadRequestException('Only one captain');
    if (dto.players.filter((p) => p.isWicketkeeper).length > 1) throw new BadRequestException('Only one wicketkeeper');
    const members = await this.prisma.teamMember.findMany({ where: { teamId, leftAt: null, playerId: { in: ids } }, include: { player: true } });
    if (members.length !== ids.length) throw new BadRequestException('All squad players must be current members of the team');
    const other = await this.prisma.matchSquad.findFirst({ where: { matchId: m.id, playerId: { in: ids }, NOT: { teamId } } });
    if (other) throw new BadRequestException('A player cannot be in both teams of the same match');
    if (m.tournamentId) {
      const reg = await this.prisma.tournamentSquadPlayer.findMany({ where: { tournamentId: m.tournamentId, registration: { teamId, status: 'APPROVED' } } });
      const allowed = new Set(reg.map((r) => r.playerId));
      const bad = ids.filter((p) => !allowed.has(p));
      if (bad.length) throw new BadRequestException('Some players are not in the team’s approved tournament squad');
    }
    await this.prisma.$transaction([
      this.prisma.matchSquad.deleteMany({ where: { matchId: m.id, teamId } }),
      this.prisma.matchSquad.createMany({
        data: dto.players.map((p, i) => ({
          matchId: m.id, teamId, playerId: p.playerId, isPlayingXI: p.isPlayingXI, battingPosition: p.battingPosition ?? i + 1,
          isCaptain: !!p.isCaptain, isWicketkeeper: !!p.isWicketkeeper, displayName: members.find((x) => x.playerId === p.playerId)!.player.displayName,
        })),
      }),
    ]);
    await this.audit.log({ actorId: user.id, action: 'MATCH.SQUAD_SET', entityType: 'Match', entityId: m.id, after: { teamId, players: ids } });
    return { ok: true };
  }

  @Post('matches/:id/toss')
  async toss(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(Toss)) dto: z.infer<typeof Toss>) {
    const m = await this.scoring.loadMatch(id);
    await this.scoring.assertCanScore(user, m);
    if (m.status !== 'UPCOMING') throw new BadRequestException('Toss cannot change after the match starts');
    if (dto.winnerTeamId !== m.teamAId && dto.winnerTeamId !== m.teamBId) throw new BadRequestException('Invalid team');
    await this.audit.log({ actorId: user.id, action: 'MATCH.TOSS', entityType: 'Match', entityId: m.id, after: dto });
    return this.prisma.match.update({ where: { id: m.id }, data: { tossWinnerTeamId: dto.winnerTeamId, tossDecision: dto.decision } });
  }

  @Post('matches/:id/officials')
  async addOfficial(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(Official)) dto: z.infer<typeof Official>) {
    const m = await this.managed(user, id);
    const u = await this.prisma.user.findUnique({ where: { id: dto.userId } });
    if (!u) throw new NotFoundException('User not found');
    const o = await this.prisma.matchOfficial.upsert({ where: { matchId_userId_role: { matchId: m.id, userId: dto.userId, role: dto.role } }, create: { matchId: m.id, ...dto }, update: {} });
    await this.notify.notify([dto.userId], { type: 'OFFICIAL', title: `Assigned as ${dto.role.toLowerCase()}`, body: `${m.teamANameSnapshot} vs ${m.teamBNameSnapshot}`, link: dto.role === 'SCORER' ? `/matches/${m.id}/score` : `/match/live/${m.publicSlug}` });
    await this.audit.log({ actorId: user.id, action: 'MATCH.OFFICIAL_ADDED', entityType: 'Match', entityId: m.id, after: dto });
    return o;
  }

  @Delete('matches/:id/officials/:officialId')
  async removeOfficial(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('officialId') officialId: string) {
    const m = await this.managed(user, id);
    await this.prisma.matchOfficial.deleteMany({ where: { id: officialId, matchId: m.id } });
    return { ok: true };
  }

  @Post('matches/:id/cancel')
  async cancel(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const m = await this.managed(user, id);
    if (m.status !== 'UPCOMING') throw new BadRequestException('Only upcoming matches can be cancelled; abandon a live match instead');
    await this.audit.log({ actorId: user.id, action: 'MATCH.CANCELLED', entityType: 'Match', entityId: m.id });
    return this.prisma.match.update({ where: { id: m.id }, data: { status: 'CANCELLED' } });
  }

  // ------------------------------------------------------------ scoring

  @Get('matches/:id/scoring')
  async scoringState(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const m = await this.scoring.loadMatch(id);
    await this.scoring.assertCanScore(user, m);
    const events = await this.scoring.events(m.id);
    const { annotations } = annotate(engineConfig(m), events);
    const { state, cards, snapshot } = await this.scoring.scorecard(m);
    const name = this.scoring.names(m);
    const inn = state.innings[state.innings.length - 1];
    const squadOf = (teamId: string) => m.squads.filter((s) => s.teamId === teamId && s.isPlayingXI).sort((a, b) => (a.battingPosition ?? 99) - (b.battingPosition ?? 99)).map((s) => ({ playerId: s.playerId, name: s.displayName }));
    const keeper = (teamId: string) => m.squads.find((s) => s.teamId === teamId && (s as unknown as { isWicketkeeper: boolean }).isWicketkeeper)?.playerId ?? null;
    return {
      match: { id: m.id, publicSlug: m.publicSlug, status: m.status, verificationStatus: m.verificationStatus, teamAId: m.teamAId, teamBId: m.teamBId, teamA: m.teamANameSnapshot, teamB: m.teamBNameSnapshot, tossWinnerTeamId: m.tossWinnerTeamId, tossDecision: m.tossDecision, oversPerInnings: m.oversPerInnings, ballsPerOver: m.ballsPerOver, tournamentId: m.tournamentId },
      version: m.eventVersion,
      engineStatus: state.status,
      snapshot,
      cards,
      squads: { [m.teamAId]: squadOf(m.teamAId), [m.teamBId]: squadOf(m.teamBId) },
      keepers: { [m.teamAId]: keeper(m.teamAId), [m.teamBId]: keeper(m.teamBId) },
      current: inn
        ? {
            inningsNumber: inn.number, battingTeamId: inn.battingTeamId, bowlingTeamId: inn.bowlingTeamId, strikerId: inn.strikerId, nonStrikerId: inn.nonStrikerId,
            bowlerId: inn.bowlerId, lastOverBowlerId: inn.lastOverBowlerId, pendingNewBatter: inn.pendingNewBatter, pendingNewOver: inn.pendingNewOver, freeHit: inn.freeHit,
            status: inn.status, battedIds: inn.battingOrder, outIds: inn.battingOrder.filter((b) => inn.batters[b].status === 'OUT'), retiredHurtIds: inn.battingOrder.filter((b) => inn.batters[b].status === 'RETIRED_HURT'),
            bowlerOvers: Object.fromEntries(Object.values(inn.bowlers).map((b) => [b.playerId, b.legalBalls])),
          }
        : null,
      events: events.map((e, i) => ({ seq: i, event: e, label: annotations[i].label, over: annotations[i].overNumber, ball: annotations[i].ballInOver, innings: annotations[i].inningsNumber, text: autoCommentary(annotations[i], name)?.en ?? e.type.replace(/_/g, ' ').toLowerCase() })),
    };
  }

  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post('matches/:id/events')
  append(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(EventBody)) dto: z.infer<typeof EventBody>) {
    return this.scoring.append(user, id, asEvent(dto.event), dto.expectedVersion);
  }

  @Post('matches/:id/undo')
  undo(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(UndoBody)) dto: z.infer<typeof UndoBody>) {
    return this.scoring.undo(user, id, dto.expectedVersion);
  }

  @Put('matches/:id/events/:seq')
  edit(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('seq') seq: string, @Body(V(EditBody)) dto: z.infer<typeof EditBody>) {
    return this.scoring.edit(user, id, Number(seq), asEvent(dto.event), dto.reason, dto.expectedVersion);
  }

  @Get('matches/:id/history')
  async history(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const m = await this.scoring.loadMatch(id);
    await this.scoring.assertCanScore(user, m);
    const [audit, corrections] = await Promise.all([
      this.prisma.auditLog.findMany({ where: { entityType: 'Match', entityId: m.id }, orderBy: { createdAt: 'desc' }, take: 300, include: { actor: { select: { username: true, fullName: true } } } }),
      this.prisma.scoreCorrection.findMany({ where: { matchId: m.id }, orderBy: { createdAt: 'desc' }, include: { requestedBy: { select: { username: true } }, reviewedBy: { select: { username: true } } } }),
    ]);
    return { audit, corrections };
  }

  // ------------------------------------------------------------ verification pipeline

  @Post('matches/:id/submit')
  async submit(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const m = await this.scoring.loadMatch(id);
    await this.scoring.assertCanScore(user, m);
    if (!['COMPLETED', 'ABANDONED'].includes(m.status)) throw new BadRequestException('Only completed or abandoned matches can be submitted');
    if (m.verificationStatus !== 'UNVERIFIED' && m.verificationStatus !== 'DISPUTED') throw new BadRequestException(`Match is already ${m.verificationStatus.toLowerCase()}`);
    await this.audit.log({ actorId: user.id, action: 'MATCH.SUBMITTED', entityType: 'Match', entityId: m.id });
    const approvers = await this.prisma.userRole.findMany({ where: { role: 'INSTITUTION_ADMIN', institutionId: m.institutionId } });
    await this.notify.notify(approvers.map((a) => a.userId), { type: 'MATCH_SUBMITTED', title: 'Match awaiting verification', body: `${m.teamANameSnapshot} vs ${m.teamBNameSnapshot}`, link: `/matches/${m.id}/setup` });
    return this.prisma.match.update({ where: { id: m.id }, data: { verificationStatus: 'SUBMITTED' } });
  }

  @Post('matches/:id/finalize')
  async finalize(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const m = await this.scoring.loadMatch(id);
    const p = await this.perms(user, m);
    if (!p.canFinalize) throw new ForbiddenException('Only institution admins, tournament organisers or super admins can finalize results');
    if (!['COMPLETED', 'ABANDONED'].includes(m.status)) throw new BadRequestException('Match is not finished');
    if (m.verificationStatus === 'FINALIZED') return m;
    const pending = await this.prisma.scoreCorrection.count({ where: { matchId: m.id, status: 'PENDING' } });
    if (pending) throw new BadRequestException('Resolve pending score corrections first');
    const updated = await this.prisma.match.update({ where: { id: m.id }, data: { verificationStatus: 'FINALIZED', finalizedAt: new Date(), finalizedById: user.id } });
    await this.audit.log({ actorId: user.id, action: 'MATCH.FINALIZED', entityType: 'Match', entityId: m.id, after: { result: m.resultText } });
    await this.events.emit({ type: 'match.finalized', matchId: m.id, actorId: user.id });
    return updated;
  }

  @Post('matches/:id/reopen')
  async reopen(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: { reason?: string }) {
    const m = await this.scoring.loadMatch(id);
    const p = await this.perms(user, m);
    if (!p.canFinalize) throw new ForbiddenException();
    if (m.verificationStatus !== 'FINALIZED' && m.verificationStatus !== 'SUBMITTED') throw new BadRequestException('Match is not finalized');
    const wasFinal = m.verificationStatus === 'FINALIZED';
    await this.prisma.match.update({ where: { id: m.id }, data: { verificationStatus: 'DISPUTED', finalizedAt: null } });
    await this.audit.log({ actorId: user.id, action: 'MATCH.REOPENED', entityType: 'Match', entityId: m.id, after: { reason: body?.reason } });
    if (wasFinal) await this.events.emit({ type: 'match.unfinalized', matchId: m.id, actorId: user.id });
    return { ok: true };
  }

  @Get('corrections')
  async corrections(@CurrentUser() user: AuthUser, @Query('status') status = 'PENDING') {
    const where: Prisma.ScoreCorrectionWhereInput = { status: status as never };
    if (!this.access.isSuper(user)) {
      const inst = user.roles.filter((r) => r.role === 'INSTITUTION_ADMIN').map((r) => r.institutionId!);
      const tours = await this.prisma.tournament.findMany({ where: { organizerId: user.id }, select: { id: true } });
      where.match = { OR: [{ institutionId: { in: inst } }, { tournamentId: { in: tours.map((t) => t.id) } }] };
    }
    return this.prisma.scoreCorrection.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { match: { select: { id: true, publicSlug: true, teamANameSnapshot: true, teamBNameSnapshot: true, verificationStatus: true } }, requestedBy: { select: { username: true, fullName: true } } },
    });
  }

  @Post('corrections/:id/approve')
  async approveCorrection(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const m = await this.scoring.applyCorrection(user, id);
    if (m.verificationStatus === 'FINALIZED') await this.events.emit({ type: 'match.corrected', matchId: m.id, actorId: user.id });
    return { ok: true };
  }

  @Post('corrections/:id/reject')
  async rejectCorrection(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const c = await this.prisma.scoreCorrection.findUnique({ where: { id }, include: { match: true } });
    if (!c || c.status !== 'PENDING') throw new NotFoundException();
    const ok = this.access.isInstitutionAdmin(user, c.match.institutionId) || (c.match.tournamentId && (await this.access.canManageTournament(user, c.match.tournamentId)));
    if (!ok) throw new ForbiddenException();
    await this.prisma.scoreCorrection.update({ where: { id }, data: { status: 'REJECTED', reviewedById: user.id, reviewedAt: new Date() } });
    await this.notify.notify([c.requestedById], { type: 'CORRECTION', title: 'Correction rejected', body: c.reason, link: `/match/live/${c.match.publicSlug}` });
    return { ok: true };
  }

  // ------------------------------------------------------------ commentary & public spectator API

  @Post('matches/:id/commentary')
  async comment(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(V(Commentary)) dto: z.infer<typeof Commentary>) {
    const m = await this.scoring.loadMatch(id);
    if (!(await this.access.canComment(user, m))) throw new ForbiddenException('Only scorers or commentators can post commentary');
    let ballEventId: string | undefined;
    const seq = dto.ballEventSeq ?? (await this.prisma.ballEvent.findFirst({ where: { matchId: m.id, type: 'DELIVERY' }, orderBy: { seq: 'desc' } }))?.seq;
    if (seq !== undefined) ballEventId = (await this.prisma.ballEvent.findUnique({ where: { matchId_seq: { matchId: m.id, seq } } }))?.id;
    const c = await this.prisma.matchCommentary.create({ data: { matchId: m.id, text: dto.text, textBn: dto.textBn, authorId: user.id, ballEventId }, include: { ballEvent: { select: { seq: true, overNumber: true, ballInOver: true } } } });
    this.live.emitCommentary(m.id, { id: c.id, text: c.text, textBn: c.textBn, createdAt: c.createdAt, ball: c.ballEvent });
    return c;
  }

  private async publicMatch(user: AuthUser | undefined, slug: string) {
    const m = await this.scoring.loadMatch(slug);
    if (!(await this.access.canViewMatch(user, m))) throw new ForbiddenException('This match is private');
    return m;
  }

  @Public()
  @Get('public/matches/:slug')
  async spectator(@CurrentUser() user: AuthUser | undefined, @Param('slug') slug: string) {
    const m = await this.publicMatch(user, slug);
    const { cards, snapshot } = await this.scoring.scorecard(m);
    const meta = await this.prisma.match.findUnique({
      where: { id: m.id },
      include: {
        teamA: { select: { id: true, name: true, shortName: true, logoUrl: true } },
        teamB: { select: { id: true, name: true, shortName: true, logoUrl: true } },
        institution: { select: { name: true, slug: true } },
        tournament: { select: { name: true, slug: true } },
        squads: { include: { player: { select: { cricketId: true, isPublic: true } } } },
      },
    });
    const squads = meta!.squads.map((s) => ({ teamId: s.teamId, playerId: s.playerId, name: s.displayName, isPlayingXI: s.isPlayingXI, isCaptain: s.isCaptain, isWicketkeeper: s.isWicketkeeper, cricketId: s.player.isPublic ? s.player.cricketId : null }));
    const permissions = user ? await this.perms(user, m) : { canManage: false, canScore: false, canComment: false, canFinalize: false };
    return {
      match: {
        id: m.id, publicSlug: m.publicSlug, status: m.status, verificationStatus: m.verificationStatus, scheduledAt: m.scheduledAt, venue: m.venue, oversPerInnings: m.oversPerInnings,
        tossWinnerTeamId: m.tossWinnerTeamId, tossDecision: m.tossDecision, resultText: m.resultText, isDemo: m.isDemo, matchType: m.matchType,
        teamA: { ...meta!.teamA, name: m.teamANameSnapshot }, teamB: { ...meta!.teamB, name: m.teamBNameSnapshot }, institution: meta!.institution, tournament: meta!.tournament,
      },
      version: m.eventVersion,
      snapshot,
      cards,
      squads,
      permissions,
    };
  }

  @Public()
  @Get('public/matches/:slug/snapshot')
  async snapshot(@CurrentUser() user: AuthUser | undefined, @Param('slug') slug: string, @Query('v') v?: string) {
    const m = await this.publicMatch(user, slug);
    if (v !== undefined && Number(v) === m.eventVersion) return { unchanged: true, version: m.eventVersion };
    const { snapshot } = await this.scoring.scorecard(m);
    return { version: m.eventVersion, status: m.status, snapshot };
  }

  @Public()
  @Get('public/matches/:slug/commentary')
  async feed(@CurrentUser() user: AuthUser | undefined, @Param('slug') slug: string) {
    const m = await this.publicMatch(user, slug);
    const events = await this.scoring.events(m.id);
    const { annotations } = annotate(engineConfig(m), events);
    const name = this.scoring.names(m);
    const auto = annotations
      .filter((a) => a.type === 'DELIVERY')
      .slice(-120)
      .map((a) => ({ kind: 'BALL' as const, seq: a.index, innings: a.inningsNumber, over: a.overNumber, ball: a.ballInOver, label: a.label, wicket: !!a.wicketType, boundary: !!a.isBoundary, ...autoCommentary(a, name)! }));
    const manual = await this.prisma.matchCommentary.findMany({ where: { matchId: m.id }, orderBy: { createdAt: 'desc' }, take: 100, include: { ballEvent: { select: { seq: true } }, author: { select: { username: true } } } });
    return {
      balls: auto.reverse(),
      notes: manual.map((c) => ({ kind: 'NOTE' as const, id: c.id, seq: c.ballEvent?.seq ?? null, text: c.text, textBn: c.textBn, author: c.author.username, createdAt: c.createdAt })),
    };
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('public/matches/:slug/share')
  async share(@CurrentUser() user: AuthUser | undefined, @Param('slug') slug: string, @Body(V(Share)) dto: z.infer<typeof Share>) {
    const m = await this.publicMatch(user, slug);
    await this.prisma.matchShare.create({ data: { matchId: m.id, channel: dto.channel, createdById: user?.id } });
    return { ok: true };
  }
}
