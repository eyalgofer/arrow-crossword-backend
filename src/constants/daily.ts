/** Bonus coins for the first user to complete a given day's daily puzzle. */
export const FIRST_DAILY_SOLVER_BONUS = 100;

/** Overnight #1 prize for the fastest solver of yesterday's daily (credited at midnight). */
export const OVERNIGHT_DAILY_PRIZE_COINS = 500;

/** Israel local hour (0–23) when the overnight #1 winner push is sent. */
export const OVERNIGHT_PRIZE_PUSH_HOUR_ISRAEL = 9;

/** Successful hint purchases allowed on today's daily puzzle. */
export const DAILY_HINT_LIMIT = 5;

/** Extra daily hints included with an active Pro subscription. */
export const PRO_EXTRA_DAILY_HINTS = 3;

/**
 * Most coins a finished puzzle can pay.
 * One letter hint, so solving does not refill the wallet.
 */
export const COMPLETION_COIN_CAP = 5;

export const LETTER_HINT_COST = 5;
export const WORD_HINT_COST = 25;

export function completionCoinReward(stored: number): number {
  if (!Number.isFinite(stored) || stored <= 0) return 0;
  return Math.min(Math.floor(stored), COMPLETION_COIN_CAP);
}

export function isProActive(proUntil: Date | null | undefined, now: Date = new Date()): boolean {
  return proUntil instanceof Date && !Number.isNaN(proUntil.getTime()) && proUntil.getTime() > now.getTime();
}

export function dailyHintLimitFor(proUntil: Date | null | undefined, now: Date = new Date()): number {
  return DAILY_HINT_LIMIT + (isProActive(proUntil, now) ? PRO_EXTRA_DAILY_HINTS : 0);
}

export type DailyHintType = 'letter' | 'word';

export function dailyHintCost(type: unknown): number | null {
  if (type === 'letter') return LETTER_HINT_COST;
  if (type === 'word') return WORD_HINT_COST;
  return null;
}
