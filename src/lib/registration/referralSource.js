/**
 * "รู้จัก 9Expert จากช่องทางใด" — the ONE definition of the question every
 * registration form asks, the rule its answer is held to, and the text it is
 * shown as. Pure: no React, no zod, no Mongoose.
 *
 * Readers: the shared form control (components/registration/
 * ReferralSourceField.jsx), the zod field the public / bundle / in-house
 * schemas share (lib/schemas/referralSource.js), the Career Path payload
 * builder, the Masterclass route, and the four admin detail screens. Labels
 * are written here and nowhere else; what is STORED is always the keys.
 *
 * ── NOT `attribution`, NOT `source` ──────────────────────────────────────
 * `attribution` is the automatic UTM / click record the admin screens title
 * "ที่มา", and `source: 'web'` is the system's own channel marker. This is
 * neither: it is what the customer SAYS, asked on the form. The three stay
 * separate fields with separate names.
 *
 * ── STORED SHAPE ─────────────────────────────────────────────────────────
 *   referralSource: { channel, otherText?, pastCustomerType? }
 * `otherText` only beside `channel: 'other'`, `pastCustomerType` only beside
 * `channel: 'past_customer'`. A registration filed before the question existed
 * has NO `referralSource` key at all — never a default, never a placeholder.
 *
 * ── WHO ENFORCES "REQUIRED" ──────────────────────────────────────────────
 * The FORM. The server accepts a MISSING answer and stores it as absent,
 * because a customer whose tab was opened before the deploy cannot see the
 * question — refusing them, above all on a paying flow, would cost a
 * registration for a marketing field. An answer that is PRESENT but invalid
 * (unknown key, `other` without text, `past_customer` without a type) is
 * refused everywhere.
 */

export const REFERRAL_SOURCE_QUESTION = 'รู้จัก 9Expert จากช่องทางใด';
export const REFERRAL_SOURCE_HINT = 'เลือกได้ 1 ข้อ';

/** In display order. */
export const REFERRAL_CHANNELS = Object.freeze([
  Object.freeze({ key: 'facebook_instagram', label: 'Facebook / Instagram' }),
  Object.freeze({ key: 'line', label: 'LINE' }),
  Object.freeze({ key: 'google', label: 'Google' }),
  Object.freeze({ key: 'tiktok', label: 'TikTok' }),
  Object.freeze({ key: 'friend', label: 'เพื่อนแนะนำ' }),
  Object.freeze({ key: 'event', label: 'อีเวนต์' }),
  Object.freeze({ key: 'other', label: 'อื่น ๆ' }),
  Object.freeze({ key: 'past_customer', label: 'เคยใช้บริการกับ 9Expert มาก่อน' }),
]);

export const REFERRAL_OTHER = 'other';
export const REFERRAL_PAST_CUSTOMER = 'past_customer';

export const REFERRAL_OTHER_LABEL = 'โปรดระบุช่องทาง';
export const REFERRAL_OTHER_PLACEHOLDER = 'ระบุช่องทางเพิ่มเติม';
export const REFERRAL_OTHER_MAX_LENGTH = 100;

export const PAST_CUSTOMER_QUESTION = 'ท่านเคยใช้บริการกับ 9Expert ในลักษณะใด';

export const PAST_CUSTOMER_TYPES = Object.freeze([
  Object.freeze({ key: 'self', label: 'เคยเข้าอบรมกับ 9Expert ด้วยตนเอง' }),
  Object.freeze({ key: 'former_company', label: 'เคยเข้าอบรมในนามบริษัทหรือองค์กรที่เคยอยู่' }),
  Object.freeze({ key: 'current_company', label: 'เคยใช้บริการในนามบริษัทหรือองค์กรที่อยู่ในปัจจุบัน' }),
]);

export const REFERRAL_MESSAGES = Object.freeze({
  channelRequired: 'กรุณาเลือกช่องทางที่รู้จัก 9Expert',
  channelInvalid: 'ช่องทางที่รู้จัก 9Expert ไม่ถูกต้อง',
  otherRequired: 'กรุณาระบุช่องทางที่รู้จัก 9Expert',
  otherTooLong: `ระบุช่องทางได้ไม่เกิน ${REFERRAL_OTHER_MAX_LENGTH} ตัวอักษร`,
  pastCustomerTypeRequired: 'กรุณาเลือกลักษณะการใช้บริการกับ 9Expert',
});

const CHANNEL_LABELS = new Map(REFERRAL_CHANNELS.map((c) => [c.key, c.label]));
const PAST_TYPE_LABELS = new Map(PAST_CUSTOMER_TYPES.map((t) => [t.key, t.label]));

/** The form's starting value: nothing selected. */
export function emptyReferralSource() {
  return { channel: '', otherText: '', pastCustomerType: '' };
}

/**
 * The value after the customer picks `channel`. A CHANGE of channel clears
 * both details, so text typed under อื่น ๆ cannot ride along hidden under
 * Google. Re-picking the same channel keeps what is there.
 */
export function selectReferralChannel(prev, channel) {
  const current = prev && typeof prev === 'object' ? prev : {};
  if (current.channel === channel) return { ...emptyReferralSource(), ...current };
  return { ...emptyReferralSource(), channel };
}

const isBlank = (v) => v == null || (typeof v === 'string' && v.trim() === '');

/**
 * True when nothing was answered: no value, or a value with no channel (the
 * form's untouched skeleton). Absent is NOT invalid — see the header.
 */
export function isReferralSourceAbsent(value) {
  if (value == null) return true;
  if (typeof value !== 'object' || Array.isArray(value)) return false;
  return isBlank(value.channel);
}

/**
 * Field-keyed messages for whatever is wrong with `value`; `{}` when it is
 * fine. `required: true` (the form) also reports an absent answer;
 * `required: false` (the server) accepts it.
 *
 * @returns {{ channel?: string, otherText?: string, pastCustomerType?: string }}
 */
export function referralSourceErrors(value, { required = false } = {}) {
  if (isReferralSourceAbsent(value)) {
    return required ? { channel: REFERRAL_MESSAGES.channelRequired } : {};
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    return { channel: REFERRAL_MESSAGES.channelInvalid };
  }
  const { channel } = value;
  if (typeof channel !== 'string' || !CHANNEL_LABELS.has(channel)) {
    return { channel: REFERRAL_MESSAGES.channelInvalid };
  }
  if (channel === REFERRAL_OTHER) {
    if (value.otherText != null && typeof value.otherText !== 'string') {
      return { otherText: REFERRAL_MESSAGES.otherRequired };
    }
    const text = (value.otherText ?? '').trim();
    if (!text) return { otherText: REFERRAL_MESSAGES.otherRequired };
    if (text.length > REFERRAL_OTHER_MAX_LENGTH) return { otherText: REFERRAL_MESSAGES.otherTooLong };
  }
  if (channel === REFERRAL_PAST_CUSTOMER && !PAST_TYPE_LABELS.has(value.pastCustomerType)) {
    return { pastCustomerType: REFERRAL_MESSAGES.pastCustomerTypeRequired };
  }
  return {};
}

/** The form's gate: answered, and answered completely. */
export function isReferralSourceComplete(value) {
  return Object.keys(referralSourceErrors(value, { required: true })).length === 0;
}

/**
 * The value to STORE: keys only, trimmed, with the detail that does not belong
 * to the chosen channel removed. `undefined` for an absent or invalid answer —
 * callers refuse invalid ones first (see `checkSubmittedReferralSource`).
 */
export function cleanReferralSource(value) {
  if (isReferralSourceAbsent(value)) return undefined;
  if (Object.keys(referralSourceErrors(value)).length) return undefined;
  const { channel } = value;
  if (channel === REFERRAL_OTHER) return { channel, otherText: value.otherText.trim() };
  if (channel === REFERRAL_PAST_CUSTOMER) return { channel, pastCustomerType: value.pastCustomerType };
  return { channel };
}

/**
 * The server's verdict on a submitted value.
 *   absent  → { ok: true,  value: undefined }  (stored as no key)
 *   valid   → { ok: true,  value: <cleaned> }
 *   invalid → { ok: false, errors }
 */
export function checkSubmittedReferralSource(value) {
  const errors = referralSourceErrors(value);
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: cleanReferralSource(value) };
}

/** `{ referralSource }` for a valid answer, `{}` otherwise — for a create spread. */
export function referralSourceField(value) {
  const cleaned = cleanReferralSource(value);
  return cleaned ? { referralSource: cleaned } : {};
}

export function referralChannelLabel(key) {
  return CHANNEL_LABELS.get(key) ?? '';
}

export function pastCustomerTypeLabel(key) {
  return PAST_TYPE_LABELS.get(key) ?? '';
}

/**
 * What a reader shows: `{ label, detail }`, or null when there is no answer
 * (the caller renders its own "ไม่ได้ระบุ" — never stored). `detail` is the
 * typed text or the past-customer type, '' when the channel has none.
 *
 * A stored value that no longer matches the rules (a key retired later) still
 * shows what it can: an unknown key is shown as the key itself rather than
 * hidden, so an admin never reads a real answer as "not specified".
 */
export function referralSourceDisplay(value) {
  if (isReferralSourceAbsent(value) || typeof value !== 'object') return null;
  const channel = String(value.channel);
  const label = referralChannelLabel(channel) || channel;
  let detail = '';
  if (channel === REFERRAL_OTHER) detail = String(value.otherText ?? '').trim();
  else if (channel === REFERRAL_PAST_CUSTOMER) {
    detail = pastCustomerTypeLabel(value.pastCustomerType) || String(value.pastCustomerType ?? '');
  }
  return { label, detail };
}

export const REFERRAL_CHANNEL_ROW_LABEL = 'ช่องทาง';
const DETAIL_ROW_LABELS = Object.freeze({
  [REFERRAL_OTHER]: 'ช่องทางที่ระบุ',
  [REFERRAL_PAST_CUSTOMER]: 'ลักษณะการใช้บริการ',
});

/**
 * The admin screens' rows: `[{ label, value }]` — the channel, then its detail
 * when it has one — or null when unanswered (the screen shows the shared
 * NOT_SPECIFIED_LABEL; that word is never stored).
 */
export function referralSourceRows(value) {
  const shown = referralSourceDisplay(value);
  if (!shown) return null;
  const rows = [{ label: REFERRAL_CHANNEL_ROW_LABEL, value: shown.label }];
  const detailLabel = DETAIL_ROW_LABELS[value.channel];
  if (detailLabel && shown.detail) rows.push({ label: detailLabel, value: shown.detail });
  return rows;
}

/** One line: `Google`, `อื่น ๆ — งานสัมมนา`, or '' when unanswered. */
export function formatReferralSource(value) {
  const shown = referralSourceDisplay(value);
  if (!shown) return '';
  return shown.detail ? `${shown.label} — ${shown.detail}` : shown.label;
}
