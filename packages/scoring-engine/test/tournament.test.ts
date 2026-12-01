import { describe, expect, it } from 'vitest';
import { computeStandings, replay, toTournamentResult, type TournamentMatchResult } from '../src';
import { cfg, dots, run, start } from './helpers';

const m = (id: string, a: [string, number, number, boolean], b: [string, number, number, boolean], winner?: string): TournamentMatchResult => ({
  matchId: id,
  oversQuota: 20,
  first: { teamId: a[0], runs: a[1], legalBalls: a[2], allOut: a[3] },
  second: { teamId: b[0], runs: b[1], legalBalls: b[2], allOut: b[3] },
  outcome: winner ? { type: 'WIN', winnerTeamId: winner } : { type: 'TIE' },
});

describe('Net Run Rate', () => {
  it('basic NRR: 180/20 vs 150/20 → +1.5 / −1.5', () => {
    const t = computeStandings(['X', 'Y'], [m('1', ['X', 180, 120, false], ['Y', 150, 120, false], 'X')]);
    expect(t[0]).toMatchObject({ teamId: 'X', points: 2, won: 1, nrr: 1.5 });
    expect(t[1]).toMatchObject({ teamId: 'Y', points: 0, lost: 1, nrr: -1.5 });
  });

  it('uses balls, not "overs.balls" decimals (chase in 18.4 overs)', () => {
    // Y chases 151 in 112 balls (18.4 overs)
    const t = computeStandings(['X', 'Y'], [m('1', ['X', 150, 120, false], ['Y', 151, 112, false], 'Y')]);
    const y = t.find((r) => r.teamId === 'Y')!;
    // 151/(112/6) − 150/20 = 8.0893 − 7.5 = 0.589
    expect(y.nrr).toBeCloseTo(0.589, 3);
  });

  it('team bowled out is charged the full over quota', () => {
    // Y all out for 100 in 15 overs → counted as 20 overs
    const t = computeStandings(['X', 'Y'], [m('1', ['X', 160, 120, false], ['Y', 100, 90, true], 'X')]);
    const x = t.find((r) => r.teamId === 'X')!;
    expect(x.nrr).toBeCloseTo(160 / 20 - 100 / 20, 3);
  });

  it('no-result gives points but is excluded from NRR', () => {
    const t = computeStandings(['X', 'Y'], [{ ...m('1', ['X', 50, 30, false], ['Y', 0, 0, false]), outcome: { type: 'NO_RESULT' } }]);
    expect(t.every((r) => r.points === 1 && r.nrr === 0)).toBe(true);
  });

  it('ties give 1 point each', () => {
    const t = computeStandings(['X', 'Y'], [m('1', ['X', 120, 120, false], ['Y', 120, 120, false])]);
    expect(t.map((r) => r.points)).toEqual([1, 1]);
  });

  it('sorts by points then NRR, and rejects duplicate results', () => {
    const results = [
      m('1', ['X', 150, 120, false], ['Y', 140, 120, false], 'X'),
      m('2', ['Z', 200, 120, false], ['Y', 100, 120, false], 'Z'),
      m('3', ['X', 100, 120, false], ['Z', 101, 60, false], 'Z'),
    ];
    const t = computeStandings(['X', 'Y', 'Z'], results);
    expect(t.map((r) => r.teamId)).toEqual(['Z', 'X', 'Y']);
    expect(() => computeStandings(['X', 'Y', 'Z'], [results[0], results[0]])).toThrow(/Duplicate/);
  });

  it('builds a tournament row from a finished engine match', () => {
    const c = cfg({ oversPerInnings: 1 });
    const s = replay(c, [start(), run(6), ...dots(5), start('B', 'b1', 'b2', 'a1'), run(1), ...dots(5)]);
    const r = toTournamentResult('m1', s);
    expect(r).toMatchObject({ first: { teamId: 'A', runs: 6, legalBalls: 6 }, second: { teamId: 'B', runs: 1 }, outcome: { type: 'WIN', winnerTeamId: 'A' } });
  });
});
