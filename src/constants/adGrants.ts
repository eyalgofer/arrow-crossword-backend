import { WORD_HINT_COST } from './daily';
import { MATCH_STAKES } from './stakes';
import { HIVE_WORD_COST } from '../utils/hive';

export const AD_GRANT_PURPOSES = ['hint', 'hive', 'stake'] as const;

export type AdGrantPurpose = (typeof AD_GRANT_PURPOSES)[number];

/** How many rewarded top-ups of each kind a player can take in one Israel day. */
export const AD_GRANT_DAILY_LIMITS: Record<AdGrantPurpose, number> = {
  hint: 20,
  hive: 10,
  stake: 6,
};

/** Stakes a video can cover. Friendly (0) is not a top-up. */
export const AD_GRANT_STAKES = MATCH_STAKES.filter((stake) => stake > 0);

export type AdTopUp =
  | { ok: true; grant: number; target: number }
  | { ok: false; code: 'already_covered' | 'bad_stake' };

/**
 * Coins a rewarded video adds so the player can afford exactly one action.
 * The grant is the shortfall, never a surplus.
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

  const target = args.purpose === 'hive' ? HIVE_WORD_COST : WORD_HINT_COST;
  if (coins >= target) return { ok: false, code: 'already_covered' };
  return { ok: true, grant: target - coins, target };
}

export function isAdGrantDailyLimited(grantsToday: number, purpose: AdGrantPurpose): boolean {
  return grantsToday >= AD_GRANT_DAILY_LIMITS[purpose];
}
