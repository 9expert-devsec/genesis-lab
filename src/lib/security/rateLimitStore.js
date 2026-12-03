import 'server-only';
import { dbConnect } from '@/lib/db/connect';
import RateLimitCounter from '@/models/RateLimitCounter';
import { RATE_LIMITS, checkRegistrationLimits, hitRateLimit } from '@/lib/security/rateLimit';

/**
 * The MongoDB store for lib/security/rateLimit.js: one atomic upsert per hit.
 * Two first hits racing on a new window can collide on `_id` (E11000); the
 * loser simply retries the `$inc`, which then finds the document.
 */
export const mongoRateLimitStore = {
  async increment(id, expiresAt) {
    await dbConnect();
    const op = () => RateLimitCounter.findOneAndUpdate(
      { _id: id },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt } },
      { upsert: true, new: true, lean: true }
    );
    try {
      return (await op()).count;
    } catch (err) {
      if (err?.code === 11000) return (await op()).count;
      throw err;
    }
  },
};

/**
 * The client IP — the SAME source the requestMeta capture records
 * (`forwarded_for` = the `x-forwarded-for` header; on Vercel a single hop, the
 * connecting IP): its first entry, with `x-real-ip` as the fallback, exactly as
 * the registration routes' own `ipAddress` is derived.
 */
export function clientIpFrom(headers) {
  const get = (name) => (typeof headers?.get === 'function' ? headers.get(name) : null);
  const fwd = String(get('x-forwarded-for') ?? '').split(',')[0].trim();
  return fwd || String(get('x-real-ip') ?? '').trim() || null;
}

/** Per-IP + per-email limits for one registration/charge route. */
export function registrationLimits({ route, headers, email }) {
  return checkRegistrationLimits({ route, ip: clientIpFrom(headers), email, store: mongoRateLimitStore });
}

/** Per-IP limit for /api/chat. */
export function chatLimit({ headers }) {
  return hitRateLimit({ bucket: 'chat:ip', limit: RATE_LIMITS.chatIp, value: clientIpFrom(headers), store: mongoRateLimitStore });
}
