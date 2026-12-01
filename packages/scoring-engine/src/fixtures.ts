/**
 * Fixture generators for tournaments.
 *  - roundRobin: circle method; every pair meets exactly once (or twice with doubleRound).
 *  - knockoutBracket: next power of two; top seeds receive byes; standard seeding order.
 *  - splitIntoGroups: snake seeding so groups are balanced.
 */

export interface RRFixture { round: number; slot: number; teamA: string; teamB: string }

export function roundRobin(teamIds: string[], doubleRound = false): RRFixture[] {
  if (teamIds.length < 2) return [];
  if (new Set(teamIds).size !== teamIds.length) throw new Error('Duplicate team in round robin');
  const teams = [...teamIds];
  if (teams.length % 2 === 1) teams.push('__BYE__');
  const n = teams.length;
  const rounds = n - 1;
  const out: RRFixture[] = [];
  const arr = [...teams];
  for (let r = 0; r < rounds; r++) {
    let slot = 0;
    for (let i = 0; i < n / 2; i++) {
      const a = arr[i];
      const b = arr[n - 1 - i];
      if (a !== '__BYE__' && b !== '__BYE__') {
        // alternate home/away for fairness
        out.push(r % 2 === 0 ? { round: r + 1, slot: ++slot, teamA: a, teamB: b } : { round: r + 1, slot: ++slot, teamA: b, teamB: a });
      }
    }
    // rotate all but the first
    arr.splice(1, 0, arr.pop()!);
  }
  if (doubleRound) {
    const second = out.map((f) => ({ round: f.round + rounds, slot: f.slot, teamA: f.teamB, teamB: f.teamA }));
    return [...out, ...second];
  }
  return out;
}

/** Standard bracket seed order, e.g. 8 → [1,8,4,5,2,7,3,6]. */
export function seedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

export interface BracketSlot {
  round: number; // 1 = first round
  slot: number; // 1-based within round
  teamA: string | null;
  teamB: string | null;
  /** For later rounds: which earlier slots feed this one. */
  sourceA: { round: number; slot: number } | null;
  sourceB: { round: number; slot: number } | null;
  /** First-round bye: teamA advances automatically. */
  isBye: boolean;
}

export function knockoutBracket(seededTeamIds: string[]): BracketSlot[] {
  const n = seededTeamIds.length;
  if (n < 2) throw new Error('Need at least 2 teams for a knockout');
  let size = 1;
  while (size < n) size *= 2;
  const order = seedOrder(size);
  const slots: BracketSlot[] = [];
  for (let i = 0; i < size / 2; i++) {
    const sa = order[2 * i];
    const sb = order[2 * i + 1];
    const a = seededTeamIds[sa - 1] ?? null;
    const b = seededTeamIds[sb - 1] ?? null;
    slots.push({ round: 1, slot: i + 1, teamA: a ?? b, teamB: a ? b : null, sourceA: null, sourceB: null, isBye: !a || !b });
  }
  let prevCount = size / 2;
  let round = 2;
  while (prevCount > 1) {
    for (let i = 0; i < prevCount / 2; i++) {
      slots.push({ round, slot: i + 1, teamA: null, teamB: null, sourceA: { round: round - 1, slot: 2 * i + 1 }, sourceB: { round: round - 1, slot: 2 * i + 2 }, isBye: false });
    }
    prevCount /= 2;
    round++;
  }
  return slots;
}

export function roundName(round: number, totalRounds: number): 'FINAL' | 'SEMI_FINAL' | 'QUARTER_FINAL' | 'ROUND_OF_16' | 'CUSTOM' {
  const fromEnd = totalRounds - round;
  return fromEnd === 0 ? 'FINAL' : fromEnd === 1 ? 'SEMI_FINAL' : fromEnd === 2 ? 'QUARTER_FINAL' : fromEnd === 3 ? 'ROUND_OF_16' : 'CUSTOM';
}

export function splitIntoGroups(seededTeamIds: string[], groupCount: number): string[][] {
  if (groupCount < 1) throw new Error('groupCount must be ≥ 1');
  if (seededTeamIds.length < groupCount * 2) throw new Error('Each group needs at least 2 teams');
  const groups: string[][] = Array.from({ length: groupCount }, () => []);
  seededTeamIds.forEach((t, i) => {
    const pass = Math.floor(i / groupCount);
    const idx = pass % 2 === 0 ? i % groupCount : groupCount - 1 - (i % groupCount);
    groups[idx].push(t);
  });
  return groups;
}
