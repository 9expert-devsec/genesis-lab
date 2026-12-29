import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSource, blankStringBodies } from '../sourceScan.mjs';

/**
 * The two ISR detail routes log their 404s — and stay ISR while doing it.
 *
 * ── THE TWO THINGS THAT MUST BOTH HOLD ─────────────────────────────────────
 *  1. `/articles/[slug]` and `/masterclass/[slug]` call recordStaticNotFound
 *     immediately before `notFound()`, so a junk slug that regenerates shows
 *     up in not_found_hits (the same log the catch-all writes) instead of
 *     being invisible behind an `X-Vercel-Cache: HIT`.
 *  2. The helper they call reads NO dynamic API. The catch-all's boundary
 *     (notFoundBoundary → headers()) is the obvious thing to reuse and the one
 *     thing that must not be: one `headers()` in the tree turns the route back
 *     into a per-request function, which is what round A removed. isrRoutes
 *     walks the page directories; this file walks the helper, which lives
 *     under lib and is outside that walk.
 *
 * ── AND A REDIRECT PANEL RULE BEFORE THE 404 ───────────────────────────────
 * The miss now goes through staticNotFoundOrRedirect, which looks up a rule
 * (canonical host, no headers()) and only then records + 404s. The record
 * still happens exactly once, inside that helper; the pages no longer call
 * recordStaticNotFound or notFound() themselves.
 */

const PAGES = [
  // D16 (web audit round A): before logging the 404, the article route tries
  // ONE case-insensitive lookup and 308s to the unambiguous stored slug.
  {
    rel: 'src/app/(public)/articles/[slug]/page.jsx', guard: 'article', path: '`/articles/${rawSlug}`',
    prelude: String.raw`const storedSlug = await getArticleSlugCaseInsensitive\(slug\);\s*if \(storedSlug\) permanentRedirect\(\`/articles/\$\{encodeURIComponent\(storedSlug\)\}\`\);\s*`,
  },
  { rel: 'src/app/(public)/masterclass/[slug]/page.jsx', guard: 'course', path: '`/masterclass/${slug}`' },
];
/** Regex-escape a literal source fragment (backtick template included). */
const esc = (str) => str.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const HELPER = readSource('src/lib/redirects/recordStaticNotFound.js');
const STATIC_BOUNDARY = readSource('src/lib/redirects/staticRedirect.js');
const BOUNDARY = readSource('src/lib/redirects/notFoundBoundary.js');

for (const p of PAGES) {
  test(`${p.rel}: a miss goes to the rule lookup, then the recorded 404 — with the request path`, () => {
    const src = readSource(p.rel);
    assert.match(
      src.withImports,
      /import \{ staticNotFoundOrRedirect \} from '@\/lib\/redirects\/staticRedirect'/,
      'the page does not import the static boundary',
    );
    // The block, in order: the guard, (the article's case 308), the boundary
    // with THIS route's path — and nothing after it inside the block.
    const block = new RegExp(
      `if \\(!${p.guard}\\) \\{\\s*${p.prelude ?? ''}await staticNotFoundOrRedirect\\(${esc(p.path)}\\);\\s*\\}`,
    );
    assert.match(src.code, block, `expected the guard block to read: if (!${p.guard}) { await staticNotFoundOrRedirect(${p.path}); }`);
    // Exactly one call: generateMetadata also looks the slug up and must not
    // log a second row (or look a rule up twice) for the same request.
    assert.equal(src.code.match(/staticNotFoundOrRedirect\(/g).length, 1);
    // The page no longer records or 404s on its own — that would be a second
    // row, or a 404 that skipped the rule.
    assert.doesNotMatch(src.code, /recordStaticNotFound\(/);
    assert.doesNotMatch(src.code, /(?<![.\w$])notFound\(\)/);
    // And not the catch-all's boundary, nor any dynamic API: the route stays ISR.
    assert.doesNotMatch(src.withImports, /notFoundBoundary/);
    assert.doesNotMatch(src.withImports, /from\s+['"]next\/headers['"]/);
    assert.doesNotMatch(blankStringBodies(src.code), /\bheaders\(\)|\bcookies\(\)/);
  });
}

test('the static boundary looks the rule up FIRST, records + 404s only on a miss, and reads no dynamic API', () => {
  const code = STATIC_BOUNDARY.code;
  assert.doesNotMatch(STATIC_BOUNDARY.withImports, /from\s+['"]next\/headers['"]/);
  assert.doesNotMatch(STATIC_BOUNDARY.withImports, /notFoundBoundary/);
  assert.doesNotMatch(blankStringBodies(code), /\bheaders\(\)|\bcookies\(\)|\bdraftMode\(\)|\bconnection\(\)/);
  assert.match(STATIC_BOUNDARY.withImports, /import \{ findRedirect \} from '@\/lib\/redirects\/resolveNotFound'/);
  // Lookup-only — resolveNotFound would record a second row.
  assert.doesNotMatch(code, /resolveNotFound\(/);
  assert.match(code, /host = canonicalHost\(\)/, 'the host defaults to the canonical site host');
  assert.match(code, /find = findRedirect/);
  assert.match(code, /record = recordStaticNotFound/);
  assert.match(code, /onMiss = notFound/);
  // Order: lookup, then redirect, then record, then 404.
  const at = (re) => code.search(re);
  const lookup = at(/await find\(/);
  const perm = at(/onPermanent\(hit\.destination\)/);
  const rec = at(/record\(path\);/);
  const miss = at(/onMiss\(\);/);
  assert.ok(lookup > -1 && lookup < perm && perm < rec && rec < miss, 'lookup → redirect → record → 404');
  // The redirect is thrown OUTSIDE the try that guards the lookup, so Next's
  // signal is never swallowed.
  const tryBody = code.slice(code.indexOf('try {'), code.indexOf('} catch'));
  assert.doesNotMatch(tryBody, /onPermanent|onTemporary|permanentRedirect|redirect\(/);
});

test('every rule change revalidates its source path — old and new on an edit', () => {
  const src = readSource('src/lib/actions/redirects.js').code;
  const body = (name) => {
    const start = src.indexOf(`export async function ${name}(`);
    const next = src.indexOf('export async function ', start + 1);
    return src.slice(start, next === -1 ? undefined : next);
  };
  assert.match(src, /for \(const p of paths\) \{\s*try \{\s*revalidatePath\(p\);/);
  // create, edit, enable/disable all go through saveRedirectRule.
  assert.match(body('saveRedirectRule'), /revalidateRuleSources\(doc\?\.source, before\?\.source\);/);
  assert.match(body('deleteRedirectRule'), /revalidateRuleSources\(removed\.source\);/);
  const fromHit = body('createRuleFromHit');
  assert.match(fromHit, /await saveRedirectRule\(/);
  assert.match(fromHit, /revalidateRuleSources\(hit\.path\);/);
});

test('the helper reads no dynamic API and does not reach notFoundBoundary', () => {
  const code = blankStringBodies(HELPER.code);
  assert.doesNotMatch(HELPER.withImports, /from\s+['"]next\/headers['"]/, 'next/headers would make every caller per-request');
  assert.doesNotMatch(HELPER.withImports, /notFoundBoundary/);
  assert.doesNotMatch(code, /\bheaders\(\)|\bcookies\(\)|\bdraftMode\(\)|\bconnection\(\)/);
  // CONTROL: the boundary it deliberately does not reuse DOES read headers().
  assert.match(BOUNDARY.withImports, /from\s+['"]next\/headers['"]/);
});

test('the helper defers through after() from next/server and swallows every failure', () => {
  assert.match(HELPER.withImports, /import \{ after \} from 'next\/server'/);
  assert.match(HELPER.withImports, /import \{ recordNotFound \} from '@\/lib\/redirects\/resolveNotFound'/);
  const code = HELPER.code;
  assert.match(code, /schedule = after/, 'after is the default scheduler');
  assert.match(code, /host = canonicalHost\(\)/, 'the host defaults to the canonical site host');
  // Both the scheduler and the record are wrapped: a throw from either is a
  // warning, never a 500 on a 404.
  assert.match(code, /try \{\s*schedule\(/);
  assert.match(code, /\.catch\(\(err\) => \{\s*warn\(/);
});
