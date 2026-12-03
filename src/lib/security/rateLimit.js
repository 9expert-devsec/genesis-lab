import { createHash } from 'node:crypto';

/**
 * Shared fixed-window rate limiter (security round 2, F6/X3). Works across
 * serverless instances: the counters live in MongoDB (`rate_limits`, model
 * src/models/RateLimitCounter.js, store src/lib/security/rateLimitStore.js),
 * one document per (bucket, key, window), removed by a TTL index on
 * `expiresAt`.
 *
 * ALL LIMITS ARE HERE. A registration-route bucket is per route, so one
 * customer's quote request and charge on the same visit do not share a count.
 */
export const RATE_LIMITS = Object.freeze({
  // Registration + charge routes and the career-path submit.
  registrationIp:    { max: 10, windowMs: 60 * 60 * 1000 },
  registrationEmail: { max: 5,  windowMs: 60 * 60 * 1000 },
  // /api/chat (replaces lib/chat/rateLimit.js on that route).
  chatIp:            { max: 30, windowMs: 10 * 60 * 1000 },
  // Contact / lead forms — none exists publicly today; kept so a new one has
  // its limit ready.
  leadIp:            { max: 10, windowMs: 60 * 60 * 1000 },
});

/**
 * The stored key: a short hash, so the collection never holds a raw IP or
 * email address.
 */
export function limiterKey(bucket, value) {
  const digest = createHash('sha256').update(`${bucket}\u0000${String(value)}`).digest('hex').slice(0, 32);
  return `${bucket}:${digest}`;
}

/** Start of the fixed window containing `nowMs`. */
export function windowStartOf(nowMs, windowMs) {
  return Math.floor(nowMs / windowMs) * windowMs;
}

/**
 * Count one hit and decide. `store.increment(id, expiresAt)` must atomically
 * add 1 to the counter document `id` (creating it with `expiresAt` if absent)
 * and return the new count.
 *
 * A missing or empty `value` (no IP, no email) is not counted and is allowed:
 * the limiter never refuses on information it does not have.
 *
 * Fails OPEN on a store error (logged): a database blip must not stop
 * customers registering.
 *
 * @returns {Promise<{ allowed: boolean, count?: number }>}
 */
export async function hitRateLimit({ bucket, limit, value, store, now = Date.now() }) {
  if (value === undefined || value === null || String(value).trim() === '') return { allowed: true };
  const start = windowStartOf(now, limit.windowMs);
  const id = `${limiterKey(bucket, String(value).trim().toLowerCase())}:${start}`;
  try {
    const count = await store.increment(id, new Date(start + limit.windowMs));
    return { allowed: count <= limit.max, count };
  } catch (err) {
    console.error('[rate-limit] store error, allowing request:', err?.message ?? err);
    return { allowed: true };
  }
}

/**
 * The checks every registration/charge route and the career-path submit run:
 * per IP, and per lowercased email when the payload carries one. Refused when
 * EITHER is over its limit.
 */
export async function checkRegistrationLimits({ route, ip, email, store, now = Date.now() }) {
  const byIp = await hitRateLimit({ bucket: `${route}:ip`, limit: RATE_LIMITS.registrationIp, value: ip, store, now });
  if (!byIp.allowed) return { allowed: false, reason: 'ip' };
  const byEmail = await hitRateLimit({ bucket: `${route}:email`, limit: RATE_LIMITS.registrationEmail, value: email, store, now });
  if (!byEmail.allowed) return { allowed: false, reason: 'email' };
  return { allowed: true };
}
