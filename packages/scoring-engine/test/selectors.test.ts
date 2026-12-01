import { describe, expect, it } from 'vitest';
import { economy, oversString, replay, requiredRunRate, scoreboard, strikeRate } from '../src';
import { cfg, dots, run, start, wide } from './helpers';

describe('selectors', () => {
  it('over notation and rates', () => {
    expect(oversString(52)).toBe('8.4');
    expect(strikeRate(45, 30)).toBe(150);
    expect(economy(30, 24)).toBe(7.5);
    expect(economy(10, 0)).toBeNull();
  });

  it('scoreboard snapshot for a chase', () => {
    const c = cfg({ oversPerInnings: 2 });
    const s = replay(c, [start(), run(6), ...dots(5), { type: 'NEW_OVER', bowlerId: 'b2' }, run(4), ...dots(5), start('B', 'b1', 'b2', 'a1'), run(1), wide()]);
    const sb = scoreboard(s);
    expect(sb.innings).toMatchObject({ score: '2/0', overs: '0.1', target: 11, runsNeeded: 9, ballsRemaining: 11 });
    expect(sb.innings!.striker!.playerId).toBe('b2');
    expect(sb.innings!.recentBalls.map((b) => b.label)).toEqual(['1', '1wd']);
    expect(requiredRunRate(s, s.innings[1])).toBeCloseTo(9 / (11 / 6), 2);
  });
});
