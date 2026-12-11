import { test } from 'node:test';
import assert from 'node:assert/strict';

import { OUTLINE_CANONICALS } from '@/lib/outlineCanonicals.generated.mjs';
import {
  OUTLINE_FILENAME_RE,
  OUTLINE_FILES_PREFIX,
  linkCanonicalValue,
  outlineCanonicalHeaders,
  outlineCanonicalOrigin,
} from '@/lib/outlineCanonicals.mjs';
import { buildPageJsonLd } from '@/lib/customPages/buildPageJsonLd';
import { readSource } from '../sourceScan.mjs';

/**
 * Web audit D33 (round D): `Link: <page>; rel="canonical"` on outline PDFs, from
 * a generated manifest; plus the promotion WebPage url fix.
 */

const OTHER = 'https://control.example.invalid';
const files = Object.keys(OUTLINE_CANONICALS);

test('the manifest is non-empty and frozen', () => {
  assert.ok(files.length > 0, 'an empty manifest would silently drop every header');
  assert.ok(Object.isFrozen(OUTLINE_CANONICALS));
});

test('every manifest path is root-relative', () => {
  const bad = files.filter((f) => !String(OUTLINE_CANONICALS[f]).startsWith('/'));
  assert.deepEqual(bad, []);
});

test('every filename follows the outline naming convention, with no duplicate ignoring case', () => {
  assert.deepEqual(files.filter((f) => !OUTLINE_FILENAME_RE.test(f)), []);
  const lower = files.map((f) => f.toLowerCase());
  assert.equal(new Set(lower).size, lower.length);
});

test('CONTROL: the naming convention rejects what it should', () => {
  for (const f of ['power-bi-course-outline-th.pdf', 'career-data-analyst-course-outline-th.pdf', 'mse-l1-course-outline-en.pdf']) {
    assert.ok(OUTLINE_FILENAME_RE.test(f), f);
  }
  for (const f of ['Power-BI-course-outline-th.pdf', 'a b-course-outline-th.pdf', 'x-course-outline-de.pdf', 'x-outline-th.pdf', 'x-course-outline-th.pdf.pdf']) {
    assert.ok(!OUTLINE_FILENAME_RE.test(f), f);
  }
});

test('the header builder emits the exact `<url>; rel="canonical"` shape', () => {
  assert.equal(
    linkCanonicalValue('https://www.9experttraining.com/power-bi-desktop-business-analytics-training-course'),
    '<https://www.9experttraining.com/power-bi-desktop-business-analytics-training-course>; rel="canonical"'
  );
  const entries = outlineCanonicalHeaders({ 'b-course-outline-th.pdf': '/b-page', 'a-course-outline-en.pdf': '/a-page' }, `${OTHER}/`);
  assert.deepEqual(entries, [
    { source: `${OUTLINE_FILES_PREFIX}a-course-outline-en.pdf`, headers: [{ key: 'Link', value: `<${OTHER}/a-page>; rel="canonical"` }] },
    { source: `${OUTLINE_FILES_PREFIX}b-course-outline-th.pdf`, headers: [{ key: 'Link', value: `<${OTHER}/b-page>; rel="canonical"` }] },
  ]);
});

test('CONTROL: an unsafe filename or a non-root path is not emitted', () => {
  const entries = outlineCanonicalHeaders({ 'a (1)-course-outline-th.pdf': '/x', 'b-course-outline-th.pdf': 'no-slash' }, OTHER);
  assert.deepEqual(entries, []);
});

test('one header rule per manifest row, all with distinct sources', () => {
  const entries = outlineCanonicalHeaders(OUTLINE_CANONICALS, OTHER);
  assert.equal(entries.length, files.length);
  assert.equal(new Set(entries.map((e) => e.source)).size, entries.length);
});

test('the audit example: power-bi TH outline → the Power BI course page', () => {
  assert.equal(OUTLINE_CANONICALS['power-bi-course-outline-th.pdf'], '/power-bi-desktop-business-analytics-training-course');
});

test('the header origin is siteConfig.url\'s expression (config cannot import site.js)', () => {
  const site = readSource('src/config/site.js').code;
  assert.match(site, /url:\s*process\.env\.NEXT_PUBLIC_SITE_URL \?\? 'https:\/\/www\.9experttraining\.com'/);
  assert.equal(outlineCanonicalOrigin({}), 'https://www.9experttraining.com');
  assert.equal(outlineCanonicalOrigin({ NEXT_PUBLIC_SITE_URL: `${OTHER}/` }), OTHER);
});

test('next.config.mjs spreads the manifest into headers()', () => {
  const cfg = readSource('next.config.mjs').code;
  assert.match(cfg, /\.\.\.outlineCanonicalHeaders\(OUTLINE_CANONICALS, outlineCanonicalOrigin\(\)\)/);
});

// ── promotion WebPage url (round D, part 3) ─────────────────────────────────

const customPage = {
  slug: 'claude-duo',
  title: 'Claude Duo',
  status: 'published',
  jsonLd: { enabled: true, schemaType: 'WebPage' },
};

test('buildPageJsonLd: a caller-owned canonical wins (promotion → /promotions/<slug>)', () => {
  const doc = buildPageJsonLd(customPage, OTHER, { canonicalUrl: `${OTHER}/promotions/claude-duo` });
  assert.equal(doc['@type'], 'WebPage');
  assert.equal(doc.url, `${OTHER}/promotions/claude-duo`);
});

test('buildPageJsonLd: without the option the old rule is unchanged (non-promotion pages)', () => {
  assert.equal(buildPageJsonLd(customPage, OTHER).url, `${OTHER}/claude-duo`);
  assert.equal(buildPageJsonLd({ ...customPage, canonicalUrl: `${OTHER}/stored` }, OTHER).url, `${OTHER}/stored`);
});

test('the promotion route passes its own canonical into buildPageJsonLd', () => {
  const page = readSource('src/app/(public)/promotions/[slug]/page.jsx').code;
  assert.match(page, /buildPageJsonLd\(customPage, process\.env\.NEXT_PUBLIC_SITE_URL, \{\s*canonicalUrl: promotionDetailUrl\(segment\),\s*\}\)/);
});
