import { AD_GRANT_PURPOSES, AdGrantPurpose, adTopUp, isAdGrantDailyLimited } from '../constants/adGrants';
import { AdCoinGrant } from '../models/AdCoinGrant';
import { User } from '../models/User';
import { dailyGameDateString } from '../utils/dailyClock';

function isPurpose(value: unknown): value is AdGrantPurpose {
  return typeof value === 'string' && (AD_GRANT_PURPOSES as readonly string[]).includes(value);
}

/**
 * Credit a hint video, or the shortfall for one hive word or match stake, after a rewarded ad.
 * The client does not choose the amount.
 */
export async function grantAdCoins(args: {
  firebaseUid: string;
  purpose: unknown;
  stake?: unknown;
}): Promise<{ status: number; body: object }> {
  if (!isPurpose(args.purpose)) {
    return { status: 400, body: { error: 'Invalid ad grant', code: 'bad_purpose' } };
  }

  const user = await User.findOne({ firebaseUid: args.firebaseUid }).select('_id coins');
  if (!user) {
    return { status: 404, body: { error: 'User not found' } };
  }

  const stake = typeof args.stake === 'number' ? args.stake : undefined;
  const topUp = adTopUp({ purpose: args.purpose, coins: user.coins ?? 0, stake });
  if (!topUp.ok) {
    const status = topUp.code === 'bad_stake' ? 400 : 409;
    return { status, body: { error: 'Ad grant not available', code: topUp.code, coins: user.coins } };
  }

  const dayKey = dailyGameDateString();
  const grantsToday = await AdCoinGrant.countDocuments({
    userId: user._id,
    purpose: args.purpose,
    dayKey,
  });
  if (isAdGrantDailyLimited(grantsToday, args.purpose)) {
    return {
      status: 429,
      body: {
        error: 'Daily ad grant limit reached',
        code: 'ad_grant_daily_limit',
        coins: user.coins,
      },
    };
  }

  const credited = await User.findOneAndUpdate(
    { _id: user._id, coins: { $lt: topUp.target } },
    { $inc: { coins: topUp.grant } },
    { new: true }
  ).select('coins');

  if (!credited) {
    const current = await User.findById(user._id).select('coins');
    return {
      status: 409,
      body: {
        error: 'Ad grant not available',
        code: 'already_covered',
        coins: current?.coins ?? user.coins,
      },
    };
  }

  await AdCoinGrant.create({
    userId: user._id,
    purpose: args.purpose,
    amount: topUp.grant,
    dayKey,
  });

  return {
    status: 200,
    body: {
      coins: credited.coins,
      granted: topUp.grant,
      purpose: args.purpose,
    },
  };
}
