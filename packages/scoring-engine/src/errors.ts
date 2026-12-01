export type ScoringErrorCode =
  | 'INVALID_CONFIG'
  | 'INVALID_EVENT'
  | 'MATCH_NOT_LIVE'
  | 'MATCH_FINISHED'
  | 'INNINGS_NOT_IN_PROGRESS'
  | 'NEW_BATTER_REQUIRED'
  | 'NEW_BOWLER_REQUIRED'
  | 'NO_NEW_BATTER_EXPECTED'
  | 'NO_NEW_OVER_EXPECTED'
  | 'INVALID_PLAYER'
  | 'CONSECUTIVE_OVERS'
  | 'BOWLER_QUOTA_EXCEEDED'
  | 'INVALID_RUNS'
  | 'INVALID_DISMISSAL';

export class ScoringError extends Error {
  constructor(
    public readonly code: ScoringErrorCode,
    message: string,
    public readonly eventIndex?: number,
  ) {
    super(message);
    this.name = 'ScoringError';
  }
}
