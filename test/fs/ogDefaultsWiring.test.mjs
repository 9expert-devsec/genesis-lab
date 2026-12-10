import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSource, walkSources } from '../sourceScan.mjs';

/**
 * D14 (web audit round A) — the source half of pageOpenGraph's guarantee.
 *
 * `images: []` in an openGraph object DELETES the root's default card (Next
 * replaces the object wholesale). No public source may emit it, either as a
 * literal or as the empty arm of a ternary. Scanned from `.code` (comments
 * stripped), so a comment naming the old shape cannot redden it.
 */

const EMPTY_IMAGES = /images:\s*(\[\]|[^,\n]*\?\s*\[[^\n]*\]\s*:\s*\[\])/;

const PUBLIC_SOURCES = [...walkSources('src/app'), ...walkSources('src/lib')]
  .filter((f) => !/(^|\/)admin(\/|$)/.test(f.rel) && !f.rel.includes('/api/'));

test('CONTROL: the pattern catches both shapes it exists for', () => {
  assert.match('images: []', EMPTY_IMAGES);
  assert.match('images: ogImage ? [{ url: ogImage }] : [],', EMPTY_IMAGES);
  assert.doesNotMatch('images: ogImage ? [{ url: ogImage }] : null,', EMPTY_IMAGES);
});

test('no public openGraph/twitter source emits images: []', () => {
  assert.ok(PUBLIC_SOURCES.length > 50, 'walked too few files — scan root moved?');
  const offenders = PUBLIC_SOURCES.filter((f) => EMPTY_IMAGES.test(f.code)).map((f) => f.rel);
  assert.deepEqual(offenders, []);
});

/** The pages the audit named, plus the listing pages that must carry their own og:title. */
const MUST_USE_HELPER = [
  'about-us', 'contact-us', 'faq', 'portfolio', 'brand', 'cookie-policy', 'join-us',
  'policies', 'privacy-policy', 'refund-policy', 'terms',
  'training-course', 'schedule', 'articles', 'masterclass', 'promotions',
  'restaurant-and-hotel-nearby-9expert-training', 'career-path-project',
];

test('every named public page builds its openGraph through pageOpenGraph', () => {
  for (const page of MUST_USE_HELPER) {
    const { code } = readSource(`src/app/(public)/${page}/page.jsx`);
    assert.ok(code.includes('openGraph: pageOpenGraph('), `${page}: openGraph is not built by pageOpenGraph`);
  }
});
