/**
 * The registration lists' ช่องทางที่รู้จัก filter — URL state, one clause.
 *
 * Shared by the Public/In-house, Career Path and Masterclass lists, which the
 * marketing report (/admin/marketing/referral-sources) links into. The value is
 * a channel KEY from lib/registration/referralSource, or `any` — "answered the
 * question at all", which is what a report row that spans every channel counts.
 *
 * Anything else degrades to NO clause — the rule every filter on these lists
 * follows: an unrecognised value shows the unfiltered list, never an empty one.
 *
 * Pure: imports only the pure referralSource module.
 */
import { REFERRAL_CHANNELS, referralChannelLabel } from '@/lib/registration/referralSource';

export const REFERRAL_CHANNEL_PARAM = 'channel';
export const REFERRAL_CHANNEL_ANY = 'any';

const KEYS = REFERRAL_CHANNELS.map((c) => c.key);

/** A usable filter value, or '' for none. */
export function normaliseReferralChannel(value) {
  const v = String(Array.isArray(value) ? value[0] : value ?? '').trim();
  return v === REFERRAL_CHANNEL_ANY || KEYS.includes(v) ? v : '';
}

/** The Mongo clause for a value, as a spreadable object (`{}` for none). */
export function referralChannelClause(value) {
  const v = normaliseReferralChannel(value);
  if (!v) return {};
  if (v === REFERRAL_CHANNEL_ANY) return { 'referralSource.channel': { $in: KEYS } };
  return { 'referralSource.channel': v };
}

/**
 * `pathname` with the current query minus `keys` — the chip's removal link.
 * `searchParams` is anything URLSearchParams accepts (a ReadonlyURLSearchParams,
 * a string, or a plain object of strings).
 */
export function withoutParams(pathname, searchParams, keys) {
  const src = searchParams instanceof URLSearchParams || typeof searchParams === 'string'
    ? searchParams
    : Object.entries(searchParams ?? {}).filter(([, v]) => typeof v === 'string');
  const p = new URLSearchParams(src);
  for (const k of keys) p.delete(k);
  const qs = p.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

/** The chip text, or '' for none. */
export function referralChannelChipLabel(value) {
  const v = normaliseReferralChannel(value);
  if (!v) return '';
  if (v === REFERRAL_CHANNEL_ANY) return 'รู้จัก 9Expert: ตอบแล้วทุกช่องทาง';
  return `รู้จัก 9Expert: ${referralChannelLabel(v)}`;
}
