import { test } from 'node:test';
import assert from 'node:assert/strict';

import { caseInsensitiveSlugFilter, caseRedirectSlug } from '@/lib/articles/articleSlugCase';

/** D16 (web audit round A): wrong-case article slugs 308 to the ONE stored slug. */

test('the filter is anchored, case-insensitive and active-only', () => {
  assert.deepEqual(caseInsensitiveSlugFilter('Power-BI-Tips'), {
    slug: { $regex: '^Power-BI-Tips$', $options: 'i' },
    active: true,
  });
});

test('regex metacharacters are escaped — a slug matches only itself', () => {
  const { slug } = caseInsensitiveSlugFilter('a.b*(c)?[d]+$^|{e}\\');
  const re = new RegExp(slug.$regex, slug.$options);
  assert.ok(re.test('A.B*(C)?[D]+$^|{E}\\'));
  assert.ok(!re.test('aXb*(c)?[d]+$^|{e}\\'), '. must not match any character');
  assert.ok(!re.test('prefix-a.b*(c)?[d]+$^|{e}\\'), 'must be anchored at the start');
});

test('anchoring: a slug does not match a longer one that contains it', () => {
  const { slug } = caseInsensitiveSlugFilter('excel');
  const re = new RegExp(slug.$regex, slug.$options);
  assert.ok(re.test('EXCEL'));
  assert.ok(!re.test('excel-tips'));
  assert.ok(!re.test('my-excel'));
});

test('Thai slugs pass through and match themselves', () => {
  const { slug } = caseInsensitiveSlugFilter('สอน-Excel');
  assert.ok(new RegExp(slug.$regex, slug.$options).test('สอน-excel'));
});

test('empty slug → no lookup', () => {
  assert.equal(caseInsensitiveSlugFilter(''), null);
  assert.equal(caseInsensitiveSlugFilter(undefined), null);
});

test('exactly one match with a different slug → redirect to the stored slug', () => {
  assert.equal(caseRedirectSlug('Power-BI', [{ slug: 'power-bi' }]), 'power-bi');
});

test('zero matches → null (keep the 404)', () => {
  assert.equal(caseRedirectSlug('Power-BI', []), null);
  assert.equal(caseRedirectSlug('Power-BI', null), null);
});

test('several matches → null (ambiguous, keep the 404)', () => {
  assert.equal(caseRedirectSlug('Power-BI', [{ slug: 'power-bi' }, { slug: 'POWER-BI' }]), null);
});

test('one match identical to the request → null (no self-redirect)', () => {
  assert.equal(caseRedirectSlug('power-bi', [{ slug: 'power-bi' }]), null);
});

test('a match with no usable slug → null', () => {
  assert.equal(caseRedirectSlug('x', [{}]), null);
  assert.equal(caseRedirectSlug('x', [{ slug: '' }]), null);
});
