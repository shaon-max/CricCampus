import { describe, expect, it } from 'vitest';
import {
  annotate, autoCommentary, computeRatings, formIndex, knockoutBracket, matchImpact, performanceTrend,
  roundRobin, seedOrder, splitIntoGroups, type MatchPerformance,
} from '../src';
import { cfg, out, run, start, wide } from './helpers';

const ctx = { runsPerBall: 1.2, levelMultiplier: 1, won: false };
const perf = (i: number, runs: number, balls: number, wickets = 0, days = i): MatchPerformance => ({
  matchId: `m${i}`,
  date: new Date(Date.UTC(2026, 0, 1) + days * 86_400_000),
  batting: { runs, balls, fours: 0, sixes: 0, out: true, dots: 0 },
  bowling: wickets >= 0 ? { legalBalls: 18, runs: 20, wickets, maidens: 0, dots: 6, boundaries: 2 } : null,
  fielding: { catches: 0, runOuts: 0, stumpings: 0 },
  context: ctx,
});
const NOW = Date.UTC(2026, 6, 1);

describe('rating engine', () => {
  it('one great innings does not beat a consistently good player (shrinkage)', () => {
    const oneHit = computeRatings([perf(1, 120, 60)], undefined, NOW);
    const steady = computeRatings(Array.from({ length: 12 }, (_, i) => perf(i, 45, 35)), undefined, NOW);
    expect(oneHit.batting.qualified).toBe(false);
    expect(steady.batting.qualified).toBe(true);
    expect(steady.batting.rating).toBeGreaterThan(oneHit.batting.rating);
    expect(oneHit.batting.confidence).toBeLessThan(steady.batting.confidence);
  });

  it('ratings stay within 0–100 and expose a breakdown', () => {
    const r = computeRatings(Array.from({ length: 30 }, (_, i) => perf(i, 150, 70, 5)), undefined, NOW);
    for (const c of [r.batting, r.bowling, r.fielding, r.allRounder, r.overall]) {
      expect(c.rating).toBeGreaterThanOrEqual(0);
      expect(c.rating).toBeLessThanOrEqual(100);
    }
    expect(r.batting.breakdown).toMatchObject({ sample: 30, k: 5 });
  });

  it('is not based only on runs: faster scoring rates higher than the same runs slowly', () => {
    const fast = matchImpact({ ...perf(1, 40, 20), bowling: null });
    const slow = matchImpact({ ...perf(1, 40, 60), bowling: null });
    expect(fast.batting).toBeGreaterThan(slow.batting);
  });

  it('bowling impact rewards wickets and economy; all-rounder needs both skills', () => {
    const bowler = computeRatings(Array.from({ length: 8 }, (_, i) => ({ ...perf(i, 2, 5, 3), batting: { runs: 2, balls: 5, fours: 0, sixes: 0, out: true, dots: 3 } })), undefined, NOW);
    expect(bowler.bowling.rating).toBeGreaterThan(bowler.batting.rating);
    expect(bowler.allRounder.rating).toBeLessThan(bowler.bowling.rating);
  });

  it('form index and trend', () => {
    const rising = computeRatings(Array.from({ length: 10 }, (_, i) => perf(i, 5 + i * 8, 20)), undefined, NOW).impacts;
    expect(formIndex(rising)!).toBeGreaterThan(100);
    expect(performanceTrend(rising).label).toBe('IMPROVING');
    expect(performanceTrend(rising.slice(0, 2)).label).toBe('INSUFFICIENT_DATA');
  });
});

describe('fixtures', () => {
  it('round robin: every pair exactly once, nobody plays twice in a round', () => {
    for (const n of [2, 3, 4, 5, 8, 9]) {
      const teams = Array.from({ length: n }, (_, i) => `T${i}`);
      const fx = roundRobin(teams);
      expect(fx.length).toBe((n * (n - 1)) / 2);
      const pairs = new Set(fx.map((f) => [f.teamA, f.teamB].sort().join('-')));
      expect(pairs.size).toBe(fx.length);
      const byRound = new Map<number, string[]>();
      fx.forEach((f) => byRound.set(f.round, [...(byRound.get(f.round) ?? []), f.teamA, f.teamB]));
      for (const ts of byRound.values()) expect(new Set(ts).size).toBe(ts.length);
    }
    expect(roundRobin(['A', 'B', 'C', 'D'], true)).toHaveLength(12);
  });

  it('knockout bracket with byes for top seeds', () => {
    expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    const b = knockoutBracket(['S1', 'S2', 'S3', 'S4', 'S5', 'S6']);
    const r1 = b.filter((s) => s.round === 1);
    expect(r1).toHaveLength(4);
    expect(r1.filter((s) => s.isBye).map((s) => s.teamA).sort()).toEqual(['S1', 'S2']);
    expect(b.filter((s) => s.round === 3)).toHaveLength(1); // final
    expect(b.find((s) => s.round === 2 && s.slot === 1)!.sourceA).toEqual({ round: 1, slot: 1 });
  });

  it('snake-seeded groups', () => {
    expect(splitIntoGroups(['1', '2', '3', '4', '5', '6', '7', '8'], 2)).toEqual([['1', '4', '5', '8'], ['2', '3', '6', '7']]);
  });
});

describe('annotation & auto-commentary', () => {
  it('captures context per delivery', () => {
    const { annotations } = annotate(cfg(), [start(), run(4), wide(), out({ type: 'CAUGHT', playerOutId: 'a1', fielderIds: ['b3'] })]);
    expect(annotations[1]).toMatchObject({ inningsNumber: 1, overNumber: 0, ballInOver: 1, strikerId: 'a1', bowlerId: 'b1', totalRuns: 4, isBoundary: true, label: '4' });
    expect(annotations[2]).toMatchObject({ ballType: 'WIDE', ballInOver: 1, totalRuns: 1 });
    expect(annotations[3]).toMatchObject({ wicketType: 'CAUGHT', fielderId: 'b3', label: 'W' });
    const c = autoCommentary(annotations[3], (id) => id ?? '?');
    expect(c!.en).toContain('CAUGHT by b3');
  });
});
