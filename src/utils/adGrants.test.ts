import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AD_GRANT_DAILY_LIMITS, adTopUp, isAdGrantDailyLimited } from '../constants/adGrants';

describe('rewarded ad top-up', () => {
  it('pays a flat hint-video grant while a word hint is still unaffordable', () => {
    assert.deepEqual(adTopUp({ purpose: 'hint', coins: 0 }), { ok: true, grant: 100, target: 25 });
    assert.deepEqual(adTopUp({ purpose: 'hint', coins: 20 }), { ok: true, grant: 100, target: 25 });
    assert.deepEqual(adTopUp({ purpose: 'hint', coins: 25 }), { ok: false, code: 'already_covered' });
  });

  it('covers a hive word or a real stake and rejects a free stake', () => {
    assert.deepEqual(adTopUp({ purpose: 'hive', coins: 40 }), { ok: true, grant: 60, target: 100 });
    assert.deepEqual(adTopUp({ purpose: 'stake', coins: 0, stake: 100 }), {
      ok: true,
      grant: 100,
      target: 100,
    });
    assert.deepEqual(adTopUp({ purpose: 'stake', coins: 0, stake: 0 }), { ok: false, code: 'bad_stake' });
  });

  it('stops after the daily cap for that purpose', () => {
    assert.equal(isAdGrantDailyLimited(AD_GRANT_DAILY_LIMITS.hint - 1, 'hint'), false);
    assert.equal(isAdGrantDailyLimited(AD_GRANT_DAILY_LIMITS.hint, 'hint'), true);
    assert.equal(isAdGrantDailyLimited(AD_GRANT_DAILY_LIMITS.stake, 'stake'), true);
  });
});
