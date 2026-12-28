import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  firstVisibleCourse,
  col4Default,
  createLatestGate,
} from '@/lib/navmenu/defaultCover';
import { hiddenIdSet, isHiddenCourse, filterNavMenuGroups } from '@/lib/courses/hiddenCourses';
import { readSource, countCallSites } from '../sourceScan.mjs';

/**
 * The mega menu opened on CLAUDE with a grey column 4 (production, 2026-12-24):
 * the sync took `firstCover` from `items[0]`, which was hidden, the read-time
 * filter cleared it, and nothing chose the next visible course.
 */

const row = (course_id, course_name = course_id) => ({ course_id, course_name });
const hiddenOf = (...ids) => hiddenIdSet(ids.map((courseId) => ({ courseId })));
const pick = (items, hidden) => firstVisibleCourse(items, (id) => isHiddenCourse(hidden, id));

// ── sync: which course supplies the cover ──────────────────────────────────

test('sync: a hidden first course gives the cover of the next visible one', () => {
  const items = [row('CLAUDE-HIDDEN'), row('CLAUDE-101'), row('CLAUDE-201')];
  assert.equal(pick(items, hiddenOf('CLAUDE-HIDDEN'))?.course_id, 'CLAUDE-101');
  // case-insensitive, like every other hidden check
  assert.equal(pick(items, hiddenOf('claude-hidden'))?.course_id, 'CLAUDE-101');
});

test('sync: no hidden courses is unchanged — the first listed course', () => {
  const items = [row('A'), row('B')];
  assert.equal(pick(items, new Set())?.course_id, 'A');
  assert.equal(pick(items, hiddenOf('Z'))?.course_id, 'A');
  assert.equal(firstVisibleCourse(items)?.course_id, 'A');
});

test('sync: every course hidden gives no cover course', () => {
  assert.equal(pick([row('A'), row('B')], hiddenOf('A', 'B')), null);
  assert.equal(pick([], new Set()), null);
  assert.equal(pick(undefined, new Set()), null);
});

test('sync: the chosen cover survives the read-time filter, and items keep the hidden course', () => {
  // What the sync now stores for a group whose first course is hidden …
  const hidden = hiddenOf('CLAUDE-HIDDEN');
  const items = [row('CLAUDE-HIDDEN'), row('CLAUDE-101')];
  const cover = pick(items, hidden);
  const stored = { items, firstCover: { ...cover, course_cover_url: 'https://cdn/x.png' } };
  assert.equal(stored.items.length, 2, 'items is the superset');
  // … and what getNavMenuData then serves.
  const served = filterNavMenuGroups({ CLAUDE: stored }, hidden).CLAUDE;
  assert.deepEqual(served.items.map((c) => c.course_id), ['CLAUDE-101']);
  assert.equal(served.firstCover?.course_id, 'CLAUDE-101', 'no longer cleared on read');
});

test('sync source: hidden set read once per sync, items still the full list', () => {
  const { code } = readSource('src/lib/navmenu/syncNavMenuData.js');
  assert.equal(countCallSites(code, 'loadHiddenCourseIds'), 1, 'one hidden read per sync');
  const buildEntry = code.slice(code.indexOf('async function buildEntry('), code.indexOf('export async function syncNavMenuData('));
  assert.ok(!buildEntry.includes('loadHiddenCourseIds'), 'not once per group');
  assert.match(buildEntry, /firstVisibleCourse\(items,/);
  assert.match(buildEntry, /return \{ items: courseListWithAlias, firstCover \}/);
  // courseListWithAlias is built from every listed row — no hidden filter on items
  assert.match(buildEntry, /const courseList = \(items \?\? \[\]\)\.map\(/);
  assert.ok(!/dropHiddenCourses|\.filter\([^)]*isHidden/.test(buildEntry), 'items is not filtered');
});

// ── menu: what column 4 does for a resolved group ──────────────────────────

test('menu: courses but firstCover null → load the first listed course', () => {
  const entry = { items: [row('PY-101', 'Python Basics'), row('PY-201')], firstCover: null };
  assert.deepEqual(col4Default(entry), { preview: null, coverCourse: entry.items[0] });
});

test('menu: a stored firstCover is shown as is and nothing is fetched', () => {
  const firstCover = { course_id: 'A', course_name: 'A', course_cover_url: 'u', urlAlias: null };
  assert.deepEqual(col4Default({ items: [row('A')], firstCover }), { preview: firstCover, coverCourse: null });
});

test('menu: no courses → nothing to show and nothing to fetch', () => {
  assert.deepEqual(col4Default({ items: [], firstCover: null }), { preview: null, coverCourse: null });
  assert.deepEqual(col4Default(undefined), { preview: null, coverCourse: null });
});

test('menu: a late response does not replace a newer hover', async () => {
  // The handler's shape: claim, await, write only if still current.
  const gate = createLatestGate();
  const state = { preview: null, loading: false };
  const deferred = () => {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
  };
  async function hover(name, request) {
    const token = gate.claim();
    state.loading = true;
    const cover = await request;
    if (!gate.isCurrent(token)) return;
    state.preview = `${name}:${cover}`;
    state.loading = false;
  }

  const slow = deferred();
  const fast = deferred();
  const first = hover('CLAUDE-101', slow.promise); // default cover, slow
  const second = hover('PY-101', fast.promise); // the visitor moved on
  fast.resolve('py.png');
  await second;
  assert.equal(state.preview, 'PY-101:py.png');
  assert.equal(state.loading, false);
  slow.resolve('claude.png');
  await first;
  assert.equal(state.preview, 'PY-101:py.png', 'the late cover was dropped');
  assert.equal(state.loading, false, 'and did not touch the loading state');
});

test('menu source: handlers are gated and the default cover uses the row-hover path', () => {
  const { code } = readSource('src/components/layout/PublicHeaderClient.jsx');
  const hover = code.slice(code.indexOf('async function handleCourseHover('));
  const handler = hover.slice(0, hover.indexOf('\n  }') + 4);
  assert.match(handler, /const token = col4Gate\.current\.claim\(\)/);
  assert.match(handler, /await getCoursePreview[\s\S]*if \(!col4Gate\.current\.isCurrent\(token\)\) return;[\s\S]*setCol4Preview/);

  const group = code.slice(code.indexOf('async function resolveGroup('));
  const resolver = group.slice(0, group.indexOf('\n  }') + 4);
  assert.match(resolver, /col4Default\(entry\)/);
  assert.match(resolver, /await handleCourseHover\(coverCourse\)/);
  assert.match(resolver, /if \(!groupGate\.current\.isCurrent\(groupToken\)\) return;/);
  assert.match(resolver, /if \(!col4Gate\.current\.isCurrent\(col4Token\)\) return;/);
  // every branch (memory cache, snapshot, live fetch) reaches col4Default
  assert.equal(countCallSites(resolver, 'col4Default'), 1);
  assert.ok(!/setCol4Preview\(\s*(cached|dbCached|result)\.firstCover/.test(code), 'no branch sets firstCover directly');
});
