import { WORD_HINT_COST } from './daily';
import { MATCH_STAKES } from './stakes';
import { HIVE_WORD_COST } from '../utils/hive';

export const AD_GRANT_PURPOSES = ['hint', 'hive', 'stake'] as const;

export type AdGrantPurpose = (typeof AD_GRANT_PURPOSES)[number];

/** Flat coins a hint video pays. One word hint is 25, so 100 is four of them. */
export const HINT_AD_GRANT = 100;

/** How many rewarded top-ups of each kind a player can take in one Israel day. */
export const AD_GRANT_DAILY_LIMITS: Record<AdGrantPurpose, number> = {
  hint: 5,
  hive: 10,
  stake: 6,
};

/** Stakes a video can cover. Friendly (0) is not a top-up. */
export const AD_GRANT_STAKES = MATCH_STAKES.filter((stake) => stake > 0);

export type AdTopUp =
  | { ok: true; grant: number; target: number }
  | { ok: false; code: 'already_covered' | 'bad_stake' };

/**
 * Coins a rewarded video adds.
 * A hint video pays HINT_AD_GRANT while the player is still short of one word hint.
 * Hive and stake videos cover only the shortfall for that action.
 */
export function adTopUp(args: {
  purpose: AdGrantPurpose;
  coins: number;
  stake?: number;
}): AdTopUp {
  const coins = Math.max(0, Math.floor(args.coins) || 0);

  if (args.purpose === 'stake') {
    const stake = args.stake;
    if (stake == null || !AD_GRANT_STAKES.includes(stake as (typeof AD_GRANT_STAKES)[number])) {
      return { ok: false, code: 'bad_stake' };
    }
    if (coins >= stake) return { ok: false, code: 'already_covered' };
    return { ok: true, grant: stake - coins, target: stake };
  }

  if (args.purpose === 'hint') {
    if (coins >= WORD_HINT_COST) return { ok: false, code: 'already_covered' };
    return { ok: true, grant: HINT_AD_GRANT, target: WORD_HINT_COST };
  }

  if (coins >= HIVE_WORD_COST) return { ok: false, code: 'already_covered' };
  return { ok: true, grant: HIVE_WORD_COST - coins, target: HIVE_WORD_COST };
}

export function isAdGrantDailyLimited(grantsToday: number, purpose: AdGrantPurpose): boolean {
  return grantsToday >= AD_GRANT_DAILY_LIMITS[purpose];
}
