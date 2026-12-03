/**
 * TOTP attempt limit for /api/admin/2fa/verify: at most MAX_ATTEMPTS attempts
 * per admin account per WINDOW_MS. The 6th attempt inside the window is
 * refused WITHOUT checking the code, so a correct code does not get through
 * once the cap is reached.
 *
 * The state lives on the Admin document (`totpFailCount`,
 * `totpFailWindowStart`), so it is shared by every serverless instance — an
 * in-memory counter would reset per instance on Vercel.
 *
 * An attempt RESERVES its slot before the code is checked (compare-and-set on
 * the previous values), so a burst of parallel requests cannot all slip past
 * the cap. A correct code clears the counter (`clearedTotpAttempts`).
 */

export const MAX_ATTEMPTS = 5;
export const WINDOW_MS = 15 * 60 * 1000;

/**
 * Pure decision: given the stored state, may one more attempt run, and what
 * state does that attempt leave behind?
 * @param {{ count?: number|null, windowStart?: Date|string|null }} cur
 * @param {number} nowMs
 */
export function decideTotpAttempt(cur = {}, nowMs = Date.now()) {
  const count = Number(cur?.count) || 0;
  const startMs = cur?.windowStart ? new Date(cur.windowStart).getTime() : NaN;
  const inWindow = Number.isFinite(startMs) && nowMs - startMs < WINDOW_MS;

  if (!inWindow) {
    return { allowed: true, next: { totpFailCount: 1, totpFailWindowStart: new Date(nowMs) } };
  }
  if (count >= MAX_ATTEMPTS) {
    return { allowed: false, retryAfterMs: startMs + WINDOW_MS - nowMs };
  }
  return { allowed: true, next: { totpFailCount: count + 1, totpFailWindowStart: new Date(startMs) } };
}

/**
 * Reserve one attempt. `read()` returns the stored `{ count, windowStart }`
 * (raw values; missing = null). `compareAndSet(prev, next)` writes `next`
 * only if the stored values still equal `prev`, and returns true when it did.
 * Lost races are retried a few times, then refused (fail closed).
 */
export async function reserveTotpAttempt({ read, compareAndSet, now = () => Date.now(), tries = 3 }) {
  for (let i = 0; i < tries; i += 1) {
    const cur = await read();
    const decision = decideTotpAttempt(cur, now());
    if (!decision.allowed) return { allowed: false, retryAfterMs: decision.retryAfterMs };
    if (await compareAndSet(cur, decision.next)) return { allowed: true };
  }
  return { allowed: false, retryAfterMs: WINDOW_MS };
}

/** The state a successful verification leaves behind. */
export function clearedTotpAttempts() {
  return { totpFailCount: 0, totpFailWindowStart: null };
}

/** Mongo filter matching the stored values exactly (missing ≡ null). */
export function totpAttemptFilter(prev = {}) {
  return {
    totpFailCount: prev.count ?? null,
    totpFailWindowStart: prev.windowStart ?? null,
  };
}
