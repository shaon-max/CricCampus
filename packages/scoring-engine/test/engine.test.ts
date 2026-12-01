import { describe, expect, it } from 'vitest';
import { applyEvent, createMatch, editEvent, replay, ScoringError, undoLast, type ScoringEvent } from '../src';
import { bat, bye, cfg, dot, dots, legBye, noBall, out, over, run, start, wide } from './helpers';

const inn = (events: ScoringEvent[], c = cfg()) => {
  const s = replay(c, events);
  return { s, i: s.innings[s.innings.length - 1] };
};
const expectError = (events: ScoringEvent[], code: string, c = cfg()) => {
  try {
    replay(c, events);
  } catch (e) {
    expect(e).toBeInstanceOf(ScoringError);
    expect((e as ScoringError).code).toBe(code);
    return;
  }
  throw new Error(`Expected ScoringError ${code}`);
};

describe('normal deliveries & strike rotation', () => {
  it('dot ball: legal ball, no runs, no rotation', () => {
    const { i } = inn([start(), dot()]);
    expect(i.runs).toBe(0);
    expect(i.legalBalls).toBe(1);
    expect(i.strikerId).toBe('a1');
    expect(i.batters.a1).toMatchObject({ balls: 1, dots: 1, runs: 0 });
    expect(i.bowlers.b1).toMatchObject({ legalBalls: 1, dots: 1, runs: 0 });
  });

  it('odd runs rotate strike, even runs do not', () => {
    expect(inn([start(), run(1)]).i.strikerId).toBe('a2');
    expect(inn([start(), run(2)]).i.strikerId).toBe('a1');
    expect(inn([start(), run(3)]).i.strikerId).toBe('a2');
  });

  it('boundaries count fours/sixes and do not rotate', () => {
    const { i } = inn([start(), run(4), run(6)]);
    expect(i.runs).toBe(10);
    expect(i.strikerId).toBe('a1');
    expect(i.batters.a1).toMatchObject({ runs: 10, fours: 1, sixes: 1, balls: 2 });
    expect(i.bowlers.b1).toMatchObject({ runs: 10, foursConceded: 1, sixesConceded: 1 });
  });

  it('four all-run (not a boundary) is not counted as a four', () => {
    const { i } = inn([start(), run(4, { isBoundary: false })]);
    expect(i.batters.a1.fours).toBe(0);
    expect(i.strikerId).toBe('a1');
  });

  it('5 runs (overthrow) rotates strike', () => {
    expect(inn([start(), run(5)]).i.strikerId).toBe('a2');
  });
});

describe('wides', () => {
  it('wide adds 1 extra, is not a legal ball, charged to bowler, not faced by batter', () => {
    const { i } = inn([start(), wide()]);
    expect(i.runs).toBe(1);
    expect(i.legalBalls).toBe(0);
    expect(i.extras.wides).toBe(1);
    expect(i.batters.a1.balls).toBe(0);
    expect(i.bowlers.b1).toMatchObject({ runs: 1, legalBalls: 0, wides: 1, dots: 0 });
  });

  it('wide that runs to the boundary = 5 wides, no rotation', () => {
    const { i } = inn([start(), wide(4)]);
    expect(i.extras.wides).toBe(5);
    expect(i.bowlers.b1.runs).toBe(5);
    expect(i.strikerId).toBe('a1');
  });

  it('wide + 1 run rotates strike', () => {
    const { i } = inn([start(), wide(1)]);
    expect(i.extras.wides).toBe(2);
    expect(i.strikerId).toBe('a2');
  });

  it('configurable wide penalty', () => {
    expect(inn([start(), wide()], cfg({ wideRuns: 2 })).i.runs).toBe(2);
  });

  it('wides do not complete an over', () => {
    const { i } = inn([start(), ...dots(5), wide(), wide()]);
    expect(i.legalBalls).toBe(5);
    expect(i.pendingNewOver).toBe(false);
  });

  it('rejects bat runs on a wide', () => {
    expectError([start(), { type: 'DELIVERY', ballType: 'WIDE', batRuns: 1 }], 'INVALID_RUNS');
  });
});

describe('no-balls & free hit', () => {
  it('no-ball: +1, not legal, faced by batter, bat runs to batter and bowler', () => {
    const { i } = inn([start(), noBall(4)]);
    expect(i.runs).toBe(5);
    expect(i.legalBalls).toBe(0);
    expect(i.extras.noBalls).toBe(1);
    expect(i.batters.a1).toMatchObject({ runs: 4, balls: 1, fours: 1 });
    expect(i.bowlers.b1).toMatchObject({ runs: 5, legalBalls: 0, noBalls: 1 });
  });

  it('byes off a no-ball go to byes and are NOT charged to the bowler', () => {
    const { i } = inn([start(), noBall(0, { extraRuns: 2, extraKind: 'BYE' })]);
    expect(i.runs).toBe(3);
    expect(i.extras).toMatchObject({ noBalls: 1, byes: 2 });
    expect(i.bowlers.b1.runs).toBe(1);
    expect(i.batters.a1.runs).toBe(0);
  });

  it('next ball after a no-ball is a free hit; bowled is not allowed', () => {
    expect(inn([start(), noBall()]).i.freeHit).toBe(true);
    expectError([start(), noBall(), out({ type: 'BOWLED', playerOutId: 'a1' })], 'INVALID_DISMISSAL');
  });

  it('run out IS allowed on a free hit', () => {
    const { i } = inn([start(), noBall(), out({ type: 'RUN_OUT', playerOutId: 'a1', fielderIds: ['b5'] })]);
    expect(i.wickets).toBe(1);
  });

  it('free hit carries over a wide, cleared by a legal ball', () => {
    expect(inn([start(), noBall(), wide()]).i.freeHit).toBe(true);
    expect(inn([start(), noBall(), dot()]).i.freeHit).toBe(false);
  });

  it('free hit can be disabled', () => {
    const c = cfg({ freeHitOnNoBall: false });
    expect(inn([start(), noBall(), out({ type: 'BOWLED', playerOutId: 'a1' })], c).i.wickets).toBe(1);
  });

  it('bowled off a no-ball is rejected', () => {
    expectError([start(), noBall(0, { wicket: { type: 'BOWLED', playerOutId: 'a1' } })], 'INVALID_DISMISSAL');
  });
});

describe('byes & leg-byes', () => {
  it('bye is legal, faced by batter, not credited to batter or bowler', () => {
    const { i } = inn([start(), bye(1)]);
    expect(i.legalBalls).toBe(1);
    expect(i.extras.byes).toBe(1);
    expect(i.batters.a1).toMatchObject({ runs: 0, balls: 1 });
    expect(i.bowlers.b1).toMatchObject({ runs: 0, legalBalls: 1 });
    expect(i.strikerId).toBe('a2');
  });

  it('four leg-byes: boundary, no rotation', () => {
    const { i } = inn([start(), legBye(4)]);
    expect(i.extras.legByes).toBe(4);
    expect(i.strikerId).toBe('a1');
    expect(i.batters.a1.fours).toBe(0);
  });

  it('extraKind required', () => {
    expectError([start(), { type: 'DELIVERY', ballType: 'LEGAL', batRuns: 0, extraRuns: 1 }], 'INVALID_EVENT');
  });

  it('cannot combine bat runs and byes', () => {
    expectError([start(), { type: 'DELIVERY', ballType: 'LEGAL', batRuns: 1, extraRuns: 1, extraKind: 'BYE' }], 'INVALID_RUNS');
  });
});

describe('over completion', () => {
  it('6 legal balls complete the over, swap ends, require a new bowler', () => {
    const { i } = inn([start(), ...dots(6)]);
    expect(i.legalBalls).toBe(6);
    expect(i.strikerId).toBe('a2');
    expect(i.nonStrikerId).toBe('a1');
    expect(i.pendingNewOver).toBe(true);
    expect(i.overs[0].completed).toBe(true);
  });

  it('single off the last ball keeps the same batter on strike', () => {
    const { i } = inn([start(), ...dots(5), run(1)]);
    // a1 takes a single → a2 at striker's end; change of ends → a1 faces next over
    expect(i.strikerId).toBe('a1');
  });

  it('rejects delivery before new bowler and same bowler twice', () => {
    expectError([start(), ...dots(6), dot()], 'NEW_BOWLER_REQUIRED');
    expectError([start(), ...dots(6), over('b1')], 'CONSECUTIVE_OVERS');
  });

  it('rejects NEW_OVER mid-over', () => {
    expectError([start(), dot(), over('b2')], 'NO_NEW_OVER_EXPECTED');
  });

  it('maiden: 6 dots', () => {
    expect(inn([start(), ...dots(6)]).i.bowlers.b1.maidens).toBe(1);
  });

  it('maiden survives byes but not wides', () => {
    expect(inn([start(), ...dots(5), bye(2)]).i.bowlers.b1.maidens).toBe(1);
    expect(inn([start(), wide(), ...dots(6)]).i.bowlers.b1.maidens).toBe(0);
  });

  it('bowler quota enforced', () => {
    const c = cfg({ maxOversPerBowler: 1 });
    expectError([start(), ...dots(6), over('b2'), ...dots(6), over('b1')], 'BOWLER_QUOTA_EXCEEDED', c);
  });

  it('mid-over bowler change: no maiden, replacement cannot be previous over bowler', () => {
    const base = [start(), ...dots(6), over('b2'), dot()];
    expectError([...base, { type: 'CHANGE_BOWLER_MID_OVER', bowlerId: 'b1' }], 'CONSECUTIVE_OVERS');
    const { i } = inn([...base, { type: 'CHANGE_BOWLER_MID_OVER', bowlerId: 'b3' }, ...dots(5)]);
    expect(i.bowlers.b3.legalBalls).toBe(5);
    expect(i.bowlers.b2.legalBalls).toBe(1);
    expect(i.bowlers.b3.maidens).toBe(0);
    expect(i.lastOverBowlerId).toBe('b3');
  });
});

describe('dismissals', () => {
  it('bowled: wicket to bowler, striker vacancy, delivery blocked until new batter', () => {
    const { i } = inn([start(), out({ type: 'BOWLED', playerOutId: 'a1' })]);
    expect(i.wickets).toBe(1);
    expect(i.bowlers.b1.wickets).toBe(1);
    expect(i.batters.a1.status).toBe('OUT');
    expect(i.pendingNewBatter).toBe('STRIKER');
    expect(i.fallOfWickets[0]).toMatchObject({ wicketNumber: 1, runs: 0, legalBalls: 1, playerOutId: 'a1' });
    expectError([start(), out({ type: 'BOWLED', playerOutId: 'a1' }), dot()], 'NEW_BATTER_REQUIRED');
  });

  it('dismissed batter cannot return; new batter takes strike', () => {
    expectError([start(), out({ type: 'BOWLED', playerOutId: 'a1' }), bat('a1')], 'INVALID_PLAYER');
    const { i } = inn([start(), out({ type: 'BOWLED', playerOutId: 'a1' }), bat('a3')]);
    expect(i.strikerId).toBe('a3');
    expect(i.nonStrikerId).toBe('a2');
  });

  it('caught: catch credited to fielder; requires fielder', () => {
    const { i } = inn([start(), out({ type: 'CAUGHT', playerOutId: 'a1', fielderIds: ['b7'] })]);
    expect(i.fielding.b7.catches).toBe(1);
    expect(i.bowlers.b1.wickets).toBe(1);
    expect(i.batters.a1.dismissal).toMatchObject({ type: 'CAUGHT', bowlerId: 'b1', fielderIds: ['b7'] });
    expectError([start(), out({ type: 'CAUGHT', playerOutId: 'a1' })], 'INVALID_DISMISSAL');
  });

  it('caught even if batters crossed: new batter on strike (Law 18.11)', () => {
    const { i } = inn([start(), out({ type: 'CAUGHT', playerOutId: 'a1', fielderIds: ['b7'] }, { crossed: true })]);
    expect(i.pendingNewBatter).toBe('STRIKER');
    expect(i.nonStrikerId).toBe('a2');
  });

  it('run out: not credited to bowler, completed runs count', () => {
    // a1 hits, they complete 1 (crossed), a1 run out going for the 2nd at the far end
    const { i } = inn([start(), run(1, { wicket: { type: 'RUN_OUT', playerOutId: 'a1', fielderIds: ['b4'] } })]);
    expect(i.runs).toBe(1);
    expect(i.batters.a1.runs).toBe(1);
    expect(i.bowlers.b1.wickets).toBe(0);
    expect(i.fielding.b4.runOuts).toBe(1);
    expect(i.strikerId).toBe('a2');
    expect(i.pendingNewBatter).toBe('NON_STRIKER');
  });

  it('run out of the non-striker with no runs', () => {
    const { i } = inn([start(), out({ type: 'RUN_OUT', playerOutId: 'a2', fielderIds: ['b4'] })]);
    expect(i.strikerId).toBe('a1');
    expect(i.pendingNewBatter).toBe('NON_STRIKER');
  });

  it('run out with crossed override', () => {
    const { i } = inn([start(), out({ type: 'RUN_OUT', playerOutId: 'a1', fielderIds: ['b4'] }, { crossed: true })]);
    // batters crossed, so a2 is now at the striker's end and a1 was out at the non-striker's end
    expect(i.strikerId).toBe('a2');
    expect(i.pendingNewBatter).toBe('NON_STRIKER');
  });

  it('stumped off a wide: wide counted, bowler credited, not a legal ball', () => {
    const { i } = inn([start(), wide(0, { wicket: { type: 'STUMPED', playerOutId: 'a1', fielderIds: ['b2'] } })]);
    expect(i.runs).toBe(1);
    expect(i.legalBalls).toBe(0);
    expect(i.bowlers.b1.wickets).toBe(1);
    expect(i.fielding.b2.stumpings).toBe(1);
  });

  it('LBW off a wide is rejected; bowled with runs is rejected', () => {
    expectError([start(), wide(0, { wicket: { type: 'LBW', playerOutId: 'a1' } })], 'INVALID_DISMISSAL');
    expectError([start(), run(1, { wicket: { type: 'BOWLED', playerOutId: 'a1' } })], 'INVALID_RUNS');
  });

  it('bowled cannot dismiss the non-striker; player out must be at crease', () => {
    expectError([start(), out({ type: 'BOWLED', playerOutId: 'a2' })], 'INVALID_DISMISSAL');
    expectError([start(), out({ type: 'RUN_OUT', playerOutId: 'a9' })], 'INVALID_DISMISSAL');
  });

  it('wicket on the last ball of the over: vacancy flips with change of ends', () => {
    const { i } = inn([start(), ...dots(5), out({ type: 'BOWLED', playerOutId: 'a1' })]);
    expect(i.pendingNewOver).toBe(true);
    expect(i.pendingNewBatter).toBe('NON_STRIKER');
    expect(i.strikerId).toBe('a2');
    expect(i.bowlers.b1.maidens).toBe(1); // wicket maiden
  });

  it('fielder from the batting side is rejected', () => {
    expectError([start(), out({ type: 'CAUGHT', playerOutId: 'a1', fielderIds: ['a5'] })], 'INVALID_PLAYER');
  });
});

describe('retirements & penalties', () => {
  it('retired hurt is not a wicket and the batter can return', () => {
    const ev: ScoringEvent[] = [start(), { type: 'RETIRE', batterId: 'a1', kind: 'RETIRED_HURT' }, bat('a3'), out({ type: 'BOWLED', playerOutId: 'a3' }), bat('a1')];
    const { i } = inn(ev);
    expect(i.wickets).toBe(1);
    expect(i.batters.a1.status).toBe('NOT_OUT');
    expect(i.strikerId).toBe('a1');
  });

  it('retired out counts as a wicket, not to the bowler', () => {
    const { i } = inn([start(), { type: 'RETIRE', batterId: 'a2', kind: 'RETIRED_OUT' }]);
    expect(i.wickets).toBe(1);
    expect(i.bowlers.b1.wickets).toBe(0);
    expect(i.pendingNewBatter).toBe('NON_STRIKER');
  });

  it('penalty runs go to extras', () => {
    const { i } = inn([start(), { type: 'PENALTY', runs: 5 }]);
    expect(i.runs).toBe(5);
    expect(i.extras.penalties).toBe(5);
  });
});

describe('partnerships', () => {
  it('tracks runs per partnership and resets after a wicket', () => {
    const { i } = inn([start(), run(4), run(1), wide(), out({ type: 'BOWLED', playerOutId: 'a2' }), bat('a3'), run(2)]);
    expect(i.partnerships).toHaveLength(2);
    expect(i.partnerships[0]).toMatchObject({ runs: 6, balls: 3, batter1Runs: 5, batter2Runs: 0, active: false, forWicket: 1 });
    expect(i.partnerships[1]).toMatchObject({ runs: 2, balls: 1, forWicket: 2, active: true });
  });
});

describe('innings and match completion', () => {
  const allOutCfg = cfg({ oversPerInnings: 2 }, 3); // 3-a-side → all out after 2 wickets

  it('all out ends the innings', () => {
    const { s, i } = inn([start(), out({ type: 'BOWLED', playerOutId: 'a1' }), bat('a3'), out({ type: 'BOWLED', playerOutId: 'a3' })], allOutCfg);
    expect(i.status).toBe('COMPLETED');
    expect(i.endReason).toBe('ALL_OUT');
    expect(s.status).toBe('INNINGS_BREAK');
    expect(i.pendingNewBatter).toBeNull();
  });

  it('overs complete ends the innings; target set for second innings', () => {
    const c = cfg({ oversPerInnings: 1 });
    const { s } = inn([start(), run(4), ...dots(5), start('B', 'b1', 'b2', 'a1')], c);
    expect(s.innings[0].endReason).toBe('OVERS_COMPLETE');
    expect(s.innings[1].target).toBe(5);
  });

  it('second innings cannot start before first ends; same team cannot bat twice', () => {
    expectError([start(), start('B', 'b1', 'b2', 'a1')], 'INVALID_EVENT');
    const c = cfg({ oversPerInnings: 1 });
    expectError([start(), ...dots(6), start('A', 'a3', 'a4', 'b1')], 'INVALID_EVENT', c);
  });

  it('chase: win by wickets as soon as target reached, mid-over', () => {
    const c = cfg({ oversPerInnings: 1 });
    const ev = [start(), run(4), ...dots(5), start('B', 'b1', 'b2', 'a1'), run(2), run(4)];
    const { s } = inn(ev, c);
    expect(s.status).toBe('COMPLETED');
    expect(s.result).toMatchObject({ type: 'WIN', winnerTeamId: 'B', by: 'WICKETS', margin: 10, ballsRemaining: 4 });
    expect(s.result!.text).toBe('Fazlul Huq Hall won by 10 wickets (4 balls left)');
    expectError([...ev, dot()], 'MATCH_FINISHED', c);
  });

  it('target reached via a wide ends the match', () => {
    const c = cfg({ oversPerInnings: 1 });
    const { s } = inn([start(), ...dots(6), start('B', 'b1', 'b2', 'a1'), wide()], c);
    expect(s.result).toMatchObject({ type: 'WIN', winnerTeamId: 'B', by: 'WICKETS' });
  });

  it('defend: win by runs', () => {
    const c = cfg({ oversPerInnings: 1 });
    const { s } = inn([start(), run(6), ...dots(5), start('B', 'b1', 'b2', 'a1'), run(1), ...dots(5)], c);
    expect(s.result).toMatchObject({ type: 'WIN', winnerTeamId: 'A', by: 'RUNS', margin: 5 });
  });

  it('tie', () => {
    const c = cfg({ oversPerInnings: 1 });
    const { s } = inn([start(), run(2), ...dots(5), start('B', 'b1', 'b2', 'a1'), run(2), ...dots(5)], c);
    expect(s.result?.type).toBe('TIE');
  });

  it('chasing side all out short of target loses by runs', () => {
    const c = cfg({ oversPerInnings: 1 }, 3);
    const ev = [start(), run(6), ...dots(5), start('B', 'b1', 'b2', 'a1'), out({ type: 'BOWLED', playerOutId: 'b1' }), bat('b3'), out({ type: 'LBW', playerOutId: 'b3' })];
    const { s } = inn(ev, c);
    expect(s.innings[1].endReason).toBe('ALL_OUT');
    expect(s.result).toMatchObject({ winnerTeamId: 'A', by: 'RUNS', margin: 6 });
  });

  it('abandoned match → no result', () => {
    const { s } = inn([start(), run(1), { type: 'ABANDON_MATCH', reason: 'Rain' }]);
    expect(s.status).toBe('ABANDONED');
    expect(s.result?.type).toBe('NO_RESULT');
  });
});

describe('squad validation', () => {
  it('rejects players outside the squad', () => {
    expectError([start('A', 'a1', 'b2', 'b1')], 'INVALID_PLAYER');
    expectError([start('A', 'a1', 'a2', 'a3')], 'INVALID_PLAYER');
    expectError([start(), out({ type: 'BOWLED', playerOutId: 'a1' }), bat('b5')], 'INVALID_PLAYER');
  });

  it('rejects the same player in both squads', () => {
    expect(() =>
      createMatch({ oversPerInnings: 5, teams: [{ id: 'A', name: 'A', players: ['x', 'y'] }, { id: 'B', name: 'B', players: ['x', 'z'] }] }),
    ).toThrow(/more than once/);
  });

  it('rejects striker = non-striker', () => {
    expectError([start('A', 'a1', 'a1', 'b1')], 'INVALID_PLAYER');
  });
});

describe('undo & edit (event sourcing)', () => {
  it('undo returns exactly the previous state', () => {
    const events = [start(), run(4), run(1), wide()];
    const { state } = undoLast(cfg(), events);
    expect(state).toEqual(replay(cfg(), events.slice(0, 3)));
  });

  it('applyEvent is pure', () => {
    const s0 = replay(cfg(), [start()]);
    const snapshot = structuredClone(s0);
    applyEvent(s0, run(6));
    expect(s0).toEqual(snapshot);
  });

  it('editing a past ball recomputes everything after it', () => {
    const events = [start(), run(4), run(1), dot()];
    const { state } = editEvent(cfg(), events, 1, run(6));
    const i = state.innings[0];
    expect(i.runs).toBe(7);
    expect(i.batters.a1.runs).toBe(7);
    expect(i.batters.a1.sixes).toBe(1);
    expect(i.batters.a1.fours).toBe(0);
  });

  it('edit that makes later history invalid is rejected', () => {
    // ball 1 changed into a wicket → the following delivery needs a new batter first
    const events = [start(), run(1), dot()];
    expect(() => editEvent(cfg(), events, 1, out({ type: 'BOWLED', playerOutId: 'a1' }))).toThrow(ScoringError);
  });

  it('replay error reports the failing event index', () => {
    try {
      replay(cfg(), [start(), ...dots(6), dot()]);
    } catch (e) {
      expect((e as ScoringError).eventIndex).toBe(7);
    }
  });
});
