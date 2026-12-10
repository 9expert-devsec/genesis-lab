import { test } from 'node:test';
import assert from 'node:assert/strict';

import { pageOpenGraph, OG_DEFAULT_IMAGE } from '@/lib/seo/ogImage';
import { courseMetadata } from '@/lib/courses/courseMetadata';
import { catalogPageMetadata } from '@/lib/seo/catalogPageMetadata';
import { siteConfig } from '@/config/site';

/**
 * D14 (web audit round A). Next REPLACES the root layout's `openGraph` with a
 * child's wholesale, so every public page builds its object through
 * pageOpenGraph: site-wide fields always present, images never empty.
 */

test('no images → the site default card', () => {
  for (const images of [undefined, null, [], [''], [null], [{ url: '' }], [{ url: '   ' }]]) {
    assert.deepEqual(pageOpenGraph({ images }).images, [OG_DEFAULT_IMAGE], `images=${JSON.stringify(images)}`);
  }
  assert.deepEqual(pageOpenGraph().images, [OG_DEFAULT_IMAGE]);
});

test('given images are kept as given', () => {
  const img = { url: 'https://res.cloudinary.com/x/cover.png', width: 10, height: 5 };
  assert.deepEqual(pageOpenGraph({ images: [img] }).images, [img]);
  assert.deepEqual(pageOpenGraph({ images: ['https://a.example/x.png'] }).images, ['https://a.example/x.png']);
});

test('type defaults to website; an explicit type wins', () => {
  assert.equal(pageOpenGraph({}).type, 'website');
  assert.equal(pageOpenGraph({ type: 'article' }).type, 'article');
});

test('siteName and locale are always present', () => {
  const og = pageOpenGraph({ url: 'https://x.example/a' });
  assert.equal(og.siteName, siteConfig.name);
  assert.equal(og.locale, 'th_TH');
  assert.equal(og.url, 'https://x.example/a');
});

test('title / description are omitted, not undefined, when not given', () => {
  // Omitted keys let Next inherit the page's own <title>/description.
  const og = pageOpenGraph({ url: 'https://x.example/a' });
  assert.equal('title' in og, false);
  assert.equal('description' in og, false);
  const full = pageOpenGraph({ title: 'T', description: 'D' });
  assert.equal(full.title, 'T');
  assert.equal(full.description, 'D');
});

test('course detail: og:type website, the course cover kept', () => {
  const md = courseMetadata({
    course: { course_name: 'Excel', course_teaser: 't', course_cover_url: 'https://c.example/cover.png' },
    extension: null,
    canonicalUrl: 'https://x.example/excel',
  });
  assert.equal(md.openGraph.type, 'website');
  assert.deepEqual(md.openGraph.images, [{ url: 'https://c.example/cover.png' }]);
});

test('course detail with no cover → the default card, never images: []', () => {
  const md = courseMetadata({
    course: { course_name: 'Excel', course_teaser: 't' },
    extension: null,
    canonicalUrl: 'https://x.example/excel',
  });
  assert.deepEqual(md.openGraph.images, [OG_DEFAULT_IMAGE]);
  assert.equal(md.openGraph.siteName, siteConfig.name);
});

test('catalog page with no ogImage → the default card', () => {
  const md = catalogPageMetadata({ name: 'Data', pageUrl: 'https://x.example/data-all-courses' });
  assert.deepEqual(md.openGraph.images, [OG_DEFAULT_IMAGE]);
  assert.equal(md.openGraph.type, 'website');
});
