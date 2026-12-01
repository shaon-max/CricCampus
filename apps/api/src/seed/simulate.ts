import { applyEvent, createMatch, type DeliveryEvent, type DismissalType, type MatchConfig, type MatchState, type ScoringEvent } from '@criccampus/scoring-engine';

export type Rng = () => number;
export function seededRng(seed: number): Rng {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Skill { bat: number; bowl: number }

function weighted<T>(rng: Rng, items: [T, number][]): T {
  const total = items.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [v, w] of items) {
    r -= w;
    if (r <= 0) return v;
  }
  return items[items.length - 1][0];
}

/**
 * Generates a realistic, fully legal ball-by-ball event log by driving the real engine.
 * `stopAfter` leaves the match in progress (for a LIVE demo match).
 */
export function simulateMatch(
  cfg: MatchConfig,
  o: { battingFirst: string; order: Record<string, string[]>; keepers: Record<string, string | null>; skill: Map<string, Skill>; rng: Rng; stopAfterEvents?: number },
): { events: ScoringEvent[]; state: MatchState } {
  const rng = o.rng;
  let state = createMatch(cfg);
  const events: ScoringEvent[] = [];
  const push = (ev: ScoringEvent) => {
    state = applyEvent(state, ev);
    events.push(ev);
  };
  const teams = cfg.teams.map((t) => t.id);
  const quota = Math.max(1, Math.ceil(cfg.oversPerInnings / 5));
  for (let n = 1; n <= 2; n++) {
    if (state.status === 'COMPLETED' || state.status === 'ABANDONED') break;
    const bat = n === 1 ? o.battingFirst : teams.find((t) => t !== o.battingFirst)!;
    const bowl = teams.find((t) => t !== bat)!;
    const order = o.order[bat];
    const bowlers = [...o.order[bowl]].sort((a, b) => (o.skill.get(b)?.bowl ?? 1) - (o.skill.get(a)?.bowl ?? 1)).slice(0, Math.min(6, o.order[bowl].length));
    push({ type: 'START_INNINGS', battingTeamId: bat, strikerId: order[0], nonStrikerId: order[1], bowlerId: bowlers[0] });
    let next = 2;
    let guard = 0;
    while (state.innings[state.innings.length - 1].status === 'IN_PROGRESS' && guard++ < 5000) {
      if (o.stopAfterEvents !== undefined && events.length >= o.stopAfterEvents) return { events, state };
      const inn = state.innings[state.innings.length - 1];
      if (inn.pendingNewBatter) {
        const available = order.filter((p) => !inn.batters[p] || inn.batters[p].status === 'RETIRED_HURT').filter((p) => p !== inn.strikerId && p !== inn.nonStrikerId);
        if (next < order.length && available.length) {
          push({ type: 'NEW_BATTER', batterId: available[0] });
          next++;
        } else push({ type: 'END_INNINGS', reason: 'NO_BATTERS_AVAILABLE' });
        continue;
      }
      if (inn.pendingNewOver) {
        const eligible = bowlers.filter((b) => b !== inn.lastOverBowlerId && Math.floor((inn.bowlers[b]?.legalBalls ?? 0) / 6) < quota);
        const pool = eligible.length ? eligible : o.order[bowl].filter((b) => b !== inn.lastOverBowlerId);
        push({ type: 'NEW_OVER', bowlerId: weighted(rng, pool.map((b) => [b, (o.skill.get(b)?.bowl ?? 1) ** 2])) });
        continue;
      }
      const s = o.skill.get(inn.strikerId!)?.bat ?? 1;
      const b = o.skill.get(inn.bowlerId!)?.bowl ?? 1;
      const fielders = o.order[bowl];
      const r = rng();
      let ev: DeliveryEvent;
      if (r < 0.035) {
        ev = { type: 'DELIVERY', ballType: 'WIDE', batRuns: 0, extraRuns: rng() < 0.08 ? 4 : rng() < 0.1 ? 1 : 0 };
      } else if (r < 0.047) {
        ev = { type: 'DELIVERY', ballType: 'NO_BALL', batRuns: weighted(rng, [[0, 4], [1, 3], [2, 1], [4, 1.2], [6, 0.5]]) };
      } else {
        const pW = Math.min(0.14, Math.max(0.025, (0.062 * b) / s));
        if (rng() < pW) {
          const keeper = o.keepers[bowl];
          const type = weighted<DismissalType>(rng, [['CAUGHT', 50], ['BOWLED', 24], ['LBW', 10], ['RUN_OUT', 10], ['STUMPED', keeper ? 4 : 0], ['HIT_WICKET', 1]]);
          if (inn.freeHit && type !== 'RUN_OUT') {
            ev = { type: 'DELIVERY', ballType: 'LEGAL', batRuns: 1 };
          } else if (type === 'RUN_OUT') {
            const outId = rng() < 0.6 ? inn.nonStrikerId! : inn.strikerId!;
            ev = { type: 'DELIVERY', ballType: 'LEGAL', batRuns: rng() < 0.5 ? 1 : 0, wicket: { type, playerOutId: outId, fielderIds: [fielders[Math.floor(rng() * fielders.length)]] } };
          } else {
            const fielderIds = type === 'CAUGHT' ? [rng() < 0.12 ? inn.bowlerId! : rng() < 0.2 && keeper ? keeper : fielders[Math.floor(rng() * fielders.length)]] : type === 'STUMPED' ? [keeper!] : [];
            ev = { type: 'DELIVERY', ballType: 'LEGAL', batRuns: 0, wicket: { type, playerOutId: inn.strikerId!, fielderIds } };
          }
        } else if (rng() < 0.03) {
          ev = { type: 'DELIVERY', ballType: 'LEGAL', batRuns: 0, extraRuns: rng() < 0.15 ? 4 : 1, extraKind: rng() < 0.5 ? 'BYE' : 'LEG_BYE' };
        } else {
          const runs = weighted(rng, [[0, 0.44 / s + 0.07 * b], [1, 0.32], [2, 0.085], [3, 0.01], [4, 0.082 * s], [6, 0.03 * s * s]]);
          ev = { type: 'DELIVERY', ballType: 'LEGAL', batRuns: runs };
        }
      }
      push(ev);
    }
  }
  return { events, state };
}
