import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canUsePaymentTestRoute, isPaymentTestEnv } from '@/lib/registration/paymentTestGate';

/**
 * F3 (security round 1): the payment-TEST "mark paid" routes open only when ALL
 * four conditions hold. Each condition alone, when false, must close the gate —
 * the routes map a closed gate to 404 (wiring: test/fs/securityRound1Guards).
 */

const OPEN_ENV = Object.freeze({
  PAYMENT_TEST_MODE: 'true',
  VERCEL_ENV: 'preview',
  OMISE_SECRET_KEY: 'skey_test_abc123',
});
const ADMIN = Object.freeze({ user: { email: 'admin@example.test' } });

test('all four conditions hold → open', () => {
  assert.equal(canUsePaymentTestRoute({ env: OPEN_ENV, session: ADMIN }), true);
  assert.equal(canUsePaymentTestRoute({ env: { ...OPEN_ENV, VERCEL_ENV: undefined }, session: ADMIN }), true, 'local dev (no VERCEL_ENV) is allowed');
});

test('1. PAYMENT_TEST_MODE not exactly "true" → closed', () => {
  for (const v of [undefined, '', 'false', 'TRUE', '1', 'yes']) {
    assert.equal(canUsePaymentTestRoute({ env: { ...OPEN_ENV, PAYMENT_TEST_MODE: v }, session: ADMIN }), false, `PAYMENT_TEST_MODE=${v}`);
  }
});

test('2. the production deployment → closed, even with every other condition met', () => {
  assert.equal(canUsePaymentTestRoute({ env: { ...OPEN_ENV, VERCEL_ENV: 'production' }, session: ADMIN }), false);
});

test('3. an Omise key that is not a TEST secret key → closed', () => {
  for (const v of [undefined, '', 'skey_live_abc123', 'pkey_test_abc123', ' skey_test_abc', 'SKEY_TEST_abc']) {
    assert.equal(canUsePaymentTestRoute({ env: { ...OPEN_ENV, OMISE_SECRET_KEY: v }, session: ADMIN }), false, `OMISE_SECRET_KEY=${v}`);
  }
});

test('4. no admin session → closed', () => {
  for (const s of [null, undefined, {}, { user: null }]) {
    assert.equal(canUsePaymentTestRoute({ env: OPEN_ENV, session: s }), false, `session=${JSON.stringify(s)}`);
  }
});

test('isPaymentTestEnv is the env half alone (no session)', () => {
  assert.equal(isPaymentTestEnv(OPEN_ENV), true);
  assert.equal(isPaymentTestEnv({ ...OPEN_ENV, VERCEL_ENV: 'production' }), false);
  assert.equal(isPaymentTestEnv({}), false);
  assert.equal(isPaymentTestEnv(), false);
});
