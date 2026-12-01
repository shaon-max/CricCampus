import {
  battingAverage, currentRunRate, economy, oversString, scoreboard, strikeRate,
  type BatterLine, type InningsState, type MatchState,
} from '@criccampus/scoring-engine';

export type NameFn = (id: string | null | undefined) => string;

export function dismissalText(b: BatterLine, name: NameFn): string {
  if (b.status === 'RETIRED_HURT') return 'retired hurt';
  if (b.status !== 'OUT' || !b.dismissal) return 'not out';
  const d = b.dismissal;
  const bw = d.bowlerId ? name(d.bowlerId) : '';
  const f = d.fielderIds[0] ? name(d.fielderIds[0]) : '';
  switch (d.type) {
    case 'BOWLED': return `b ${bw}`;
    case 'CAUGHT': return d.fielderIds[0] === d.bowlerId ? `c & b ${bw}` : `c ${f} b ${bw}`;
    case 'LBW': return `lbw b ${bw}`;
    case 'STUMPED': return `st †${f} b ${bw}`;
    case 'HIT_WICKET': return `hit wicket b ${bw}`;
    case 'RUN_OUT': return `run out${f ? ` (${f})` : ''}`;
    case 'RETIRED_OUT': return 'retired out';
    case 'OBSTRUCTING_THE_FIELD': return 'obstructing the field';
    case 'HIT_BALL_TWICE': return 'hit the ball twice';
    default: return 'out';
  }
}

export function inningsCard(inn: InningsState, name: NameFn, teamName: (id: string) => string, bpo: number) {
  return {
    number: inn.number,
    battingTeamId: inn.battingTeamId,
    battingTeam: teamName(inn.battingTeamId),
    bowlingTeamId: inn.bowlingTeamId,
    bowlingTeam: teamName(inn.bowlingTeamId),
    runs: inn.runs,
    wickets: inn.wickets,
    overs: oversString(inn.legalBalls, bpo),
    legalBalls: inn.legalBalls,
    runRate: currentRunRate(inn, bpo),
    target: inn.target,
    status: inn.status,
    endReason: inn.endReason,
    extras: { ...inn.extras, total: inn.extras.wides + inn.extras.noBalls + inn.extras.byes + inn.extras.legByes + inn.extras.penalties },
    batting: inn.battingOrder.map((id) => {
      const b = inn.batters[id];
      return {
        playerId: id, name: name(id), runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes,
        strikeRate: strikeRate(b.runs, b.balls), status: b.status, dismissal: dismissalText(b, name),
        atCrease: id === inn.strikerId || id === inn.nonStrikerId, onStrike: id === inn.strikerId,
      };
    }),
    yetToBat: [] as { playerId: string; name: string }[],
    bowling: inn.bowlingOrder.map((id) => {
      const b = inn.bowlers[id];
      return {
        playerId: id, name: name(id), overs: oversString(b.legalBalls, bpo), legalBalls: b.legalBalls, maidens: b.maidens,
        runs: b.runs, wickets: b.wickets, economy: economy(b.runs, b.legalBalls, bpo), wides: b.wides, noBalls: b.noBalls, dots: b.dots,
        bowling: id === inn.bowlerId,
      };
    }),
    fallOfWickets: inn.fallOfWickets.map((f) => ({ ...f, name: name(f.playerOutId), overs: oversString(f.legalBalls, bpo) })),
    partnerships: inn.partnerships.map((p) => ({ ...p, batter1: name(p.batter1Id), batter2: name(p.batter2Id) })),
    overHistory: inn.overs.map((o) => ({ overNumber: o.overNumber, bowler: name(o.bowlerId), runs: o.totalRuns, wickets: o.wickets, balls: o.balls.map((b) => b.label), completed: o.completed })),
  };
}

/** Compact, name-resolved snapshot broadcast to spectators (kept small for slow networks). */
export function liveSnapshot(state: MatchState, name: NameFn, teamName: (id: string) => string) {
  const sb = scoreboard(state);
  const inn = sb.innings;
  const first = state.innings[0];
  return {
    status: state.status,
    result: state.result,
    first: first && state.innings.length > 1 ? { team: teamName(first.battingTeamId), runs: first.runs, wickets: first.wickets, overs: oversString(first.legalBalls, state.config.ballsPerOver) } : null,
    innings: inn && {
      ...inn,
      battingTeam: teamName(inn.battingTeamId),
      bowlingTeam: teamName(inn.bowlingTeamId),
      striker: inn.striker && { ...inn.striker, name: name(inn.striker.playerId) },
      nonStriker: inn.nonStriker && { ...inn.nonStriker, name: name(inn.nonStriker.playerId) },
      bowler: inn.bowler && { ...inn.bowler, name: name(inn.bowler.playerId) },
      partnership: inn.partnership && { runs: inn.partnership.runs, balls: inn.partnership.balls, batter1: name(inn.partnership.batter1Id), batter2: name(inn.partnership.batter2Id) },
      recentBalls: inn.recentBalls.map((b) => ({ label: b.label, wicket: b.wicket, runs: b.totalRuns, legal: b.legal, eventIndex: b.eventIndex })),
      lastOver: inn.lastOver && { overNumber: inn.lastOver.overNumber, bowler: name(inn.lastOver.bowlerId), runs: inn.lastOver.totalRuns, wickets: inn.lastOver.wickets, balls: inn.lastOver.balls.map((b) => b.label) },
    },
  };
}

export { battingAverage };
