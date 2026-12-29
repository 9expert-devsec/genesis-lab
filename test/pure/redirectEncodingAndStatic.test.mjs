import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  encodeLocation,
  matchRedirect,
  revalidationPaths,
  sourceKey,
  sourceVariants,
} from '@/lib/redirects/redirectRules';
import { findRedirect } from '@/lib/redirects/resolveNotFound';
import { staticNotFoundOrRedirect } from '@/lib/redirects/staticRedirect';

/**
 * Redirect Panel rules for Thai URLs, and on the ISR detail routes.
 *
 *   · a destination is encoded ONCE, in matchRedirect, for every caller — Node
 *     refuses a non-ASCII Location header (ERR_INVALID_CHAR), so a raw Thai
 *     destination was a 500
 *   · a Thai SOURCE matches whether the rule stores it readable or encoded
 *   · /articles/[slug] and /masterclass/[slug] consult the rules before 404
 */

const THAI_DEST = '/articles/power-bi-desktop-คืออะไร-infographic';
const THAI_DEST_ENC = '/articles/power-bi-desktop-%E0%B8%84%E0%B8%B7%E0%B8%AD%E0%B8%AD%E0%B8%B0%E0%B9%84%E0%B8%A3-infographic';
const HOST = 'www.9experttraining.com';

// ── destination encoding ────────────────────────────────────────────────────

test('a Thai destination is percent-encoded, and Node accepts it as a Location', async () => {
  assert.equal(encodeLocation(THAI_DEST), THAI_DEST_ENC);
  const { ServerResponse } = await import('node:http');
  const res = new ServerResponse({ method: 'GET' });
  assert.throws(() => res.setHeader('Location', THAI_DEST), { code: 'ERR_INVALID_CHAR' }, 'CONTROL: the raw form is refused');
  assert.doesNotThrow(() => res.setHeader('Location', encodeLocation(THAI_DEST)));
});

test('an already encoded destination is not encoded twice', () => {
  assert.equal(encodeLocation(THAI_DEST_ENC), THAI_DEST_ENC);
  assert.equal(encodeLocation('/a%2Fb%20c'), '/a%2Fb%20c');
  // A bare % that starts no escape IS encoded.
  assert.equal(encodeLocation('/50%-off'), '/50%25-off');
});

test('the query and the hash survive, their Thai encoded too', () => {
  assert.equal(encodeLocation('/articles?tag=ไทย&page=2#ส่วน'),
    '/articles?tag=%E0%B9%84%E0%B8%97%E0%B8%A2&page=2#%E0%B8%AA%E0%B9%88%E0%B8%A7%E0%B8%99');
  assert.equal(encodeLocation('/x?a=1&b=2#top'), '/x?a=1&b=2#top');
});

test('matchRedirect returns the encoded destination — the one place, for the catch-all too', () => {
  const hit = matchRedirect({
    host: HOST,
    path: '/articles/microsoft-power-bi-infographic',
    rules: [{ host: HOST, source: '/articles/microsoft-power-bi-infographic', destination: `${THAI_DEST}?x=1#h`, isActive: true }],
  });
  assert.deepEqual(hit, { destination: `${THAI_DEST_ENC}?x=1#h`, permanent: true });
});

test('an external destination is still refused — the guard runs on the raw value first', () => {
  for (const destination of ['//evil.test/ไทย', 'https://evil.test/x', '/\\evil.test']) {
    const hit = matchRedirect({
      host: HOST, path: '/old',
      rules: [{ host: HOST, source: '/old', destination, isActive: true }],
    });
    assert.equal(hit, null, destination);
  }
});

// ── Thai source matching ────────────────────────────────────────────────────

const ENC_SOURCE = '/articles/%e0%b8%aa%e0%b8%ad%e0%b8%99'; // as normalisePath stores the router's path
const READABLE_SOURCE = '/articles/สอน';

test('a Thai source matches in both stored forms, from both request forms', () => {
  assert.equal(sourceKey(ENC_SOURCE), READABLE_SOURCE);
  assert.equal(sourceKey(ENC_SOURCE.toUpperCase().replace('/ARTICLES', '/articles')), READABLE_SOURCE);
  for (const source of [ENC_SOURCE, READABLE_SOURCE]) {
    for (const path of ['/articles/%E0%B8%AA%E0%B8%AD%E0%B8%99', READABLE_SOURCE]) {
      const hit = matchRedirect({ host: HOST, path, rules: [{ host: HOST, source, destination: '/articles', isActive: true }] });
      assert.deepEqual(hit, { destination: '/articles', permanent: true }, `${source} ← ${path}`);
    }
  }
  // The lookup asks for both stored spellings.
  assert.deepEqual(new Set(sourceVariants('/articles/%E0%B8%AA%E0%B8%AD%E0%B8%99')), new Set([ENC_SOURCE, READABLE_SOURCE]));
});

test('an encoded reserved character is NOT decoded into a different path', () => {
  assert.equal(sourceKey('/a%2Fb'), '/a%2fb');
  const hit = matchRedirect({ host: HOST, path: '/a/b', rules: [{ host: HOST, source: '/a%2fb', destination: '/x', isActive: true }] });
  assert.equal(hit, null);
});

test('revalidation covers the stored, readable and browser (upper-case) spellings', () => {
  assert.deepEqual(new Set(revalidationPaths(ENC_SOURCE)),
    new Set([ENC_SOURCE, READABLE_SOURCE, '/articles/%E0%B8%AA%E0%B8%AD%E0%B8%99']));
  assert.deepEqual(revalidationPaths('/articles/old'), ['/articles/old']);
  assert.deepEqual(revalidationPaths(''), []);
});

// ── the ISR boundary, with fakes ────────────────────────────────────────────

function rulesModel(rules, queries = []) {
  return {
    find(q) {
      queries.push(q);
      return { select() { return this; }, limit() { return this; }, lean: async () => rules };
    },
  };
}

/** Drive staticNotFoundOrRedirect with the REAL findRedirect over a fake table. */
async function drive(path, { rules = [], findThrows = false } = {}) {
  const events = [];
  const queries = [];
  const signal = (kind) => (dest) => { events.push([kind, dest]); throw Object.assign(new Error(kind), { signal: kind }); };
  const deps = {
    host: HOST,
    find: findThrows
      ? async () => { throw new Error('boom'); }
      : (q) => findRedirect(q, { RedirectRule: rulesModel(rules, queries), connect: async () => {}, warn: () => {} }),
    record: (p) => events.push(['record', p]),
    warn: () => {},
    onPermanent: signal('308'),
    onTemporary: signal('307'),
    onMiss: () => { events.push(['404']); throw Object.assign(new Error('404'), { signal: '404' }); },
  };
  const err = await staticNotFoundOrRedirect(path, deps).then(() => null, (e) => e);
  return { events, queries, signal: err?.signal };
}

const RULE = { host: HOST, source: '/articles/microsoft-power-bi-infographic', destination: THAI_DEST, isActive: true };

test('a matching rule redirects 308 and records nothing', async () => {
  const r = await drive('/articles/microsoft-power-bi-infographic', { rules: [{ ...RULE, permanent: true }] });
  assert.equal(r.signal, '308');
  assert.deepEqual(r.events, [['308', THAI_DEST_ENC]]);
  assert.equal(r.queries[0].host, HOST);
  assert.equal(r.queries[0].isActive, true);
});

test('a 307 rule redirects 307', async () => {
  const r = await drive('/articles/microsoft-power-bi-infographic', { rules: [{ ...RULE, permanent: false }] });
  assert.equal(r.signal, '307');
  assert.deepEqual(r.events, [['307', THAI_DEST_ENC]]);
});

test('an inactive rule is ignored: recorded once, then 404', async () => {
  const r = await drive('/articles/microsoft-power-bi-infographic', { rules: [{ ...RULE, isActive: false }] });
  assert.equal(r.signal, '404');
  assert.deepEqual(r.events, [['record', '/articles/microsoft-power-bi-infographic'], ['404']]);
});

test('no match records EXACTLY once, with the raw path, then 404', async () => {
  const r = await drive('/masterclass/%E0%B8%AA', { rules: [] });
  assert.equal(r.signal, '404');
  assert.deepEqual(r.events, [['record', '/masterclass/%E0%B8%AA'], ['404']]);
});

test('a failed lookup is a plain 404, never a 500 — table down or helper throwing', async () => {
  const down = await drive('/articles/x', { rules: null });
  // findRedirect over a table whose read throws:
  const events = [];
  await staticNotFoundOrRedirect('/articles/x', {
    host: HOST,
    find: (q) => findRedirect(q, { RedirectRule: { find() { throw new Error('mongo down'); } }, connect: async () => {}, warn: () => {} }),
    record: (p) => events.push(['record', p]),
    onPermanent: () => events.push(['308']),
    onTemporary: () => events.push(['307']),
    onMiss: () => events.push(['404']),
  });
  assert.deepEqual(events, [['record', '/articles/x'], ['404']]);
  const thrown = await drive('/articles/x', { findThrows: true });
  assert.equal(thrown.signal, '404');
  assert.deepEqual(thrown.events, [['record', '/articles/x'], ['404']]);
  assert.equal(down.signal, '404');
});
