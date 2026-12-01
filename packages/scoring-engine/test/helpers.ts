import type { DeliveryEvent, MatchConfig, ScoringEvent, Wicket } from '../src';

export const squad = (prefix: string, n = 11) => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);

export function cfg(over: Partial<MatchConfig> = {}, size = 11): MatchConfig {
  return {
    oversPerInnings: 5,
    teams: [
      { id: 'A', name: 'Shahidullah Hall', players: squad('a', size) },
      { id: 'B', name: 'Fazlul Huq Hall', players: squad('b', size) },
    ],
    ...over,
  };
}

export const start = (battingTeamId = 'A', strikerId = 'a1', nonStrikerId = 'a2', bowlerId = 'b1'): ScoringEvent => ({
  type: 'START_INNINGS', battingTeamId, strikerId, nonStrikerId, bowlerId,
});

export const run = (n: number, extra: Partial<DeliveryEvent> = {}): DeliveryEvent => ({ type: 'DELIVERY', ballType: 'LEGAL', batRuns: n, ...extra });
export const dot = () => run(0);
export const wide = (runsRun = 0, extra: Partial<DeliveryEvent> = {}): DeliveryEvent => ({ type: 'DELIVERY', ballType: 'WIDE', batRuns: 0, extraRuns: runsRun, ...extra });
export const noBall = (batRuns = 0, extra: Partial<DeliveryEvent> = {}): DeliveryEvent => ({ type: 'DELIVERY', ballType: 'NO_BALL', batRuns, ...extra });
export const bye = (n: number): DeliveryEvent => ({ type: 'DELIVERY', ballType: 'LEGAL', batRuns: 0, extraRuns: n, extraKind: 'BYE' });
export const legBye = (n: number): DeliveryEvent => ({ type: 'DELIVERY', ballType: 'LEGAL', batRuns: 0, extraRuns: n, extraKind: 'LEG_BYE' });
export const out = (w: Wicket, extra: Partial<DeliveryEvent> = {}): DeliveryEvent => ({ type: 'DELIVERY', ballType: 'LEGAL', batRuns: 0, wicket: w, ...extra });
export const bat = (batterId: string): ScoringEvent => ({ type: 'NEW_BATTER', batterId });
export const over = (bowlerId: string): ScoringEvent => ({ type: 'NEW_OVER', bowlerId });
export const dots = (n: number) => Array.from({ length: n }, dot);
