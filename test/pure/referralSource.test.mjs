import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  REFERRAL_CHANNELS,
  PAST_CUSTOMER_TYPES,
  REFERRAL_MESSAGES,
  REFERRAL_OTHER_MAX_LENGTH,
  checkSubmittedReferralSource,
  cleanReferralSource,
  emptyReferralSource,
  formatReferralSource,
  isReferralSourceAbsent,
  isReferralSourceComplete,
  referralSourceDisplay,
  referralSourceErrors,
  referralSourceField,
  referralSourceRows,
  selectReferralChannel,
} from '@/lib/registration/referralSource';
import { referralSourceSchema } from '@/lib/schemas/referralSource';
import { NOT_SPECIFIED_LABEL } from '@/lib/orNotSpecified';

/**
 * "รู้จัก 9Expert จากช่องทางใด" — the one module every form, server path and
 * admin screen reads. Keys, order and labels are the spec's.
 */

test('the eight channels, in order, with their labels', () => {
  assert.deepEqual(
    REFERRAL_CHANNELS.map((c) => [c.key, c.label]),
    [
      ['facebook_instagram', 'Facebook / Instagram'],
      ['line', 'LINE'],
      ['google', 'Google'],
      ['tiktok', 'TikTok'],
      ['friend', 'เพื่อนแนะนำ'],
      ['event', 'อีเวนต์'],
      ['other', 'อื่น ๆ'],
      ['past_customer', 'เคยใช้บริการกับ 9Expert มาก่อน'],
    ],
  );
  assert.deepEqual(PAST_CUSTOMER_TYPES.map((t) => t.key), ['self', 'former_company', 'current_company']);
});

test('every plain channel is complete on its own and stores just its key', () => {
  for (const { key, label } of REFERRAL_CHANNELS) {
    if (key === 'other' || key === 'past_customer') continue;
    const value = { channel: key, otherText: '', pastCustomerType: '' };
    assert.equal(isReferralSourceComplete(value), true, key);
    assert.deepEqual(cleanReferralSource(value), { channel: key }, key);
    assert.equal(formatReferralSource(value), label, key);
  }
});

test('other: text required, trimmed, at most 100 characters', () => {
  assert.deepEqual(referralSourceErrors({ channel: 'other', otherText: '   ' }), { otherText: REFERRAL_MESSAGES.otherRequired });
  assert.deepEqual(referralSourceErrors({ channel: 'other' }), { otherText: REFERRAL_MESSAGES.otherRequired });
  assert.deepEqual(
    referralSourceErrors({ channel: 'other', otherText: 'x'.repeat(REFERRAL_OTHER_MAX_LENGTH + 1) }),
    { otherText: REFERRAL_MESSAGES.otherTooLong },
  );
  // 100 after trimming is fine — the cap is on what is stored.
  assert.equal(isReferralSourceComplete({ channel: 'other', otherText: `  ${'x'.repeat(100)}  ` }), true);
  assert.deepEqual(
    cleanReferralSource({ channel: 'other', otherText: '  งานสัมมนา  ', pastCustomerType: 'self' }),
    { channel: 'other', otherText: 'งานสัมมนา' },
    'trimmed, and the past-customer type that does not belong is removed',
  );
  assert.equal(formatReferralSource({ channel: 'other', otherText: 'งานสัมมนา' }), 'อื่น ๆ — งานสัมมนา');
});

test('past_customer: one of the three types required', () => {
  assert.deepEqual(referralSourceErrors({ channel: 'past_customer' }), { pastCustomerType: REFERRAL_MESSAGES.pastCustomerTypeRequired });
  assert.deepEqual(referralSourceErrors({ channel: 'past_customer', pastCustomerType: 'boss' }), { pastCustomerType: REFERRAL_MESSAGES.pastCustomerTypeRequired });
  for (const { key, label } of PAST_CUSTOMER_TYPES) {
    const value = { channel: 'past_customer', pastCustomerType: key, otherText: 'leftover' };
    assert.deepEqual(cleanReferralSource(value), { channel: 'past_customer', pastCustomerType: key }, 'otherText removed');
    assert.equal(formatReferralSource(value), `เคยใช้บริการกับ 9Expert มาก่อน — ${label}`);
  }
});

test('changing the channel clears the previous detail; re-picking keeps it', () => {
  const typed = { channel: 'other', otherText: 'งานสัมมนา', pastCustomerType: '' };
  assert.deepEqual(selectReferralChannel(typed, 'google'), { channel: 'google', otherText: '', pastCustomerType: '' });
  assert.deepEqual(selectReferralChannel(typed, 'other'), typed);
  const past = { channel: 'past_customer', otherText: '', pastCustomerType: 'self' };
  assert.deepEqual(selectReferralChannel(past, 'other'), { channel: 'other', otherText: '', pastCustomerType: '' });
  assert.deepEqual(selectReferralChannel(undefined, 'line'), { channel: 'line', otherText: '', pastCustomerType: '' });
});

test('nothing is preselected: the empty value is absent, required by the form, accepted by the server', () => {
  const empty = emptyReferralSource();
  assert.equal(empty.channel, '');
  for (const v of [undefined, null, empty, { channel: '   ' }]) {
    assert.equal(isReferralSourceAbsent(v), true);
    assert.equal(isReferralSourceComplete(v), false);
    assert.deepEqual(referralSourceErrors(v, { required: true }), { channel: REFERRAL_MESSAGES.channelRequired });
    assert.deepEqual(checkSubmittedReferralSource(v), { ok: true, value: undefined });
    assert.deepEqual(referralSourceField(v), {}, 'absent → no key at all');
  }
});

test('invalid values are refused, never stored', () => {
  for (const v of ['google', 42, ['google'], { channel: 'myspace' }, { channel: 7 }]) {
    const verdict = checkSubmittedReferralSource(v);
    assert.equal(verdict.ok, false, JSON.stringify(v));
    assert.deepEqual(referralSourceField(v), {}, JSON.stringify(v));
  }
  assert.equal(checkSubmittedReferralSource({ channel: 'other', otherText: '' }).ok, false);
  assert.equal(checkSubmittedReferralSource({ channel: 'past_customer' }).ok, false);
});

test('display: label + detail for admins; null when unanswered (the screen says ไม่ได้ระบุ)', () => {
  assert.deepEqual(referralSourceDisplay({ channel: 'friend' }), { label: 'เพื่อนแนะนำ', detail: '' });
  assert.equal(referralSourceDisplay(undefined), null);
  assert.equal(formatReferralSource(undefined), '');
  assert.deepEqual(referralSourceRows({ channel: 'google' }), [{ label: 'ช่องทาง', value: 'Google' }]);
  assert.deepEqual(referralSourceRows({ channel: 'past_customer', pastCustomerType: 'current_company' }), [
    { label: 'ช่องทาง', value: 'เคยใช้บริการกับ 9Expert มาก่อน' },
    { label: 'ลักษณะการใช้บริการ', value: 'เคยใช้บริการในนามบริษัทหรือองค์กรที่อยู่ในปัจจุบัน' },
  ]);
  assert.equal(referralSourceRows(null), null);
  // The placeholder is a display word only — no stored value can be it.
  assert.equal(checkSubmittedReferralSource({ channel: NOT_SPECIFIED_LABEL }).ok, false);
});

test('the zod field: missing → no key, valid → cleaned, invalid → an issue at the sub-path', async () => {
  const { z } = await import('zod');
  const schema = z.object({ referralSource: referralSourceSchema });
  assert.deepEqual(schema.parse({}), {});
  assert.deepEqual(
    schema.parse({ referralSource: { channel: 'tiktok', otherText: 'x', pastCustomerType: 'self' } }),
    { referralSource: { channel: 'tiktok' } },
  );
  const bad = schema.safeParse({ referralSource: { channel: 'other', otherText: ' ' } });
  assert.equal(bad.success, false);
  assert.deepEqual(bad.error.issues.map((i) => [i.path.join('.'), i.message]), [
    ['referralSource.otherText', REFERRAL_MESSAGES.otherRequired],
  ]);
});
