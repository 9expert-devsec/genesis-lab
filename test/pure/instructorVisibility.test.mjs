import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import {
  VISIBILITY,
  masterclassPickerFilter,
  parseVisibility,
  visibilityFields,
  visibilityOf,
} from '@/lib/instructors/instructorVisibility';
import { InstructorGroups } from '@/app/admin/instructors/_components/InstructorCards';
import { readSource } from '../sourceScan.mjs';

/**
 * Masterclass-only guest instructors: is_active false + masterclass_only true.
 * Every other reader filters on is_active: true and so never sees them; only
 * the Masterclass course form's picker asks for them.
 */

// ── the mapping, both ways ──────────────────────────────────────────────────

test('state → fields → state round-trips for all three states', () => {
  assert.deepEqual(visibilityFields('all'), { is_active: true, masterclass_only: false });
  assert.deepEqual(visibilityFields('masterclass'), { is_active: false, masterclass_only: true });
  assert.deepEqual(visibilityFields('hidden'), { is_active: false, masterclass_only: false });
  for (const s of Object.values(VISIBILITY)) assert.equal(visibilityOf(visibilityFields(s)), s);
  // Unknown values are refused, not coerced.
  for (const bad of ['', 'active', 'ALL', null, undefined, 1, {}]) {
    assert.equal(parseVisibility(bad), null);
    assert.equal(visibilityFields(bad), null);
  }
});

test('a row without masterclass_only behaves as today; is_active wins over both flags', () => {
  assert.equal(visibilityOf({ is_active: true }), VISIBILITY.ALL);
  assert.equal(visibilityOf({ is_active: false }), VISIBILITY.HIDDEN);
  assert.equal(visibilityOf({}), VISIBILITY.ALL, 'no is_active = the schema default, true');
  assert.equal(visibilityOf(null), VISIBILITY.ALL, 'a new instructor starts on shown-everywhere');
  assert.equal(visibilityOf({ is_active: true, masterclass_only: true }), VISIBILITY.ALL);
});

// ── the picker query ────────────────────────────────────────────────────────

/** Just enough of Mongo's matcher for the filter: equality and $or. */
function matches(row, filter) {
  return Object.entries(filter).every(([k, v]) =>
    k === '$or' ? v.some((f) => matches(row, f)) : row[k] === v);
}

test('the picker returns shown-everywhere and Masterclass-only rows, never unpublished ones', () => {
  const rows = [
    { id: 'all', is_active: true, masterclass_only: false },
    { id: 'legacy', is_active: true },
    { id: 'guest', is_active: false, masterclass_only: true },
    { id: 'hidden', is_active: false, masterclass_only: false },
    { id: 'hidden-legacy', is_active: false },
  ];
  const got = rows.filter((r) => matches(r, masterclassPickerFilter())).map((r) => r.id);
  assert.deepEqual(got, ['all', 'legacy', 'guest']);
  assert.notEqual(masterclassPickerFilter(), masterclassPickerFilter(), 'a fresh object per query');

  const route = readSource('src/app/api/admin/instructors/all/route.js').code;
  assert.match(route, /Instructor\.find\(masterclassPickerFilter\(\)\)/);
  assert.match(route, /\.select\('[^']*\bmasterclass_only\b[^']*'\)/, 'the flag is returned for the badge');
  assert.doesNotMatch(route, /find\(\{ is_active: true \}\)/);
});

// ── every other reader is unchanged ─────────────────────────────────────────

test('/about-us, the page builder and the writer picker still select is_active: true only', () => {
  const body = (rel, name) => {
    const src = readSource(rel).code;
    const start = src.indexOf(`export async function ${name}(`);
    assert.ok(start > -1, `${name} not found in ${rel}`);
    return src.slice(start, src.indexOf('\n}', start));
  };
  // /about-us
  assert.match(body('src/lib/actions/about.js', 'getInstructors'), /Instructor\.find\(\{ is_active: true \}\)/);
  // the page builder's instructor section
  assert.match(readSource('src/lib/pageBuilder/resolveSectionData.js').withImports, /getActiveInstructors/);
  assert.match(body('src/lib/instructors/getInstructors.js', 'getActiveInstructors'), /Instructor\.find\(\{ is_active: true \}\)/);
  // the writer picker (plus the writer's own current link)
  assert.match(body('src/lib/actions/writers.js', 'listInstructorOptions'), /Instructor\.find\(\{ \$or: \[\{ is_active: true \}, \.\.\.include\] \}\)/);
  for (const rel of ['src/lib/actions/about.js', 'src/lib/instructors/getInstructors.js', 'src/lib/actions/writers.js', 'src/lib/pageBuilder/resolveSectionData.js']) {
    assert.doesNotMatch(readSource(rel).code, /masterclassPickerFilter|masterclass_only: true/, rel);
  }
});

// ── Genesis-local: never upstream, never reset by sync ──────────────────────

test('masterclass_only is not in the MSDB payload, and the sync and webhook never set it', () => {
  const actions = readSource('src/lib/actions/instructors.js').code;
  const at = actions.indexOf('const msdb = {');
  const msdb = actions.slice(at, actions.indexOf('};', at));
  assert.ok(msdb.includes('name') && msdb.includes('programs'), 'CONTROL: the payload was found');
  assert.doesNotMatch(msdb, /masterclass_only|visibility/);

  const sync = readSource('src/lib/instructors/syncInstructors.js').code;
  assert.ok(sync.includes('function shapeUpsert('), 'CONTROL: the sync upsert was found');
  assert.doesNotMatch(sync, /masterclass_only/);

  const hooks = readSource('src/lib/webhooks/handlers.js').code;
  const h = hooks.slice(hooks.indexOf('export async function handleInstructorEvent('));
  const handler = h.slice(0, h.indexOf('\n}'));
  assert.ok(handler.includes('Instructor.updateOne('), 'CONTROL: the webhook upsert was found');
  assert.doesNotMatch(handler, /masterclass_only/);
});

test('the save validates the choice and stores both fields; without it masterclass_only is kept', () => {
  const src = readSource('src/lib/actions/instructors.js').code;
  assert.match(src, /if \(formData\.has\(VISIBILITY_FIELD\)\) \{\s*visibility = visibilityFields\(get\(VISIBILITY_FIELD\)\);\s*if \(!visibility\) return \{ error:/);
  assert.match(src, /\} else \{\s*visibility = \{ is_active: toBool\(get\('is_active'\)\) \};\s*\}/);
  assert.match(src, /\.\.\.visibility,/);
});

test('the About admin: turning an instructor ON also clears masterclass_only; off changes nothing else', () => {
  const src = readSource('src/lib/actions/about.js').code;
  assert.match(src, /on \? \{ is_active: true, masterclass_only: false \} : \{ is_active: false \}/);
  assert.match(src, /if \(update\.is_active\) update\.masterclass_only = false;/);
});

// ── the admin list ──────────────────────────────────────────────────────────

const row = (id, over) => ({ _id: id, name: `อาจารย์ ${id}`, image_url: '', programs: [], ...over });
const docOf = (instructors) => new JSDOM(`<!doctype html><body>${renderToStaticMarkup(createElement(InstructorGroups, {
  instructors, programs: [], onEdit() {}, onDelete() {},
}))}</body>`).window.document;

test('Masterclass-only instructors get their own group between active and Inactive, badged and not dimmed', () => {
  const doc = docOf([
    row('hid', { is_active: false }),
    row('guest', { is_active: false, masterclass_only: true }),
    row('act', { is_active: true }),
  ]);
  const group = doc.querySelector('[data-masterclass-group]');
  assert.ok(group, 'the group is rendered');
  assert.match(group.querySelector('h2').textContent, /^เฉพาะ Masterclass \(1\)$/);
  assert.ok(group.textContent.includes('อาจารย์ guest'));
  assert.ok(group.querySelector('[data-masterclass-badge]'), 'badged');
  assert.equal(group.querySelector('.opacity-70'), null, 'not dimmed');

  const inactive = doc.querySelector('[data-inactive-group]');
  assert.ok(!inactive.textContent.includes('อาจารย์ guest'), 'not under Inactive');
  assert.ok(inactive.textContent.includes('อาจารย์ hid'));

  const text = doc.body.textContent;
  assert.ok(text.indexOf('อาจารย์ act') < text.indexOf('อาจารย์ guest'));
  assert.ok(text.indexOf('อาจารย์ guest') < text.indexOf('Inactive ('));
});

test('the group is hidden when there are no Masterclass-only instructors', () => {
  const doc = docOf([row('act', { is_active: true }), row('hid', { is_active: false })]);
  assert.equal(doc.querySelector('[data-masterclass-group]'), null);
  assert.equal(doc.querySelector('[data-masterclass-badge]'), null);
});

// ── the forms ───────────────────────────────────────────────────────────────

test('the modal is a three-way radio group; the Masterclass form badges guest rows', () => {
  const modal = readSource('src/app/admin/instructors/_components/InstructorsAdminClient.jsx').code;
  assert.match(modal, /useState\(\(\) => visibilityOf\(instructor \?\? null\)\)/);
  assert.match(modal, /fd\.set\(VISIBILITY_FIELD, visibility\);/);
  assert.match(modal, /type="radio"/);
  assert.doesNotMatch(modal, /fd\.set\('is_active'/);

  const form = readSource('src/app/admin/masterclass/_components/MasterclassCourseFormClient.jsx').code;
  assert.match(form, /fetch\('\/api\/admin\/instructors\/all'\)/);
  assert.match(form, /visibilityOf\(inst\) === VISIBILITY\.MASTERCLASS && \(/);
});
