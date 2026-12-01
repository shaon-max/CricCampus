import { replay } from './engine';
import type { DismissalType, MatchConfig, MatchState, PlayerId, ScoringEvent } from './types';

/** Per-event context, used to fill BallEvent's denormalised columns and auto-commentary. */
export interface EventAnnotation {
  index: number;
  type: ScoringEvent['type'];
  inningsNumber: number | null;
  overNumber: number | null; // 0-based
  ballInOver: number | null; // 1-based legal ball count within the over AFTER this delivery
  ballType: 'LEGAL' | 'WIDE' | 'NO_BALL' | null;
  strikerId: PlayerId | null;
  nonStrikerId: PlayerId | null;
  bowlerId: PlayerId | null;
  batRuns: number | null;
  extraRuns: number | null;
  totalRuns: number | null;
  isBoundary: boolean | null;
  wicketType: DismissalType | null;
  playerOutId: PlayerId | null;
  fielderId: PlayerId | null;
  label: string | null;
  freeHit: boolean;
}

export function annotate(cfg: MatchConfig, events: readonly ScoringEvent[]): { state: MatchState; annotations: EventAnnotation[] } {
  const annotations: EventAnnotation[] = [];
  let pre: { inn: number | null; striker: PlayerId | null; nonStriker: PlayerId | null; bowler: PlayerId | null; freeHit: boolean } = {
    inn: null, striker: null, nonStriker: null, bowler: null, freeHit: false,
  };
  const state = replay(cfg, events, {
    before: (s) => {
      const inn = s.innings[s.innings.length - 1];
      const live = inn && inn.status === 'IN_PROGRESS';
      pre = {
        inn: live ? inn.number : null,
        striker: live ? inn.strikerId : null,
        nonStriker: live ? inn.nonStrikerId : null,
        bowler: live ? inn.bowlerId : null,
        freeHit: live ? inn.freeHit : false,
      };
    },
    after: (s, ev, i) => {
      const a: EventAnnotation = {
        index: i, type: ev.type, inningsNumber: null, overNumber: null, ballInOver: null, ballType: null,
        strikerId: null, nonStrikerId: null, bowlerId: null, batRuns: null, extraRuns: null, totalRuns: null,
        isBoundary: null, wicketType: null, playerOutId: null, fielderId: null, label: null, freeHit: false,
      };
      if (ev.type === 'DELIVERY') {
        const inn = s.innings.find((x) => x.number === pre.inn)!;
        const over = inn.overs[inn.overs.length - 1];
        const ball = over.balls[over.balls.length - 1];
        a.inningsNumber = inn.number;
        a.overNumber = over.overNumber;
        a.ballInOver = over.legalBalls;
        a.ballType = ev.ballType;
        a.strikerId = pre.striker;
        a.nonStrikerId = pre.nonStriker;
        a.bowlerId = pre.bowler;
        a.batRuns = ev.batRuns;
        a.extraRuns = ev.extraRuns ?? 0;
        a.totalRuns = ball.totalRuns;
        a.isBoundary = ev.isBoundary ?? (ev.batRuns === 4 || ev.batRuns === 6 || (ev.batRuns === 0 && (ev.extraRuns ?? 0) === 4));
        a.wicketType = ev.wicket?.type ?? null;
        a.playerOutId = ev.wicket?.playerOutId ?? null;
        a.fielderId = ev.wicket?.fielderIds?.[0] ?? null;
        a.label = ball.label;
        a.freeHit = pre.freeHit;
      } else if (pre.inn !== null) {
        a.inningsNumber = pre.inn;
      }
      annotations.push(a);
    },
  });
  return { state, annotations };
}

/** Plain auto-commentary for a delivery (English + Bangla). Names resolved by caller. */
export function autoCommentary(a: EventAnnotation, name: (id: PlayerId | null) => string): { en: string; bn: string } | null {
  if (a.type !== 'DELIVERY') return null;
  const bowler = name(a.bowlerId);
  const batter = name(a.strikerId);
  const prefix = `${a.overNumber}.${a.ballInOver} ${bowler} to ${batter}`;
  const bnPrefix = `${a.overNumber}.${a.ballInOver} ${bowler} → ${batter}`;
  if (a.wicketType) {
    const out = name(a.playerOutId);
    const how: Record<string, [string, string]> = {
      BOWLED: ['BOWLED! The stumps are shattered', 'বোল্ড! স্টাম্প উড়ে গেল'],
      CAUGHT: [`CAUGHT by ${name(a.fielderId)}!`, `${name(a.fielderId)}-এর হাতে ক্যাচ!`],
      LBW: ['LBW! Plumb in front', 'এলবিডব্লিউ!'],
      RUN_OUT: [`RUN OUT! ${out} is short of the crease`, `রান আউট! ${out}`],
      STUMPED: [`STUMPED by ${name(a.fielderId)}!`, `স্টাম্পড! ${name(a.fielderId)}`],
      HIT_WICKET: ['HIT WICKET!', 'হিট উইকেট!'],
      OBSTRUCTING_THE_FIELD: ['Out — obstructing the field', 'আউট — ফিল্ডিংয়ে বাধা'],
      HIT_BALL_TWICE: ['Out — hit the ball twice', 'আউট — দুবার বল মারা'],
    };
    const [en, bn] = how[a.wicketType] ?? ['OUT!', 'আউট!'];
    return { en: `${prefix}, ${en} ${out} departs.`, bn: `${bnPrefix}, ${bn}` };
  }
  if (a.ballType === 'WIDE') return { en: `${prefix}, wide${a.extraRuns ? ` (+${a.extraRuns})` : ''}.`, bn: `${bnPrefix}, ওয়াইড।` };
  const nb = a.ballType === 'NO_BALL' ? ' No-ball!' : '';
  const nbBn = a.ballType === 'NO_BALL' ? ' নো-বল!' : '';
  if (a.isBoundary && a.batRuns === 6) return { en: `${prefix}, SIX! Massive hit.${nb}`, bn: `${bnPrefix}, ছক্কা!${nbBn}` };
  if (a.isBoundary && a.batRuns === 4) return { en: `${prefix}, FOUR! Races to the boundary.${nb}`, bn: `${bnPrefix}, চার!${nbBn}` };
  if (a.extraRuns && a.batRuns === 0) return { en: `${prefix}, ${a.extraRuns} extra run${a.extraRuns > 1 ? 's' : ''}.${nb}`, bn: `${bnPrefix}, ${a.extraRuns} অতিরিক্ত রান।${nbBn}` };
  if (a.batRuns === 0) return { en: `${prefix}, no run.${nb}`, bn: `${bnPrefix}, ডট বল।${nbBn}` };
  return { en: `${prefix}, ${a.batRuns} run${a.batRuns! > 1 ? 's' : ''}.${nb}`, bn: `${bnPrefix}, ${a.batRuns} রান।${nbBn}` };
}
