import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  REWARD_SPIN_CREATE_LIMIT,
  REWARD_SPIN_DAILY_CLAIM_LIMIT,
  REWARD_SPIN_TTL_MS,
  REWARD_SPIN_WHEEL_FACE,
} from '../constants/rewardSpins';
import {
  isRewardSpinCreateRateLimited,
  isRewardSpinDailyClaimed,
  isRewardSpinExpired,
  pickRewardSpinSlice,
  rewardSpinCreateWindowStart,
  rewardSpinExpiresAt,
} from './rewardSpins';

describe('reward spin wheel', () => {
  it('matches the 12-slice face, mostly 50 to 300', () => {
    assert.deepEqual([...REWARD_SPIN_WHEEL_FACE], [
      50, 100, 100, 50, 200, 200, 500, 50, 100, 100, 200, 300,
    ]);
  });

  it('picks amount from the chosen slice only', () => {
    const picked = pickRewardSpinSlice(REWARD_SPIN_WHEEL_FACE, () => 10);
    assert.deepEqual(picked, { sliceIndex: 10, amount: 200 });
  });

  it('allows one claimed spin per day', () => {
    assert.equal(isRewardSpinDailyClaimed(REWARD_SPIN_DAILY_CLAIM_LIMIT - 1), false);
    assert.equal(isRewardSpinDailyClaimed(REWARD_SPIN_DAILY_CLAIM_LIMIT), true);
  });

  it('rejects an out-of-range picker', () => {
    assert.throws(() => pickRewardSpinSlice(REWARD_SPIN_WHEEL_FACE, () => 12));
  });
});

describe('reward spin expiry and rate limit', () => {
  it('expires after the configured TTL', () => {
    const createdAt = new Date('2026-10-13T12:00:00.000Z');
    const expiresAt = rewardSpinExpiresAt(createdAt);
    assert.equal(expiresAt.toISOString(), '2026-10-13T12:15:00.000Z');
    assert.equal(REWARD_SPIN_TTL_MS, 15 * 60 * 1000);
    assert.equal(isRewardSpinExpired(expiresAt, new Date('2026-10-13T12:14:59.999Z')), false);
    assert.equal(isRewardSpinExpired(expiresAt, new Date('2026-10-13T12:15:00.000Z')), true);
  });

  it('rate-limits when the create window is full', () => {
    assert.equal(isRewardSpinCreateRateLimited(REWARD_SPIN_CREATE_LIMIT - 1), false);
    assert.equal(isRewardSpinCreateRateLimited(REWARD_SPIN_CREATE_LIMIT), true);
    const now = new Date('2026-10-13T12:00:00.000Z');
    assert.equal(
      rewardSpinCreateWindowStart(now).toISOString(),
      '2026-10-13T11:00:00.000Z'
    );
  });
});
