import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ATTEMPTS,
  WINDOW_MS,
  clearedTotpAttempts,
  decideTotpAttempt,
  reserveTotpAttempt,
  totpAttemptFilter,
} from '@/lib/auth/totpAttemptLimit';

/**
 * F11 (security round 1): /api/admin/2fa/verify allows 5 attempts per admin per
 * 15 minutes. An attempt reserves its slot BEFORE the code is checked, so the
 * 6th attempt in the window is refused even when its code is correct.
 *
 * The store below behaves like the Admin document under the route's
 * compare-and-set (`updateOne({ _id, ...totpAttemptFilter(prev) }, { $set })`):
 * a write lands only if the stored values still equal what was read.
 */
function makeStore(initial = { count: null, windowStart: null }) {
  const doc = { ...initial };
  const same = (a, b) => (a == null && b == null) || (a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b);
  return {
    doc,
    read: async () => {
      await new Promise((r) => setImmediate(r)); // let parallel callers interleave
      return { count: doc.count, windowStart: doc.windowStart };
    },
    compareAndSet: async (prev, next) => {
      if (!same(doc.count, prev.count) || !same(doc.windowStart, prev.windowStart)) return false;
      doc.count = next.totpFailCount;
      doc.windowStart = next.totpFailWindowStart;
      return true;
    },
    clear: () => {
      const c = clearedTotpAttempts();
      doc.count = c.totpFailCount;
      doc.windowStart = c.totpFailWindowStart;
    },
  };
}

/** One verify call as the route runs it: reserve, then check the code. */
async function verifyCall(store, { codeIsCorrect, now }) {
  const r = await reserveTotpAttempt({ read: store.read, compareAndSet: store.compareAndSet, now: () => now });
  if (!r.allowed) return 429;
  if (!codeIsCorrect) return 401;
  store.clear();
  return 200;
}

test('limits are 5 attempts per 15 minutes', () => {
  assert.equal(MAX_ATTEMPTS, 5);
  assert.equal(WINDOW_MS, 15 * 60 * 1000);
});

test('the 6th attempt inside the window is refused EVEN WHEN THE CODE IS CORRECT', async () => {
  const store = makeStore();
  const t0 = Date.parse('2026-12-03T10:00:00Z');
  for (let i = 0; i < 5; i += 1) {
    assert.equal(await verifyCall(store, { codeIsCorrect: false, now: t0 + i * 1000 }), 401, `wrong code #${i + 1}`);
  }
  assert.equal(await verifyCall(store, { codeIsCorrect: true, now: t0 + 6000 }), 429, '6th attempt with a CORRECT code');
  assert.equal(store.doc.count, 5, 'a refused attempt does not move the counter');
});

test('the window reopens after 15 minutes', async () => {
  const store = makeStore();
  const t0 = Date.parse('2026-12-03T10:00:00Z');
  for (let i = 0; i < 5; i += 1) await verifyCall(store, { codeIsCorrect: false, now: t0 });
  assert.equal(await verifyCall(store, { codeIsCorrect: true, now: t0 + WINDOW_MS - 1 }), 429, 'still inside the window');
  assert.equal(await verifyCall(store, { codeIsCorrect: true, now: t0 + WINDOW_MS }), 200, 'window over');
});

test('a correct code clears the counter', async () => {
  const store = makeStore();
  const t0 = Date.parse('2026-12-03T10:00:00Z');
  for (let i = 0; i < 4; i += 1) await verifyCall(store, { codeIsCorrect: false, now: t0 });
  assert.equal(await verifyCall(store, { codeIsCorrect: true, now: t0 }), 200);
  assert.deepEqual(store.doc, { count: 0, windowStart: null });
  for (let i = 0; i < 5; i += 1) {
    assert.equal(await verifyCall(store, { codeIsCorrect: false, now: t0 + 1 }), 401, `fresh budget, wrong #${i + 1}`);
  }
});

test('parallel burst: at most 5 of 20 simultaneous attempts are let through', async () => {
  const store = makeStore();
  const now = Date.parse('2026-12-03T10:00:00Z');
  const results = await Promise.all(Array.from({ length: 20 }, () =>
    reserveTotpAttempt({ read: store.read, compareAndSet: store.compareAndSet, now: () => now })));
  const allowed = results.filter((r) => r.allowed).length;
  assert.ok(allowed <= MAX_ATTEMPTS, `${allowed} attempts got through`);
  assert.ok(store.doc.count <= MAX_ATTEMPTS);
});

test('decideTotpAttempt: legacy documents (fields missing) start a fresh window', () => {
  const now = Date.parse('2026-12-03T10:00:00Z');
  const d = decideTotpAttempt({}, now);
  assert.equal(d.allowed, true);
  assert.equal(d.next.totpFailCount, 1);
  assert.equal(d.next.totpFailWindowStart.getTime(), now);
});

test('totpAttemptFilter matches missing fields as null (Mongo: null ≡ missing)', () => {
  assert.deepEqual(totpAttemptFilter({}), { totpFailCount: null, totpFailWindowStart: null });
  const at = new Date('2026-12-03T10:00:00Z');
  assert.deepEqual(totpAttemptFilter({ count: 3, windowStart: at }), { totpFailCount: 3, totpFailWindowStart: at });
});
