import { timingSafeEqual } from 'node:crypto';

/**
 * Guards for the Omise webhook (src/app/api/webhooks/omise/route.js).
 *
 * Omise signs nothing we verify here; the endpoint is gated by a secret in the
 * webhook URL (`?key=`), compared against OMISE_WEBHOOK_SECRET. The handler
 * then re-fetches the charge from Omise and never trusts the payload's status.
 */

/**
 * Constant-time comparison of the URL key against the configured secret.
 * FAILS CLOSED: an unset or empty secret matches nothing. Unequal lengths
 * return false before timingSafeEqual (which throws on a length mismatch).
 */
export function isValidWebhookKey(provided, expected) {
  if (typeof expected !== 'string' || expected.length === 0) return false;
  if (typeof provided !== 'string' || provided.length === 0) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * An Omise charge id: `chrg_` (+ `test_` in test mode) then lowercase
 * alphanumerics. Anything else is not a charge and is never put into the
 * Omise API path.
 */
export const CHARGE_ID_RE = /^chrg_(?:test_)?[0-9a-z]{6,64}$/;

export function isChargeId(id) {
  return typeof id === 'string' && CHARGE_ID_RE.test(id);
}
