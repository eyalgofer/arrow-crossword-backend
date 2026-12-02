/**
 * One rewarded spin a day.
 * Slice order is clockwise from 12 o'clock and matches the wheel the app draws.
 * Most slices are 50–300; one slice is 500.
 */
export const REWARD_SPIN_WHEEL_FACE = [
  50, 200, 50, 100, 200, 50, 100, 50, 300, 100, 50, 100,
] as const;

export type RewardSpinAmount = (typeof REWARD_SPIN_WHEEL_FACE)[number];

/** Pending spin must be claimed before this TTL (dialog + ad playback). */
export const REWARD_SPIN_TTL_MS = 15 * 60 * 1000;

/** Max spin creates per user inside the rolling window (abuse / DB spam). */
export const REWARD_SPIN_CREATE_LIMIT = 20;

export const REWARD_SPIN_CREATE_WINDOW_MS = 60 * 60 * 1000;

/** Claimed spins that pay out inside one Israel day. */
export const REWARD_SPIN_DAILY_CLAIM_LIMIT = 1;
