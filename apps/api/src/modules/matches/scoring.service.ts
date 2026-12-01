import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { annotate, autoCommentary, ScoringError, type MatchConfig, type MatchState, type ScoringEvent } from '@criccampus/scoring-engine';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService, NotificationService } from '../../common/audit.service';
import { AccessService } from '../../common/access.service';
import type { AuthUser } from '../../common/auth.decorators';
import { LiveGateway } from './live.gateway';
import { inningsCard, liveSnapshot } from './scorecard';
import type { Match } from '../../generated/prisma/client';

type MatchWithSquads = Match & { squads: { playerId: string; teamId: string; displayName: string; isPlayingXI: boolean; battingPosition: number | null }[] };

const STATUS_MAP = { NOT_STARTED: 'UPCOMING', LIVE: 'LIVE', INNINGS_BREAK: 'INNINGS_BREAK', COMPLETED: 'COMPLETED', ABANDONED: 'ABANDONED' } as const;

export function engineConfig(m: MatchWithSquads): MatchConfig {
  const rules = (m.rules ?? {}) as Record<string, unknown>;
  const xi = (teamId: string) =>
    m.squads
      .filter((s) => s.teamId === teamId && s.isPlayingXI)
      .sort((a, b) => (a.battingPosition ?? 99) - (b.battingPosition ?? 99))
      .map((s) => s.playerId);
  const a = xi(m.teamAId);
  const b = xi(m.teamBId);
  return {
    oversPerInnings: m.oversPerInnings,
    ballsPerOver: m.ballsPerOver,
    playersPerSide: m.playersPerSide,
    wideRuns: typeof rules.wideRuns === 'number' ? rules.wideRuns : 1,
    noBallRuns: typeof rules.noBallRuns === 'number' ? rules.noBallRuns : 1,
    freeHitOnNoBall: typeof rules.freeHitOnNoBall === 'boolean' ? rules.freeHitOnNoBall : true,
    maxOversPerBowler: typeof rules.maxOversPerBowler === 'number' ? rules.maxOversPerBowler : null,
    caughtNewBatterOnStrike: typeof rules.caughtNewBatterOnStrike === 'boolean' ? rules.caughtNewBatterOnStrike : true,
    teams: [
      { id: m.teamAId, name: m.teamANameSnapshot, players: a.length >= 2 ? a : undefined },
      { id: m.teamBId, name: m.teamBNameSnapshot, players: b.length >= 2 ? b : undefined },
    ],
  };
}

@Injectable()
export class ScoringService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly live: LiveGateway,
  ) {}

  async loadMatch(idOrSlug: string, db: Tx | PrismaService = this.prisma): Promise<MatchWithSquads> {
    const m = await db.match.findFirst({ where: { OR: [{ id: idOrSlug }, { publicSlug: idOrSlug }] }, include: { squads: true } });
    if (!m) throw new NotFoundException('Match not found');
    return m;
  }

  async events(matchId: string, db: Tx | PrismaService = this.prisma): Promise<ScoringEvent[]> {
    const rows = await db.ballEvent.findMany({ where: { matchId }, orderBy: { seq: 'asc' }, select: { payload: true } });
    return rows.map((r) => r.payload as unknown as ScoringEvent);
  }

  async state(m: MatchWithSquads): Promise<{ state: MatchState; events: ScoringEvent[] }> {
    const events = await this.events(m.id);
    const { state } = annotate(engineConfig(m), events);
    return { state, events };
  }

  names(m: MatchWithSquads) {
    const map = new Map(m.squads.map((s) => [s.playerId, s.displayName]));
    return (id: string | null | undefined) => (id ? map.get(id) ?? 'Unknown' : '');
  }

  teamName(m: Match) {
    return (id: string) => (id === m.teamAId ? m.teamANameSnapshot : m.teamBNameSnapshot);
  }

  private assertScorable(m: Match) {
    if (m.status === 'CANCELLED') throw new BadRequestException('Match is cancelled');
    if (m.verificationStatus === 'FINALIZED') throw new ForbiddenException('Match is finalized — submit a score correction for approval instead');
    if (m.verificationStatus === 'SUBMITTED') throw new ForbiddenException('Match has been submitted for verification — submit a score correction instead');
  }

  private toHttp(e: unknown): never {
    if (e instanceof ScoringError) throw new UnprocessableEntityException({ message: e.message, code: e.code, eventIndex: e.eventIndex });
    throw e;
  }

  /**
   * Core write path: lock match row → optimistic version check → replay & validate →
   * persist event(s) → rebuild projections → bump version → audit. Then broadcast.
   */
  private async commit(
    user: AuthUser,
    matchId: string,
    expectedVersion: number | undefined,
    mutate: (events: ScoringEvent[]) => { events: ScoringEvent[]; changedFrom: number; action: string; before?: unknown; after?: unknown },
    opts: { skipScorableCheck?: boolean } = {},
  ) {
    const result = await this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Match" WHERE id = ${matchId} FOR UPDATE`;
        const m = await this.loadMatch(matchId, tx);
        if (!opts.skipScorableCheck) this.assertScorable(m);
        if (expectedVersion !== undefined && expectedVersion !== m.eventVersion) {
          throw new ConflictException({ message: 'Score was updated by someone else. Refresh and try again.', currentVersion: m.eventVersion });
        }
        const current = await this.events(m.id, tx);
        const change = mutate(current);
        let annotated;
        try {
          annotated = annotate(engineConfig(m), change.events);
        } catch (e) {
          this.toHttp(e);
        }
        const { state, annotations } = annotated!;
        // persist event log from the first changed index
        await tx.ballEvent.deleteMany({ where: { matchId: m.id, seq: { gte: change.changedFrom } } });
        const rows = change.events.slice(change.changedFrom).map((ev, k) => {
          const i = change.changedFrom + k;
          const a = annotations[i];
          return {
            matchId: m.id, seq: i, type: ev.type, payload: ev as never, createdById: user.id,
            inningsNumber: a.inningsNumber, overNumber: a.overNumber, ballInOver: a.ballInOver, ballType: a.ballType,
            strikerId: a.strikerId, nonStrikerId: a.nonStrikerId, bowlerId: a.bowlerId, batRuns: a.batRuns, extraRuns: a.extraRuns,
            totalRuns: a.totalRuns, isBoundary: a.isBoundary, wicketType: a.wicketType as never, playerOutId: a.playerOutId,
          };
        });
        if (rows.length) await tx.ballEvent.createMany({ data: rows });
        await this.rebuildProjections(tx, m, state);
        const r = state.result;
        const updated = await tx.match.update({
          where: { id: m.id },
          data: {
            eventVersion: { increment: 1 },
            status: STATUS_MAP[state.status],
            resultType: r ? r.type : null,
            winnerTeamId: r && r.type === 'WIN' ? r.winnerTeamId : null,
            winMarginType: r && r.type === 'WIN' ? r.by : null,
            winMargin: r && r.type === 'WIN' ? r.margin : null,
            resultText: r?.text ?? null,
          },
        });
        await this.audit.log({ actorId: user.id, action: change.action, entityType: 'Match', entityId: m.id, before: change.before, after: { ...(change.after as object), version: updated.eventVersion } }, tx);
        return { m: { ...m, ...updated, squads: m.squads }, state, annotations, events: change.events };
      },
      { timeout: 20_000 },
    );
    await this.broadcast(result.m, result.state, result.annotations[result.annotations.length - 1]);
    if (result.state.status === 'COMPLETED' && result.m.tournamentId && result.m.verificationStatus === 'UNVERIFIED') {
      await this.prisma.match.update({ where: { id: result.m.id }, data: { verificationStatus: 'SUBMITTED' } }).catch(() => undefined);
    }
    if (result.state.status === 'COMPLETED') {
      const users = await this.prisma.player.findMany({ where: { squads: { some: { matchId: result.m.id } }, userId: { not: null } }, select: { userId: true } });
      await this.notify.notify(users.map((u) => u.userId), { type: 'MATCH_RESULT', title: 'Match result', body: result.state.result?.text ?? 'Match completed', link: `/match/live/${result.m.publicSlug}` });
    }
    return { version: result.m.eventVersion, status: result.m.status, eventCount: result.events.length };
  }

  async rebuildProjections(tx: Tx, m: Match, state: MatchState) {
    await tx.matchInnings.deleteMany({ where: { matchId: m.id } });
    for (const inn of state.innings) {
      const row = await tx.matchInnings.create({
        data: {
          matchId: m.id, number: inn.number, battingTeamId: inn.battingTeamId, bowlingTeamId: inn.bowlingTeamId,
          runs: inn.runs, wickets: inn.wickets, legalBalls: inn.legalBalls, wides: inn.extras.wides, noBalls: inn.extras.noBalls,
          byes: inn.extras.byes, legByes: inn.extras.legByes, penalties: inn.extras.penalties, target: inn.target,
          endReason: inn.endReason, isComplete: inn.status === 'COMPLETED',
        },
      });
      await tx.battingInnings.createMany({
        data: inn.battingOrder.map((id) => {
          const b = inn.batters[id];
          const d = b.dismissal;
          return {
            inningsId: row.id, playerId: id, position: b.order, runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes, dots: b.dots,
            isOut: b.status === 'OUT', retiredHurt: b.status === 'RETIRED_HURT', dismissalType: (d?.type ?? null) as never,
            dismissedById: d?.bowlerId ?? null, fielderId: d?.fielderIds[0] ?? null,
          };
        }),
      });
      await tx.bowlingInnings.createMany({
        data: inn.bowlingOrder.map((id) => {
          const b = inn.bowlers[id];
          return { inningsId: row.id, playerId: id, legalBalls: b.legalBalls, runs: b.runs, wickets: b.wickets, maidens: b.maidens, wides: b.wides, noBalls: b.noBalls, dots: b.dots, foursConceded: b.foursConceded, sixesConceded: b.sixesConceded };
        }),
      });
      await tx.fieldingInnings.createMany({ data: Object.values(inn.fielding).map((f) => ({ inningsId: row.id, playerId: f.playerId, catches: f.catches, runOuts: f.runOuts, stumpings: f.stumpings })) });
      await tx.partnership.createMany({ data: inn.partnerships.map((p) => ({ inningsId: row.id, forWicket: p.forWicket, batter1Id: p.batter1Id, batter2Id: p.batter2Id, runs: p.runs, balls: p.balls, batter1Runs: p.batter1Runs, batter2Runs: p.batter2Runs })) });
      await tx.fallOfWicket.createMany({ data: inn.fallOfWickets.map((f) => ({ inningsId: row.id, wicketNumber: f.wicketNumber, runs: f.runs, legalBalls: f.legalBalls, playerOutId: f.playerOutId })) });
    }
  }

  async broadcast(m: MatchWithSquads, state: MatchState, last?: ReturnType<typeof annotate>['annotations'][number]) {
    const name = this.names(m);
    const snapshot = liveSnapshot(state, name, this.teamName(m));
    const commentary = last ? autoCommentary(last, name) : null;
    this.live.emitUpdate(m.id, { version: m.eventVersion, status: m.status, snapshot, lastBall: last ? { label: last.label, index: last.index, commentary } : null });
  }

  async assertCanScore(user: AuthUser, m: Match) {
    if (!(await this.access.canScore(user, m))) throw new ForbiddenException('Only assigned scorers can operate the scoring interface');
  }

  async append(user: AuthUser, idOrSlug: string, event: ScoringEvent, expectedVersion?: number) {
    const m = await this.loadMatch(idOrSlug);
    await this.assertCanScore(user, m);
    if (event.type === 'START_INNINGS' && !m.tossWinnerTeamId) throw new BadRequestException('Record the toss before starting the match');
    if (event.type === 'START_INNINGS') {
      const xiA = m.squads.filter((s) => s.teamId === m.teamAId && s.isPlayingXI).length;
      const xiB = m.squads.filter((s) => s.teamId === m.teamBId && s.isPlayingXI).length;
      if (xiA < 2 || xiB < 2) throw new BadRequestException('Select the playing XI for both teams first');
    }
    return this.commit(user, m.id, expectedVersion, (evs) => ({ events: [...evs, event], changedFrom: evs.length, action: 'SCORE.EVENT_APPENDED', after: { seq: evs.length, event } }));
  }

  async undo(user: AuthUser, idOrSlug: string, expectedVersion?: number) {
    const m = await this.loadMatch(idOrSlug);
    await this.assertCanScore(user, m);
    return this.commit(user, m.id, expectedVersion, (evs) => {
      if (!evs.length) throw new BadRequestException('Nothing to undo');
      return { events: evs.slice(0, -1), changedFrom: evs.length - 1, action: 'SCORE.UNDO', before: { seq: evs.length - 1, event: evs[evs.length - 1] } };
    });
  }

  /** Edit a past event. Live/unsubmitted: scorer applies directly. Finalized/submitted: needs approval. */
  async edit(user: AuthUser, idOrSlug: string, seq: number, event: ScoringEvent, reason: string, expectedVersion?: number) {
    const m = await this.loadMatch(idOrSlug);
    await this.assertCanScore(user, m);
    const evs = await this.events(m.id);
    if (seq < 0 || seq >= evs.length) throw new BadRequestException('Event not found');
    // validate first so reviewers never see impossible corrections
    try {
      const copy = evs.slice();
      copy[seq] = event;
      annotate(engineConfig(m), copy);
    } catch (e) {
      this.toHttp(e);
    }
    if (m.verificationStatus === 'FINALIZED' || m.verificationStatus === 'SUBMITTED') {
      const c = await this.prisma.scoreCorrection.create({ data: { matchId: m.id, seq, action: 'EDIT', oldPayload: evs[seq] as never, newPayload: event as never, reason, requestedById: user.id } });
      const approvers = await this.prisma.userRole.findMany({ where: { OR: [{ role: 'SUPER_ADMIN' }, { role: 'INSTITUTION_ADMIN', institutionId: m.institutionId }] } });
      await this.notify.notify(approvers.map((a) => a.userId), { type: 'CORRECTION', title: 'Score correction awaiting approval', body: `${m.teamANameSnapshot} vs ${m.teamBNameSnapshot}: ${reason}`, link: '/admin/corrections' });
      return { pendingApproval: true, correctionId: c.id };
    }
    const res = await this.commit(user, m.id, expectedVersion, (cur) => {
      const next = cur.slice();
      const before = next[seq];
      next[seq] = event;
      return { events: next, changedFrom: seq, action: 'SCORE.EVENT_EDITED', before: { seq, event: before }, after: { seq, event, reason } };
    });
    await this.prisma.scoreCorrection.create({ data: { matchId: m.id, seq, action: 'EDIT', oldPayload: evs[seq] as never, newPayload: event as never, reason, status: 'APPLIED', requestedById: user.id, reviewedById: user.id, reviewedAt: new Date() } });
    return { ...res, pendingApproval: false };
  }

  /** Apply an approved correction to a submitted/finalized match. Caller handles stats recalculation. */
  async applyCorrection(reviewer: AuthUser, correctionId: string) {
    const c = await this.prisma.scoreCorrection.findUnique({ where: { id: correctionId }, include: { match: true } });
    if (!c || c.status !== 'PENDING') throw new NotFoundException('Pending correction not found');
    const m = c.match;
    const allowed = this.access.isInstitutionAdmin(reviewer, m.institutionId) || (m.tournamentId && (await this.access.canManageTournament(reviewer, m.tournamentId)));
    if (!allowed) throw new ForbiddenException('Only institution admins, the tournament organizer or super admins can approve corrections');
    if (c.requestedById === reviewer.id && !this.access.isSuper(reviewer)) throw new ForbiddenException('A different person must approve your own correction');
    await this.commit(
      reviewer,
      m.id,
      undefined,
      (cur) => {
        if (JSON.stringify(cur[c.seq]) !== JSON.stringify(c.oldPayload)) throw new ConflictException('The event changed since this correction was requested');
        const next = cur.slice();
        next[c.seq] = c.newPayload as unknown as ScoringEvent;
        return { events: next, changedFrom: c.seq, action: 'SCORE.CORRECTION_APPLIED', before: { seq: c.seq, event: c.oldPayload }, after: { seq: c.seq, event: c.newPayload, correctionId: c.id } };
      },
      { skipScorableCheck: true },
    );
    await this.prisma.scoreCorrection.update({ where: { id: c.id }, data: { status: 'APPLIED', reviewedById: reviewer.id, reviewedAt: new Date() } });
    await this.notify.notify([c.requestedById], { type: 'CORRECTION', title: 'Correction approved', body: 'Your score correction was applied', link: `/match/live/${m.publicSlug}` });
    return m;
  }

  async scorecard(m: MatchWithSquads) {
    const { state } = await this.state(m);
    const name = this.names(m);
    const tn = this.teamName(m);
    const cards = state.innings.map((inn) => {
      const card = inningsCard(inn, name, tn, state.config.ballsPerOver);
      const batted = new Set(inn.battingOrder);
      card.yetToBat = m.squads
        .filter((s) => s.teamId === inn.battingTeamId && s.isPlayingXI && !batted.has(s.playerId))
        .sort((a, b) => (a.battingPosition ?? 99) - (b.battingPosition ?? 99))
        .map((s) => ({ playerId: s.playerId, name: s.displayName }));
      return card;
    });
    return { state, cards, snapshot: liveSnapshot(state, name, tn) };
  }
}
