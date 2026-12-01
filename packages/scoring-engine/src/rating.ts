/**
 * CricCampus Performance Rating (0–100) — transparent and configurable.
 *
 * 1. Each finalized match yields a MATCH IMPACT for batting, bowling and fielding,
 *    measured against that match's own context (scoring rate, economy), so a
 *    40 off 20 balls in a low-scoring game is worth more than in a run-fest.
 * 2. Per category we take a RECENCY-WEIGHTED mean of match impact.
 * 3. SMALL-SAMPLE SHRINKAGE pulls that mean toward a modest prior:
 *        shrunk = (n·mean + k·prior) / (n + k)
 *    so one exceptional performance cannot top the rankings.
 * 4. The shrunk value is mapped to 0–100 with 100·(1 − e^(−x/scale)).
 * 5. CONSISTENCY (1 − coefficient of variation of recent impact) is blended in.
 * Every number used is returned in `breakdown` so the UI can explain it.
 */

export interface BattingPerf { runs: number; balls: number; fours: number; sixes: number; out: boolean; dots: number }
export interface BowlingPerf { legalBalls: number; runs: number; wickets: number; maidens: number; dots: number; boundaries: number }
export interface FieldingPerf { catches: number; runOuts: number; stumpings: number }

export interface MatchContext {
  /** Runs per ball across the whole match (both innings). */
  runsPerBall: number;
  /** Multiplier for competition level (institution 1.0 … national 1.3). */
  levelMultiplier: number;
  won: boolean | null;
}

export interface MatchPerformance {
  matchId: string;
  date: string | Date;
  batting?: BattingPerf | null;
  bowling?: BowlingPerf | null;
  fielding?: FieldingPerf | null;
  context: MatchContext;
}

export interface RatingConfig {
  version: number;
  shrinkageK: number;
  recencyHalfLifeDays: number;
  consistencyWeight: number;
  consistencyWindow: number;
  winBonus: number;
  priors: { batting: number; bowling: number; fielding: number; overall: number };
  scales: { batting: number; bowling: number; fielding: number; overall: number };
  qualification: { minMatches: number; minBattingInnings: number; minBowlingOvers: number };
  weights: {
    wicket: number;
    maiden: number;
    economyPerOver: number;
    catch: number;
    runOut: number;
    stumping: number;
    tempo: number;
    milestone30: number;
    milestone50: number;
    milestone100: number;
  };
}

export const DEFAULT_RATING_CONFIG: RatingConfig = {
  version: 1,
  shrinkageK: 5,
  recencyHalfLifeDays: 365,
  consistencyWeight: 0.15,
  consistencyWindow: 10,
  winBonus: 0.1,
  priors: { batting: 8, bowling: 6, fielding: 1, overall: 12 },
  scales: { batting: 30, bowling: 28, fielding: 8, overall: 45 },
  qualification: { minMatches: 3, minBattingInnings: 3, minBowlingOvers: 5 },
  weights: {
    wicket: 20, maiden: 4, economyPerOver: 2.5, catch: 8, runOut: 10, stumping: 10,
    tempo: 0.5, milestone30: 4, milestone50: 10, milestone100: 25,
  },
};

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const r2 = (x: number) => Math.round(x * 100) / 100;

export interface MatchImpact {
  matchId: string;
  date: number;
  batting: number;
  bowling: number;
  fielding: number;
  total: number;
  battedOrBowled: { batted: boolean; bowled: boolean };
}

export function battingImpact(b: BattingPerf, ctx: MatchContext, cfg: RatingConfig = DEFAULT_RATING_CONFIG): number {
  if (b.balls === 0 && b.runs === 0) return 0;
  const ctxSR = ctx.runsPerBall * 100 || 100;
  const sr = b.balls ? (b.runs / b.balls) * 100 : 0;
  // tempo: bonus/penalty for scoring faster/slower than the match, capped at ±50% of runs
  const tempo = clamp(((sr - ctxSR) / 100) * b.runs * cfg.weights.tempo, -0.5 * b.runs, 0.5 * b.runs);
  let milestone = 0;
  if (b.runs >= 100) milestone = cfg.weights.milestone100;
  else if (b.runs >= 50) milestone = cfg.weights.milestone50;
  else if (b.runs >= 30) milestone = cfg.weights.milestone30;
  return b.runs + tempo + milestone;
}

export function bowlingImpact(b: BowlingPerf, ctx: MatchContext, cfg: RatingConfig = DEFAULT_RATING_CONFIG): number {
  if (b.legalBalls === 0) return 0;
  const overs = b.legalBalls / 6;
  const econ = b.runs / overs;
  const ctxEcon = ctx.runsPerBall * 6 || 6;
  const econBonus = clamp((ctxEcon - econ) * overs * cfg.weights.economyPerOver, -15, 25);
  return b.wickets * cfg.weights.wicket + b.maidens * cfg.weights.maiden + econBonus;
}

export function fieldingImpact(f: FieldingPerf, cfg: RatingConfig = DEFAULT_RATING_CONFIG): number {
  return f.catches * cfg.weights.catch + f.runOuts * cfg.weights.runOut + f.stumpings * cfg.weights.stumping;
}

export function matchImpact(p: MatchPerformance, cfg: RatingConfig = DEFAULT_RATING_CONFIG): MatchImpact {
  const m = p.context.levelMultiplier * (p.context.won ? 1 + cfg.winBonus : 1);
  const batting = p.batting ? battingImpact(p.batting, p.context, cfg) * m : 0;
  const bowling = p.bowling ? bowlingImpact(p.bowling, p.context, cfg) * m : 0;
  const fielding = p.fielding ? fieldingImpact(p.fielding, cfg) * m : 0;
  return {
    matchId: p.matchId,
    date: new Date(p.date).getTime(),
    batting: r2(batting),
    bowling: r2(bowling),
    fielding: r2(fielding),
    total: r2(batting + bowling + fielding),
    battedOrBowled: { batted: !!p.batting && (p.batting.balls > 0 || p.batting.out), bowled: !!p.bowling && p.bowling.legalBalls > 0 },
  };
}

function weightedMean(values: { v: number; t: number }[], now: number, halfLifeDays: number) {
  if (!values.length) return { mean: 0, weightSum: 0 };
  let ws = 0, s = 0;
  for (const { v, t } of values) {
    const ageDays = Math.max(0, (now - t) / 86_400_000);
    const w = Math.pow(0.5, ageDays / halfLifeDays);
    ws += w;
    s += w * v;
  }
  return { mean: s / ws, weightSum: ws };
}

export function consistencyScore(values: number[]): number | null {
  if (values.length < 3) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  if (mean <= 0) return 0;
  const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
  return r2(100 * clamp(1 - sd / mean / 1.5, 0, 1));
}

export interface CategoryRating {
  rating: number;
  confidence: number;
  qualified: boolean;
  breakdown: {
    sample: number;
    rawMean: number;
    prior: number;
    k: number;
    shrunkMean: number;
    scale: number;
    baseRating: number;
    consistency: number | null;
    consistencyWeight: number;
    halfLifeDays: number;
    formulaVersion: number;
    note: string;
  };
}

export interface PlayerRatings {
  batting: CategoryRating;
  bowling: CategoryRating;
  fielding: CategoryRating;
  allRounder: CategoryRating;
  overall: CategoryRating;
  impacts: MatchImpact[];
}

function categoryRating(
  key: 'batting' | 'bowling' | 'fielding' | 'overall',
  samples: { v: number; t: number }[],
  qualified: boolean,
  now: number,
  cfg: RatingConfig,
  note: string,
): CategoryRating {
  const n = samples.length;
  const { mean } = weightedMean(samples, now, cfg.recencyHalfLifeDays);
  const k = cfg.shrinkageK;
  const prior = cfg.priors[key];
  const shrunk = (n * mean + k * prior) / (n + k);
  const scale = cfg.scales[key];
  const base = 100 * (1 - Math.exp(-Math.max(0, shrunk) / scale));
  const recent = [...samples].sort((a, b) => a.t - b.t).slice(-cfg.consistencyWindow).map((s) => s.v);
  const consistency = consistencyScore(recent);
  const rating = consistency === null ? base : (1 - cfg.consistencyWeight) * base + cfg.consistencyWeight * consistency * (base / 100 + 0.5) / 1.5;
  return {
    rating: r2(clamp(rating, 0, 100)),
    confidence: r2(n / (n + k)),
    qualified,
    breakdown: {
      sample: n,
      rawMean: r2(mean),
      prior,
      k,
      shrunkMean: r2(shrunk),
      scale,
      baseRating: r2(base),
      consistency,
      consistencyWeight: cfg.consistencyWeight,
      halfLifeDays: cfg.recencyHalfLifeDays,
      formulaVersion: cfg.version,
      note,
    },
  };
}

export function computeRatings(perfs: MatchPerformance[], cfg: RatingConfig = DEFAULT_RATING_CONFIG, now = Date.now()): PlayerRatings {
  const impacts = perfs.map((p) => matchImpact(p, cfg));
  const matches = impacts.length;
  const batSamples = impacts.filter((i) => i.battedOrBowled.batted).map((i) => ({ v: i.batting, t: i.date }));
  const bowlSamples = impacts.filter((i) => i.battedOrBowled.bowled).map((i) => ({ v: i.bowling, t: i.date }));
  const fieldSamples = impacts.map((i) => ({ v: i.fielding, t: i.date }));
  const allSamples = impacts.map((i) => ({ v: i.total, t: i.date }));
  const ballsBowled = perfs.reduce((s, p) => s + (p.bowling?.legalBalls ?? 0), 0);
  const q = cfg.qualification;
  const batQ = matches >= q.minMatches && batSamples.length >= q.minBattingInnings;
  const bowlQ = matches >= q.minMatches && ballsBowled >= q.minBowlingOvers * 6;
  const batting = categoryRating('batting', batSamples, batQ, now, cfg, 'Runs adjusted for tempo vs match scoring rate, plus milestones');
  const bowling = categoryRating('bowling', bowlSamples, bowlQ, now, cfg, 'Wickets, maidens and economy vs match economy');
  const fielding = categoryRating('fielding', fieldSamples, matches >= q.minMatches, now, cfg, 'Catches, run-outs and stumpings per match');
  const overall = categoryRating('overall', allSamples, matches >= q.minMatches, now, cfg, 'Total match impact (batting + bowling + fielding)');
  const ar = Math.sqrt(batting.rating * bowling.rating);
  const allRounder: CategoryRating = {
    rating: r2(ar),
    confidence: r2(Math.min(batting.confidence, bowling.confidence)),
    qualified: batQ && bowlQ,
    breakdown: {
      ...overall.breakdown,
      baseRating: r2(ar),
      note: `Geometric mean of batting (${batting.rating}) and bowling (${bowling.rating}) — rewards players strong in both`,
    },
  };
  return { batting, bowling, fielding, allRounder, overall, impacts };
}

// ------------------------------------------------------------- analytics helpers

/** Recent Form Index: weighted mean of the last 5 impacts ÷ career mean × 100 (100 = par). */
export function formIndex(impacts: MatchImpact[]): number | null {
  if (impacts.length < 2) return null;
  const sorted = [...impacts].sort((a, b) => a.date - b.date);
  const career = sorted.reduce((s, i) => s + i.total, 0) / sorted.length;
  const last = sorted.slice(-5);
  const weights = last.map((_, idx) => idx + 1);
  const wm = last.reduce((s, i, idx) => s + i.total * weights[idx], 0) / weights.reduce((a, b) => a + b, 0);
  if (career <= 0) return wm > 0 ? 200 : 100;
  return r2((wm / career) * 100);
}

/** Least-squares slope of impact over the last N matches → trend label. */
export function performanceTrend(impacts: MatchImpact[], window = 10): { slope: number | null; label: 'IMPROVING' | 'STABLE' | 'DECLINING' | 'INSUFFICIENT_DATA' } {
  const ys = [...impacts].sort((a, b) => a.date - b.date).slice(-window).map((i) => i.total);
  if (ys.length < 4) return { slope: null, label: 'INSUFFICIENT_DATA' };
  const n = ys.length;
  const xm = (n - 1) / 2;
  const ym = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  ys.forEach((y, x) => { num += (x - xm) * (y - ym); den += (x - xm) ** 2; });
  const slope = r2(num / den);
  const rel = ym > 0 ? slope / ym : slope;
  return { slope, label: rel > 0.05 ? 'IMPROVING' : rel < -0.05 ? 'DECLINING' : 'STABLE' };
}
