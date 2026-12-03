import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSource } from '../sourceScan.mjs';
import {
  RATE_LIMITS,
  checkRegistrationLimits,
  hitRateLimit,
  limiterKey,
  windowStartOf,
} from '@/lib/security/rateLimit';

/**
 * Security round 2, section B (F6, X3): the shared fixed-window limiter. The
 * store here behaves like the Mongo upsert ($inc with $setOnInsert expiresAt):
 * one counter per id, created on first hit.
 */
function memoryStore() {
  const docs = new Map();
  return {
    docs,
    async increment(id, expiresAt) {
      const d = docs.get(id) ?? { count: 0, expiresAt };
      d.count += 1;
      docs.set(id, d);
      return d.count;
    },
  };
}

test('limits: registration 10/h per IP + 5/h per email, chat 30/10min, lead 10/h — all in one object', () => {
  assert.deepEqual(RATE_LIMITS.registrationIp, { max: 10, windowMs: 3600000 });
  assert.deepEqual(RATE_LIMITS.registrationEmail, { max: 5, windowMs: 3600000 });
  assert.deepEqual(RATE_LIMITS.chatIp, { max: 30, windowMs: 600000 });
  assert.deepEqual(RATE_LIMITS.leadIp, { max: 10, windowMs: 3600000 });
});

test('request N+1 inside the window is refused; the first request after the window is allowed', async () => {
  const store = memoryStore();
  const limit = { max: 10, windowMs: 3600000 };
  const t0 = Date.parse('2026-12-03T10:00:00Z');
  for (let i = 1; i <= 10; i += 1) {
    const r = await hitRateLimit({ bucket: 'public:ip', limit, value: '203.0.113.7', store, now: t0 + i * 1000 });
    assert.equal(r.allowed, true, `request ${i}`);
  }
  const over = await hitRateLimit({ bucket: 'public:ip', limit, value: '203.0.113.7', store, now: t0 + 20000 });
  assert.equal(over.allowed, false, 'request 11 inside the window');
  const next = await hitRateLimit({ bucket: 'public:ip', limit, value: '203.0.113.7', store, now: t0 + 3600000 });
  assert.equal(next.allowed, true, 'first request of the next window');
});

test('per-email: the 6th from the same address (any case) is refused; other addresses are not affected', async () => {
  const store = memoryStore();
  const now = Date.parse('2026-12-03T10:00:00Z');
  for (let i = 0; i < 5; i += 1) {
    const r = await checkRegistrationLimits({ route: 'public', ip: `198.51.100.${i}`, email: i % 2 ? 'A@Example.com' : 'a@example.com', store, now });
    assert.equal(r.allowed, true, `#${i + 1}`);
  }
  const sixth = await checkRegistrationLimits({ route: 'public', ip: '198.51.100.99', email: 'a@EXAMPLE.com', store, now });
  assert.deepEqual(sixth, { allowed: false, reason: 'email' });
  const other = await checkRegistrationLimits({ route: 'public', ip: '198.51.100.98', email: 'b@example.com', store, now });
  assert.equal(other.allowed, true);
});

test('buckets are per route: a quote and a charge from one IP do not share a count', async () => {
  const store = memoryStore();
  const now = Date.parse('2026-12-03T10:00:00Z');
  for (let i = 0; i < 10; i += 1) await checkRegistrationLimits({ route: 'public', ip: '192.0.2.1', email: null, store, now });
  assert.equal((await checkRegistrationLimits({ route: 'public', ip: '192.0.2.1', email: null, store, now })).allowed, false);
  assert.equal((await checkRegistrationLimits({ route: 'public_charge', ip: '192.0.2.1', email: null, store, now })).allowed, true);
});

test('no IP / no email is not counted and not refused; a store error fails OPEN', async () => {
  const store = memoryStore();
  assert.deepEqual(await hitRateLimit({ bucket: 'x', limit: { max: 0, windowMs: 1000 }, value: '', store }), { allowed: true });
  assert.deepEqual(await hitRateLimit({ bucket: 'x', limit: { max: 0, windowMs: 1000 }, value: null, store }), { allowed: true });
  assert.equal(store.docs.size, 0);
  const broken = { increment: async () => { throw new Error('db down'); } };
  const r = await hitRateLimit({ bucket: 'x', limit: { max: 1, windowMs: 1000 }, value: '1.2.3.4', store: broken });
  assert.equal(r.allowed, true);
});

test('stored keys never contain the raw IP or email; windows are fixed', () => {
  const k = limiterKey('public:email', 'someone@example.com');
  assert.doesNotMatch(k, /someone|example|@/);
  assert.match(k, /^public:email:[0-9a-f]{32}$/);
  assert.equal(windowStartOf(Date.parse('2026-12-03T10:59:59Z'), 3600000), Date.parse('2026-12-03T10:00:00Z'));
});

// ── Wiring ──────────────────────────────────────────────────────────────────
test('the model has a TTL index on expiresAt and the store is an atomic upsert', () => {
  const { code } = readSource('src/models/RateLimitCounter.js');
  assert.match(code, /index\(\{ expiresAt: 1 \}, \{ expireAfterSeconds: 0 \}\)/);
  assert.match(code, /collection: 'rate_limits'/);
  const store = readSource('src/lib/security/rateLimitStore.js').code;
  assert.match(store, /\$inc: \{ count: 1 \}, \$setOnInsert: \{ expiresAt \}/);
  assert.match(store, /upsert: true/);
  assert.match(store, /get\('x-forwarded-for'\)/, 'IP derivation is not the requestMeta source');
});

test('every registration/charge route and the career-path submit check registrationLimits before writing', () => {
  const sites = [
    ['src/app/api/registration/public/route.js', "route: 'public'", 'RegisterPublic.create('],
    ['src/app/api/registration/public/charge/route.js', "route: 'public_charge'", 'createPaidRegistration('],
    ['src/app/api/registration/inhouse/route.js', "route: 'inhouse'", 'RegisterInhouse.create('],
    // The bundle's RegisterPublic.create sits in a helper ABOVE the handler; the
    // handler's own write step is ordering the legs for that helper.
    ['src/app/api/registration/bundle/route.js', "route: 'bundle'", 'orderLegsMarkerLast('],
    ['src/app/api/masterclass/register/route.js', "route: 'masterclass'", 'MasterclassRegistration.create('],
    ['src/app/api/masterclass/register/charge/route.js', "route: 'masterclass_charge'", 'createCardCharge'],
    ['src/lib/actions/career-path-registrations.js', "route: 'career_path'", 'CareerPathRegistration.create('],
  ];
  for (const [rel, route, write] of sites) {
    const { code } = readSource(rel);
    const at = code.indexOf(`registrationLimits({ ${route}`);
    assert.notEqual(at, -1, `${rel}: no registrationLimits for ${route}`);
    const w = code.indexOf(write);
    if (w !== -1) assert.ok(at < w, `${rel}: written before the limit`);
  }
});

test('/api/chat uses the shared limiter, not the per-instance one; the 429 keeps its existing code and message', () => {
  const { code, withImports } = readSource('src/app/api/chat/route.js');
  assert.match(code, /await chatLimit\(\{ headers: headersList \}\)/);
  assert.doesNotMatch(withImports, /lib\/chat\/rateLimit/);
  assert.match(code, /'rate_limited',\s*'ส่งข้อความถี่เกินไป กรุณารอสักครู่แล้วลองใหม่',\s*429/);
});
