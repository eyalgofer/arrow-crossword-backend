import { PRO_ENTITLEMENT_ID } from '../constants/subscription';
import { dailyHintLimitFor, isProActive } from '../constants/daily';
import { User } from '../models/User';

const LIFETIME_YEARS = 100;

export function proUntilFromExpiration(
  expirationMs: number | null | undefined,
  now: Date = new Date()
): Date | null {
  if (expirationMs == null) {
    const lifetime = new Date(now);
    lifetime.setUTCFullYear(lifetime.getUTCFullYear() + LIFETIME_YEARS);
    return lifetime;
  }
  if (!Number.isFinite(expirationMs)) return null;
  return new Date(expirationMs);
}

export function isRevenueCatWebhookAuthorized(header: string | undefined): boolean {
  const expected = process.env.REVENUECAT_WEBHOOK_AUTHORIZATION?.trim();
  if (!expected || !header) return false;
  return header === expected || header === `Bearer ${expected}`;
}

function subscriptionBody(proUntil: Date | null | undefined, configured: boolean) {
  const until = proUntil ?? null;
  return {
    configured,
    pro: isProActive(until),
    proUntil: until ? until.toISOString() : null,
    hintLimit: dailyHintLimitFor(until),
  };
}

async function storeProUntil(firebaseUid: string, proUntil: Date | null): Promise<void> {
  await User.updateOne({ firebaseUid }, { $set: { proUntil } });
}

/**
 * Ask RevenueCat whether this Firebase user has an active Pro entitlement.
 * Without REVENUECAT_SECRET_API_KEY the stored expiry is left unchanged.
 */
export async function refreshProFromRevenueCat(
  firebaseUid: string
): Promise<{ status: number; body: object }> {
  const secret = process.env.REVENUECAT_SECRET_API_KEY?.trim();
  const user = await User.findOne({ firebaseUid }).select('_id proUntil');
  if (!user) {
    return { status: 404, body: { error: 'User not found' } };
  }
  if (!secret) {
    return { status: 200, body: subscriptionBody(user.proUntil, false) };
  }

  const response = await fetch(
    `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(firebaseUid)}`,
    {
      headers: {
        Authorization: `Bearer ${secret}`,
        Accept: 'application/json',
      },
    }
  );

  if (response.status === 404) {
    await storeProUntil(firebaseUid, null);
    return { status: 200, body: subscriptionBody(null, true) };
  }
  if (!response.ok) {
    return { status: 502, body: { error: 'Subscription check failed', configured: true } };
  }

  const payload = (await response.json()) as {
    subscriber?: { entitlements?: Record<string, { expires_date?: string | null }> };
  };
  const entitlement = payload.subscriber?.entitlements?.[PRO_ENTITLEMENT_ID];
  let proUntil: Date | null = null;
  if (entitlement) {
    if (entitlement.expires_date == null) {
      proUntil = proUntilFromExpiration(null);
    } else {
      const parsed = new Date(entitlement.expires_date);
      proUntil = Number.isNaN(parsed.getTime()) ? null : parsed;
    }
  }
  await storeProUntil(firebaseUid, proUntil);
  return { status: 200, body: subscriptionBody(proUntil, true) };
}

interface RevenueCatEvent {
  type?: string;
  app_user_id?: string;
  entitlement_id?: string | null;
  entitlement_ids?: string[] | null;
  expiration_at_ms?: number | null;
}

function eventIncludesPro(event: RevenueCatEvent): boolean {
  if (event.entitlement_id === PRO_ENTITLEMENT_ID) return true;
  return Array.isArray(event.entitlement_ids) && event.entitlement_ids.includes(PRO_ENTITLEMENT_ID);
}

/** Apply a RevenueCat webhook event to the matching user. Unknown users are ignored. */
export async function applyRevenueCatEvent(event: RevenueCatEvent): Promise<void> {
  const firebaseUid = event.app_user_id?.trim();
  if (!firebaseUid || !eventIncludesPro(event)) return;

  const user = await User.findOne({ firebaseUid }).select('_id');
  if (!user) return;

  if (event.type === 'EXPIRATION') {
    const ended = typeof event.expiration_at_ms === 'number'
      ? new Date(event.expiration_at_ms)
      : new Date();
    await storeProUntil(firebaseUid, ended);
    return;
  }

  await storeProUntil(firebaseUid, proUntilFromExpiration(event.expiration_at_ms));
}
