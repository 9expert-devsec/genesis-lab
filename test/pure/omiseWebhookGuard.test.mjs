import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isChargeId, isValidWebhookKey } from '@/lib/omiseWebhookGuard';

/** F7 (security round 1): the Omise webhook key check and charge-id shape. */

test('key: fails closed when the secret is unset or empty', () => {
  for (const expected of [undefined, null, '']) {
    assert.equal(isValidWebhookKey('anything', expected), false, `expected=${expected}`);
    assert.equal(isValidWebhookKey('', expected), false, `empty key vs expected=${expected}`);
  }
});

test('key: exact match only; unequal lengths return false without throwing', () => {
  assert.equal(isValidWebhookKey('s3cret-value', 's3cret-value'), true);
  assert.equal(isValidWebhookKey('s3cret-valuE', 's3cret-value'), false);
  assert.equal(isValidWebhookKey('s3cret', 's3cret-value'), false);
  assert.equal(isValidWebhookKey('s3cret-value-and-more', 's3cret-value'), false);
  assert.equal(isValidWebhookKey(null, 's3cret-value'), false);
  assert.equal(isValidWebhookKey(undefined, 's3cret-value'), false);
});

test('key: multi-byte input compares by bytes, not characters', () => {
  // 'é' is 2 bytes; a string of equal CHARACTER length must not throw.
  assert.equal(isValidWebhookKey('aé', 'ab'), false);
});

test('charge id: chrg_ / chrg_test_ + lowercase alphanumerics', () => {
  for (const ok of ['chrg_5xyz1234abcd', 'chrg_test_5xyz1234abcd']) assert.equal(isChargeId(ok), true, ok);
  for (const bad of [
    '', null, undefined, 123, 'rfnd_test_5xyz1234', 'chrg_', 'chrg_test_', 'chrg_ABC123DEF',
    'chrg_test_abc/../../account', 'chrg_test_abc?x=1', ' chrg_test_abc123', 'chrg_test_abc123 ',
  ]) {
    assert.equal(isChargeId(bad), false, String(bad));
  }
});
