/**
 * Property test: generate thousands of random-but-legal matches and assert that
 * every scorecard reconciles. These invariants are what make a scorecard trustworthy.
 */
import { describe, expect, it } from 'vitest';
import { applyEvent, createMatch, type DeliveryEvent, type MatchState, type ScoringEvent } from '../src';
import { cfg } from './helpers';

function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

function nextEvent(s: MatchState, r: () => number): ScoringEvent | null {
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  if (s.status === 'COMPLETED') return null;
  const team = (id: string) => s.config.teams.find((t) => t.id === id)!.players!;
  if (s.status === 'NOT_STARTED' || s.status === 'INNINGS_BREAK') {
    const bat = s.innings.length === 0 ? 'A' : 'B';
    const bowl = bat === 'A' ? 'B' : 'A';
    return { type: 'START_INNINGS', battingTeamId: bat, strikerId: team(bat)[0], nonStrikerId: team(bat)[1], bowlerId: team(bowl)[0] };
  }
  const inn = s.innings[s.innings.length - 1];
  if (inn.pendingNewBatter) {
    const used = new Set(inn.battingOrder);
    const fresh = team(inn.battingTeamId).filter((p) => !used.has(p));
    if (!fresh.length) return { type: 'END_INNINGS', reason: 'NO_BATTERS_AVAILABLE' };
    return { type: 'NEW_BATTER', batterId: fresh[0] };
  }
  if (inn.pendingNewOver) return { type: 'NEW_OVER', bowlerId: pick(team(inn.bowlingTeamId).filter((p) => p !== inn.lastOverBowlerId)) };
  const x = r();
  const fielder = pick(team(inn.bowlingTeamId));
  if (x < 0.06) return { type: 'DELIVERY', ballType: 'WIDE', batRuns: 0, extraRuns: pick([0, 0, 1, 4]) };
  if (x < 0.1) return { type: 'DELIVERY', ballType: 'NO_BALL', batRuns: pick([0, 1, 4, 6]) };
  if (x < 0.14) return { type: 'DELIVERY', ballType: 'LEGAL', batRuns: 0, extraRuns: pick([1, 2, 4]), extraKind: pick(['BYE', 'LEG_BYE'] as const) };
  if (x < 0.2 && !inn.freeHit) {
    const type = pick(['BOWLED', 'CAUGHT', 'LBW', 'STUMPED'] as const);
    return { type: 'DELIVERY', ballType: 'LEGAL', batRuns: 0, wicket: { type, playerOutId: inn.strikerId!, fielderIds: [fielder] } };
  }
  if (x < 0.23) {
    return { type: 'DELIVERY', ballType: 'LEGAL', batRuns: pick([0, 1, 2]), wicket: { type: 'RUN_OUT', playerOutId: pick([inn.strikerId!, inn.nonStrikerId!]), fielderIds: [fielder] } };
  }
  return { type: 'DELIVERY', ballType: 'LEGAL', batRuns: pick([0, 0, 0, 1, 1, 1, 2, 3, 4, 6]) } as DeliveryEvent;
}

const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);

describe('scorecard invariants (1,000 random matches)', () => {
  it('always reconciles', () => {
    for (let seed = 1; seed <= 1000; seed++) {
      const r = rng(seed);
      const c = cfg({ oversPerInnings: 1 + (seed % 10), maxOversPerBowler: null }, 2 + (seed % 10));
      let s = createMatch(c);
      for (let guard = 0; guard < 2000; guard++) {
        const ev = nextEvent(s, r);
        if (!ev) break;
        s = applyEvent(s, ev);
      }
      expect(s.status).toBe('COMPLETED');
      for (const inn of s.innings) {
        const bat = Object.values(inn.batters);
        const bowl = Object.values(inn.bowlers);
        const ex = inn.extras;
        const extrasTotal = ex.wides + ex.noBalls + ex.byes + ex.legByes + ex.penalties;
        // 1. batter runs + extras = team total
        expect(sum(bat, (b) => b.runs) + extrasTotal).toBe(inn.runs);
        // 2. bowler runs + byes + leg-byes + penalties = team total
        expect(sum(bowl, (b) => b.runs) + ex.byes + ex.legByes + ex.penalties).toBe(inn.runs);
        // 3. bowler legal balls = team legal balls; overs never exceed quota
        expect(sum(bowl, (b) => b.legalBalls)).toBe(inn.legalBalls);
        expect(inn.legalBalls).toBeLessThanOrEqual(c.oversPerInnings * 6);
        // 4. wickets = batters out = FOW entries; never more than teamSize−1
        expect(bat.filter((b) => b.status === 'OUT').length).toBe(inn.wickets);
        expect(inn.fallOfWickets.length).toBe(inn.wickets);
        expect(inn.wickets).toBeLessThanOrEqual(inn.teamSize - 1);
        // 5. bowler wickets = credited dismissals
        expect(sum(bowl, (b) => b.wickets)).toBe(bat.filter((b) => b.dismissal?.bowlerId).length);
        // 6. partnerships sum to total (partnership runs include extras)
        expect(sum(inn.partnerships, (p) => p.runs)).toBe(inn.runs);
        // 7. over records reconcile
        expect(sum(inn.overs, (o) => o.totalRuns)).toBe(inn.runs);
        expect(inn.overs.filter((o) => o.legalBalls > 6).length).toBe(0);
        // 8. no batter both at crease and out; striker ≠ non-striker
        if (inn.strikerId) expect(inn.strikerId).not.toBe(inn.nonStrikerId);
      }
      // 9. result consistent with scores
      const [i1, i2] = s.innings;
      if (s.result?.type === 'WIN') {
        const winnerRuns = s.result.winnerTeamId === i1.battingTeamId ? i1.runs : i2.runs;
        const loserRuns = s.result.winnerTeamId === i1.battingTeamId ? i2.runs : i1.runs;
        expect(winnerRuns).toBeGreaterThan(loserRuns);
      } else if (s.result?.type === 'TIE') {
        expect(i1.runs).toBe(i2.runs);
      }
    }
  }, 120_000);
});
