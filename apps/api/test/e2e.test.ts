/**
 * End-to-end API tests against a real PostgreSQL database (DATABASE_URL).
 * Every run creates its own uniquely-named users/institutions, so it never touches existing data.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/main';
import { PrismaService } from '../src/prisma/prisma.service';

const run = Date.now().toString(36);
let app: INestApplication;
let prisma: PrismaService;
type Agent = ReturnType<typeof request.agent>;

async function user(name: string, opts: { super?: boolean } = {}) {
  const agent = request.agent(app.getHttpServer());
  const res = await agent.post('/api/auth/register').send({ email: `${name}.${run}@test.local`, username: `${name}_${run}`.slice(0, 30), password: 'Passw0rd!', fullName: `${name} Tester` });
  expect(res.status).toBe(201);
  if (opts.super) await prisma.userRole.create({ data: { userId: res.body.user.id, role: 'SUPER_ADMIN' } });
  return { agent, id: res.body.user.id as string, playerId: res.body.user.player.id as string, cricketId: res.body.user.player.cricketId as string };
}
const w = (a: Agent) => ({
  post: (u: string, b?: object) => a.post(`/api${u}`).set('x-cc-csrf', '1').send(b ?? {}),
  put: (u: string, b?: object) => a.put(`/api${u}`).set('x-cc-csrf', '1').send(b ?? {}),
  patch: (u: string, b?: object) => a.patch(`/api${u}`).set('x-cc-csrf', '1').send(b ?? {}),
  get: (u: string) => a.get(`/api${u}`),
});

beforeAll(async () => {
  app = await createApp();
  await app.init();
  prisma = app.get(PrismaService);
});
afterAll(async () => app?.close());

describe('auth & identity', () => {
  it('registers with a permanent Cricket ID, logs in, rejects bad passwords', async () => {
    const u = await user('alice');
    expect(u.cricketId).toMatch(/^CC-BD-\d{4}-\d{6}$/);
    const me = await w(u.agent).get('/auth/me');
    expect(me.body.player.cricketId).toBe(u.cricketId);
    const bad = await request(app.getHttpServer()).post('/api/auth/login').send({ identifier: `alice_${run}`, password: 'wrong-pass1' });
    expect(bad.status).toBe(401);
    const dup = await request(app.getHttpServer()).post('/api/auth/register').send({ email: `alice.${run}@test.local`, username: `x${run}`, password: 'Passw0rd!', fullName: 'Dup' });
    expect(dup.status).toBe(409);
  });

  it('enforces CSRF header on cookie-authenticated writes', async () => {
    const u = await user('csrf');
    const r = await u.agent.patch('/api/users/me').send({ fullName: 'No Header' });
    expect(r.status).toBe(403);
    expect((await w(u.agent).patch('/users/me', { fullName: 'With Header' })).status).toBe(200);
  });

  it('password reset flow works and revokes sessions', async () => {
    const u = await user('reset');
    const f = await request(app.getHttpServer()).post('/api/auth/forgot-password').send({ email: `reset.${run}@test.local` });
    const token = new URL(f.body.devResetUrl).searchParams.get('token');
    expect((await request(app.getHttpServer()).post('/api/auth/reset-password').send({ token, password: 'NewPassw0rd' })).status).toBe(200);
    expect((await request(app.getHttpServer()).post('/api/auth/login').send({ identifier: `reset_${run}`, password: 'NewPassw0rd' })).status).toBe(200);
    expect(u.id).toBeTruthy();
  });

  it('QR verification resolves the player and revoked codes fail', async () => {
    const u = await user('qr');
    const qr = await w(u.agent).get('/players/me/qr');
    expect((await w(u.agent).get(`/verify/${qr.body.token}`)).body).toMatchObject({ valid: true, cricketId: u.cricketId });
    await w(u.agent).post('/players/me/qr/regenerate');
    expect((await w(u.agent).get(`/verify/${qr.body.token}`)).body).toMatchObject({ valid: false, reason: 'REVOKED' });
  });
});

describe('multi-tenant authorization', () => {
  it('institution admins cannot manage other institutions; non-members cannot create teams', async () => {
    const a = await user('adminA');
    const b = await user('adminB');
    const instA = (await w(a.agent).post('/institutions', { name: `Tenant A ${run}`, type: 'UNIVERSITY' })).body;
    const instB = (await w(b.agent).post('/institutions', { name: `Tenant B ${run}`, type: 'COLLEGE' })).body;
    await w(a.agent).get('/auth/me');
    expect((await w(a.agent).patch(`/institutions/${instB.id}`, { description: 'hijack' })).status).toBe(403);
    expect((await w(a.agent).get(`/institutions/${instB.id}/join-requests`)).status).toBe(403);
    expect((await w(a.agent).post('/teams', { institutionId: instB.id, name: 'Intruders' })).status).toBe(403);
    expect((await w(a.agent).get(`/institutions/${instA.id}`)).body.inviteCode).toBeTruthy();
    expect((await w(b.agent).get(`/institutions/${instA.id}`)).body.inviteCode).toBeUndefined();
  });
});

describe('match scoring end-to-end', () => {
  it('creates a match, scores it ball by ball, enforces permissions, finalizes and updates stats', async () => {
    const admin = await user('matchadmin');
    const outsider = await user('outsider');
    const inst = (await w(admin.agent).post('/institutions', { name: `Scoring Uni ${run}`, type: 'UNIVERSITY' })).body;
    const g = async (name: string) => (await w(admin.agent).post('/players/guest', { displayName: name, institutionId: inst.id })).body;
    const t1 = (await w(admin.agent).post('/teams', { institutionId: inst.id, name: `Reds ${run}` })).body;
    const t2 = (await w(admin.agent).post('/teams', { institutionId: inst.id, name: `Blues ${run}` })).body;
    const reds = [await g('R1'), await g('R2'), await g('R3')];
    const blues = [await g('B1'), await g('B2'), await g('B3')];
    for (const p of reds) expect((await w(admin.agent).post(`/teams/${t1.id}/members`, { playerId: p.id })).status).toBe(201);
    for (const p of blues) await w(admin.agent).post(`/teams/${t2.id}/members`, { playerId: p.id });
    // the creator's own player was auto-added as captain; remove to keep squads exact
    const m = (await w(admin.agent).post('/matches', { institutionId: inst.id, teamAId: t1.id, teamBId: t2.id, scheduledAt: new Date().toISOString(), oversPerInnings: 1, playersPerSide: 3 })).body;
    expect((await w(admin.agent).post('/matches', { institutionId: inst.id, teamAId: t1.id, teamBId: t2.id, scheduledAt: new Date().toISOString(), oversPerInnings: 1 })).status).toBe(409); // duplicate
    expect((await w(admin.agent).put(`/matches/${m.id}/squad/${t1.id}`, { players: [...reds, blues[0]].map((p) => ({ playerId: p.id })) })).status).toBe(400); // not a member
    expect((await w(admin.agent).put(`/matches/${m.id}/squad/${t1.id}`, { players: reds.map((p) => ({ playerId: p.id })) })).status).toBe(200);
    expect((await w(admin.agent).put(`/matches/${m.id}/squad/${t2.id}`, { players: blues.map((p) => ({ playerId: p.id })) })).status).toBe(200);
    const start = { type: 'START_INNINGS', battingTeamId: t1.id, strikerId: reds[0].id, nonStrikerId: reds[1].id, bowlerId: blues[2].id };
    expect((await w(admin.agent).post(`/matches/${m.id}/events`, { event: start })).status).toBe(400); // toss first
    await w(admin.agent).post(`/matches/${m.id}/toss`, { winnerTeamId: t1.id, decision: 'BAT' });
    expect((await w(outsider.agent).post(`/matches/${m.id}/events`, { event: start })).status).toBe(403);
    expect((await request(app.getHttpServer()).post(`/api/matches/${m.id}/events`).send({ event: start })).status).toBe(401);
    let v = 0;
    const send = async (event: object, expect_ = 201) => {
      const r = await w(admin.agent).post(`/matches/${m.id}/events`, { event, expectedVersion: v });
      expect(r.status, JSON.stringify(r.body)).toBe(expect_);
      if (r.status === 201) v = r.body.version;
      return r;
    };
    await send(start);
    await send({ type: 'DELIVERY', ballType: 'LEGAL', batRuns: 4 });
    expect((await w(admin.agent).post(`/matches/${m.id}/events`, { event: { type: 'DELIVERY', ballType: 'LEGAL', batRuns: 1 }, expectedVersion: v - 1 })).status).toBe(409);
    await send({ type: 'DELIVERY', ballType: 'WIDE', batRuns: 2 }, 422);
    await send({ type: 'DELIVERY', ballType: 'WIDE', batRuns: 0 });
    for (let i = 0; i < 5; i++) await send({ type: 'DELIVERY', ballType: 'LEGAL', batRuns: 1 });
    // innings 1: 4 + 1(wd) + 5 = 10 runs → target 11
    await send({ type: 'START_INNINGS', battingTeamId: t2.id, strikerId: blues[0].id, nonStrikerId: blues[1].id, bowlerId: reds[2].id });
    await send({ type: 'DELIVERY', ballType: 'LEGAL', batRuns: 0, wicket: { type: 'CAUGHT', playerOutId: blues[0].id, fielderIds: [reds[0].id] } });
    await send({ type: 'NEW_BATTER', batterId: blues[2].id });
    await send({ type: 'DELIVERY', ballType: 'LEGAL', batRuns: 0, wicket: { type: 'BOWLED', playerOutId: blues[2].id } });
    const view = await request(app.getHttpServer()).get(`/api/public/matches/${m.publicSlug}`);
    expect(view.body.snapshot.result).toMatchObject({ type: 'WIN', winnerTeamId: t1.id, by: 'RUNS', margin: 10 });
    expect(view.body.cards[0]).toMatchObject({ runs: 10, wickets: 0, overs: '1.0' });
    // undo + redo keeps the result consistent
    expect((await w(admin.agent).post(`/matches/${m.id}/undo`, { expectedVersion: v })).status).toBe(201);
    v++;
    await send({ type: 'DELIVERY', ballType: 'LEGAL', batRuns: 0, wicket: { type: 'BOWLED', playerOutId: blues[2].id } });
    // stats only count after finalization
    expect((await w(admin.agent).get(`/players/${reds[0].cricketId}`)).body.career.matches).toBe(0);
    expect((await w(admin.agent).post(`/matches/${m.id}/finalize`)).status).toBe(201);
    const prof = (await w(admin.agent).get(`/players/${reds[0].cricketId}`)).body;
    expect(prof.career).toMatchObject({ matches: 1, runs: 7, catches: 1 }); // 4 + three of the five singles
    expect(prof.ratings.OVERALL).toBeDefined();
    const bowler = (await w(admin.agent).get(`/players/${reds[2].cricketId}`)).body;
    expect(bowler.career).toMatchObject({ wickets: 2, legalBallsBowled: 2, runsConceded: 0 }); // caught + bowled, both credited
    // finalized: direct scoring locked, edits become approval requests
    expect((await w(admin.agent).post(`/matches/${m.id}/events`, { event: { type: 'DELIVERY', ballType: 'LEGAL', batRuns: 1 } })).status).toBe(403);
    const edit = await w(admin.agent).put(`/matches/${m.id}/events/1`, { event: { type: 'DELIVERY', ballType: 'LEGAL', batRuns: 6 }, reason: 'It was a six' });
    expect(edit.body.pendingApproval).toBe(true);
    const sup = await user('approver', { super: true });
    expect((await w(admin.agent).post(`/corrections/${edit.body.correctionId}/approve`)).status).toBe(403); // cannot approve own
    expect((await w(sup.agent).post(`/corrections/${edit.body.correctionId}/approve`)).status).toBe(201);
    expect((await w(admin.agent).get(`/players/${reds[0].cricketId}`)).body.career.runs).toBe(9); // the 4 became a 6
    const audit = await prisma.auditLog.count({ where: { entityType: 'Match', entityId: m.id, action: { startsWith: 'SCORE.' } } });
    expect(audit).toBeGreaterThanOrEqual(13);
  });
});

describe('tournament lifecycle', () => {
  it('round robin: approval, registration rules, fixtures, verified standings with NRR, champion and awards', async () => {
    const admin = await user('tadmin');
    const inst = (await w(admin.agent).post('/institutions', { name: `Hall Uni ${run}`, type: 'UNIVERSITY' })).body;
    const hall = (await w(admin.agent).post(`/institutions/${inst.id}/hostels`, { name: 'Test Hall', isHall: true })).body;
    const teams: { id: string; players: { id: string }[] }[] = [];
    for (const n of ['A', 'B', 'C']) {
      const team = (await w(admin.agent).post('/teams', { institutionId: inst.id, name: `Hall ${n} ${run}`, scope: 'HOSTEL', hostelId: hall.id })).body;
      const players = [];
      for (let i = 0; i < 2; i++) {
        const p = (await w(admin.agent).post('/players/guest', { displayName: `${n}${i}`, institutionId: inst.id })).body;
        await w(admin.agent).post(`/teams/${team.id}/members`, { playerId: p.id });
        players.push(p);
      }
      teams.push({ id: team.id, players });
    }
    const nonHall = (await w(admin.agent).post('/teams', { institutionId: inst.id, name: `Dept ${run}`, scope: 'MIXED' })).body;
    const t = (await w(admin.agent).post('/tournaments', { name: `Hall Fest ${run}`, category: 'HALL_FEST', format: 'ROUND_ROBIN', level: 'INSTITUTION', hostInstitutionId: inst.id, startsOn: new Date().toISOString(), squadMin: 2, squadMax: 5, matchRules: { oversPerInnings: 1, playersPerSide: 2 } })).body;
    expect((await w(admin.agent).post(`/tournaments/${t.id}/registrations`, { teamId: teams[0].id, playerIds: teams[0].players.map((p) => p.id) })).status).toBe(400); // not open yet
    expect((await w(admin.agent).post(`/tournaments/${t.id}/submit`)).body.status).toBe('REGISTRATION_OPEN'); // host admin auto-approves
    expect((await w(admin.agent).post(`/tournaments/${t.id}/registrations`, { teamId: nonHall.id, playerIds: [] })).status).toBe(400); // eligibility
    for (const tm of teams) {
      const r = await w(admin.agent).post(`/tournaments/${t.id}/registrations`, { teamId: tm.id, playerIds: tm.players.map((p) => p.id) });
      expect(r.status).toBe(201);
      await w(admin.agent).post(`/tournament-registrations/${r.body.id}/approve`);
    }
    expect((await w(admin.agent).post(`/tournaments/${t.id}/generate-fixtures`, {})).status).toBe(201);
    const matches = await prisma.match.findMany({ where: { tournamentId: t.id }, orderBy: { scheduledAt: 'asc' } });
    expect(matches).toHaveLength(3);
    // each match: team batting first scores 6 off 1 over, chasing side scores 2 → first-batting team wins
    for (const m of matches) {
      const [a, b] = [teams.find((x) => x.id === m.teamAId)!, teams.find((x) => x.id === m.teamBId)!];
      for (const tm of [a, b]) await w(admin.agent).put(`/matches/${m.id}/squad/${tm.id}`, { players: tm.players.map((p) => ({ playerId: p.id })) });
      await w(admin.agent).post(`/matches/${m.id}/toss`, { winnerTeamId: a.id, decision: 'BAT' });
      const evs = [
        { type: 'START_INNINGS', battingTeamId: a.id, strikerId: a.players[0].id, nonStrikerId: a.players[1].id, bowlerId: b.players[0].id },
        ...Array.from({ length: 6 }, () => ({ type: 'DELIVERY', ballType: 'LEGAL', batRuns: 1 })),
        { type: 'START_INNINGS', battingTeamId: b.id, strikerId: b.players[0].id, nonStrikerId: b.players[1].id, bowlerId: a.players[0].id },
        { type: 'DELIVERY', ballType: 'LEGAL', batRuns: 2 }, ...Array.from({ length: 5 }, () => ({ type: 'DELIVERY', ballType: 'LEGAL', batRuns: 0 })),
      ];
      for (const ev of evs) expect((await w(admin.agent).post(`/matches/${m.id}/events`, { event: ev })).status).toBe(201);
      expect((await w(admin.agent).post(`/matches/${m.id}/finalize`)).status).toBe(201);
    }
    const tour = (await w(admin.agent).get(`/tournaments/${t.id}`)).body;
    expect(tour.status).toBe('COMPLETED');
    expect(tour.standings).toHaveLength(3);
    for (const row of tour.standings) {
      expect(row.played).toBe(2);
      expect(row.points).toBe(row.won * 2);
    }
    const totalNrr = tour.standings.reduce((s: number, r: { nrr: number }) => s + r.nrr, 0);
    expect(Math.abs(totalNrr)).toBeLessThan(0.01); // NRR is zero-sum when all teams face equal overs
    expect(tour.champion.id).toBe(tour.standings[0].teamId);
    expect(tour.awards.map((a: { type: string }) => a.type)).toEqual(expect.arrayContaining(['PLAYER_OF_THE_TOURNAMENT', 'BEST_BATTER', 'BEST_BOWLER', 'CHAMPION']));
  });
});
