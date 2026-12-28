import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  CONVERT_PAYLOAD_KEYS,
  CONVERSION_STATUS,
  PENDING_SETTLE_MS,
  normaliseConvertChoices,
  convertInputRefusal,
  convertLookupRefusal,
  buildConvertPayload,
  msdbRowMatches,
  classifyCreateError,
  conversionMode,
  afterCreateFailure,
  runPrivateConversion,
} from '@/lib/courses/privateConvertPlan';
import { resolveCourse } from '@/lib/resolveCourse';
import { readSource } from '../sourceScan.mjs';

/**
 * PRIVATE → NORMAL. The decisions (every refusal, the exact MSDB body, the
 * resume rule) and the runner, driven with fakes — no network, no database.
 */

const PROGRAM = '65aa00000000000000000001';
const SKILL_A = '65bb00000000000000000001';
const SKILL_B = '65bb00000000000000000002';
const NOW = Date.parse('2026-12-28T03:00:00Z');

const STORED = Object.freeze({
  _id: '66cc00000000000000000001',
  course_id: 'PRIV-AI',
  course_name: 'AI for Teams',
  course_teaser: 'teaser',
  course_trainingdays: 2,
  course_traininghours: 12,
  course_levels: '2',
  course_price: 0,
  course_netprice: null,
  course_cover_url: 'https://cdn/x.png',
  course_roadmap_desktop_url: '',
  sort_order: 7,
  course_type_public: true,
  course_type_inhouse: false,
  course_workshop_status: true,
  course_certificate_status: false,
  course_promote_status: false,
  program: PROGRAM,
  skills: [SKILL_A],
  privateProgram: null,
  privateSkills: ['77dd00000000000000000001'],
  course_objectives: ['o1'],
  course_target_audience: ['t1'],
  course_prerequisites: [],
  course_system_requirements: [],
  training_topics: [{ title: 'T', bullets: ['b'] }],
  course_outline_th: { kind: 'file', url: '/outline/priv-ai-th.pdf', file_id: '', filename: '', content_type: '', size: 0, uploaded_at: null, download_url: '' },
  course_outline_en: {},
  previous_course: 'EXCEL-BASIC',
  related_courses: ['A', 'B'],
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-02-01'),
  __v: 0,
});

const CHOICES = normaliseConvertChoices({
  isPublic: true, isInhouse: true, program: PROGRAM, skills: [SKILL_A, SKILL_B, SKILL_A], publish: false,
});

// ── refusals ──────────────────────────────────────────────────────────────

test('input refusals: no type, no MSDB program, no show/hide choice — each before any lookup', () => {
  const base = { isPublic: true, isInhouse: false, program: PROGRAM, skills: [], publish: true };
  assert.equal(convertInputRefusal(normaliseConvertChoices(base)), null);
  assert.equal(convertInputRefusal(normaliseConvertChoices({ ...base, isPublic: false })).field, 'type');
  assert.equal(convertInputRefusal(normaliseConvertChoices({ ...base, program: '  ' })).field, 'program');
  // No preselection: anything but a real boolean is "not chosen".
  for (const publish of [undefined, null, 'true', 1]) {
    assert.equal(convertInputRefusal(normaliseConvertChoices({ ...base, publish })).field, 'publish', String(publish));
  }
  // In-house alone is enough.
  assert.equal(convertInputRefusal(normaliseConvertChoices({ ...base, isPublic: false, isInhouse: true })), null);
});

test('lookup refusals: the program and every skill must be real MSDB ids', () => {
  const programIds = new Set([PROGRAM]);
  const skillIds = new Set([SKILL_A, SKILL_B]);
  assert.equal(convertLookupRefusal({ choices: CHOICES, programIds, skillIds }), null);
  assert.equal(
    convertLookupRefusal({ choices: { ...CHOICES, program: 'private:77dd' }, programIds, skillIds }).field,
    'program'
  );
  const r = convertLookupRefusal({ choices: { ...CHOICES, skills: [SKILL_A, 'nope'] }, programIds, skillIds });
  assert.equal(r.field, 'skills');
  assert.match(r.error, /nope/);
});

// ── the MSDB body ─────────────────────────────────────────────────────────

test("the MSDB body has EXACTLY shapePayload's keys, in its order — so it is what createCourse sends", () => {
  const code = readSource('src/lib/actions/courses.js').code;
  const start = code.indexOf('function shapePayload(');
  const ret = code.indexOf('return {', start);
  let depth = 0;
  let end = ret + 'return '.length;
  for (; end < code.length; end += 1) {
    if (code[end] === '{') depth += 1;
    else if (code[end] === '}') { depth -= 1; if (depth === 0) break; }
  }
  const shapeKeys = [...code.slice(ret, end).matchAll(/^\s*([a-z_]+):/gm)].map((m) => m[1]);
  assert.deepEqual([...CONVERT_PAYLOAD_KEYS], shapeKeys);
  assert.deepEqual(Object.keys(buildConvertPayload(STORED, CHOICES)), shapeKeys);
});

test('the MSDB body carries nothing private and nothing Mongo — and takes the four choices, not the stored ones', () => {
  const body = buildConvertPayload(STORED, CHOICES);
  for (const k of ['_id', 'createdAt', 'updatedAt', '__v', 'privateProgram', 'privateSkills', 'title', 'bullets', 'course_roadmap_desktop_url']) {
    assert.ok(!(k in body), `${k} must not be sent`);
  }
  assert.equal(body.program, PROGRAM);
  assert.deepEqual(body.skills, [SKILL_A, SKILL_B], 'the chosen skills, deduped');
  assert.equal(body.course_type_public, true);
  assert.equal(body.course_type_inhouse, true, 'the choice, not the stored false');
  // Everything else from the stored document.
  assert.equal(body.course_id, 'PRIV-AI');
  assert.equal(body.sort_order, 7);
  assert.equal(body.course_netprice, null);
  assert.equal(body.previous_course, 'EXCEL-BASIC', 'refs stay codes — the action resolves them like createCourse');
  assert.deepEqual(body.related_courses, ['A', 'B']);
  assert.deepEqual(body.training_topics, [{ title: 'T', bullets: ['b'] }]);
  // Outline PDF paths kept, the whole object.
  assert.deepEqual(body.course_outline_th, STORED.course_outline_th);
  assert.deepEqual(body.course_outline_en, {});
});

test('a read-back matches on code (any case), name, program and both flags — and on nothing less', () => {
  const body = buildConvertPayload(STORED, CHOICES);
  const row = { _id: 'm1', course_id: 'priv-ai', course_name: 'AI for Teams', program: { _id: PROGRAM }, course_type_public: true, course_type_inhouse: true };
  assert.equal(msdbRowMatches(row, body), true);
  assert.equal(msdbRowMatches({ ...row, course_name: 'Other' }, body), false);
  assert.equal(msdbRowMatches({ ...row, program: 'other' }, body), false);
  assert.equal(msdbRowMatches({ ...row, course_type_inhouse: false }, body), false);
  assert.equal(msdbRowMatches(null, body), false);
});

test('a create error is "refused" only when MSDB clearly answered no', () => {
  assert.equal(classifyCreateError(new Error('[msdb-write] POST /public-course → course_id is required')), 'refused');
  assert.equal(classifyCreateError(new Error('AI_API_KEY is not set. Configure it')), 'refused');
  assert.equal(classifyCreateError(new Error('[msdb-write] POST /public-course timed out after 10000ms')), 'unclear');
  assert.equal(classifyCreateError(new Error('fetch failed')), 'unclear');
  assert.equal(classifyCreateError(new Error('[msdb-write] POST /public-course → 502 Bad Gateway')), 'unclear');
  assert.equal(classifyCreateError(new Error('[msdb-write] POST /public-course → <html>')), 'unclear');
  assert.equal(classifyCreateError(Object.assign(new Error('x'), { name: 'AbortError' })), 'unclear');
});

test('after a failed create: read-back decides; nothing is created twice', () => {
  const payload = buildConvertPayload(STORED, CHOICES);
  const mine = { _id: 'm1', ...payload };
  assert.equal(afterCreateFailure({ errorKind: 'unclear', readBack: mine, payload }), 'created');
  assert.equal(afterCreateFailure({ errorKind: 'refused', readBack: null, payload }), 'refused');
  assert.equal(afterCreateFailure({ errorKind: 'unclear', readBack: null, payload }), 'unknown');
  assert.equal(afterCreateFailure({ errorKind: 'unclear', readFailed: true, payload }), 'unknown');
  assert.equal(afterCreateFailure({ errorKind: 'unclear', readBack: { ...mine, course_name: 'x' }, payload }), 'foreign');
});

// ── the resume rule ───────────────────────────────────────────────────────

test('resume rule: an MSDB course with this code is ours ONLY by the record', () => {
  const payload = buildConvertPayload(STORED, CHOICES);
  const mine = { _id: 'm1', ...payload };
  const created = { status: CONVERSION_STATUS.CREATED, msdbId: 'm1', payload };
  const creating = { status: CONVERSION_STATUS.CREATING, payload, attemptAt: new Date(NOW - 1000) };

  assert.deepEqual(conversionMode({ msdbHit: null, record: null, now: NOW }), { mode: 'create' });
  assert.deepEqual(conversionMode({ msdbHit: mine, record: created, now: NOW }), { mode: 'resume', msdbId: 'm1' });
  assert.deepEqual(conversionMode({ msdbHit: mine, record: creating, now: NOW }), { mode: 'resume', msdbId: 'm1' });

  // Foreign: no record, a refused record, a different id, a non-matching row.
  for (const [record, hit] of [
    [null, mine],
    [{ status: CONVERSION_STATUS.REFUSED, payload }, mine],
    [created, { ...mine, _id: 'other' }],
    [creating, { ...mine, course_name: 'Not ours' }],
  ]) {
    const r = conversionMode({ msdbHit: hit, record, now: NOW });
    assert.equal(r.ok, false, JSON.stringify(record?.status));
    assert.match(r.error, /MSDB มีหลักสูตรรหัส/);
  }

  // `creating` with nothing upstream: wait, unless it has settled.
  assert.equal(conversionMode({ msdbHit: null, record: creating, now: NOW }).state, 'unknown');
  assert.deepEqual(
    conversionMode({ msdbHit: null, record: { ...creating, attemptAt: new Date(NOW - PENDING_SETTLE_MS - 1) }, now: NOW }),
    { mode: 'create' }
  );
  // `created` but MSDB no longer has it: never create a second one.
  assert.equal(conversionMode({ msdbHit: null, record: created, now: NOW }).state, 'unknown');
  assert.equal(conversionMode({ msdbHit: null, record: { status: CONVERSION_STATUS.REFUSED }, now: NOW }).mode, 'create');
  assert.equal(conversionMode({ msdbHit: mine, record: { status: CONVERSION_STATUS.CONVERTED }, now: NOW }).state, 'converted');
});

// ── the runner, with fakes ────────────────────────────────────────────────

/** A fake world: an MSDB list, a record, a private document, and call counts. */
function world({ msdb = [], record = null, createImpl, finishImpl, readByCodeImpl } = {}) {
  const w = {
    msdb: [...msdb],
    record,
    privateExists: true,
    calls: { claim: 0, create: 0, finish: 0, readByCode: 0 },
  };
  const find = (code) => w.msdb.find((c) => c.course_id.toLowerCase() === code.toLowerCase()) ?? null;
  w.io = {
    now: () => NOW,
    prepare: async (p) => ({ ...p, previous_course: 'oid-prev' }),
    claim: async (prev, doc) => {
      w.calls.claim += 1;
      w.record = { ...(prev ?? {}), ...doc, msdbId: '' };
      return true;
    },
    create: async (body) => {
      w.calls.create += 1;
      return createImpl(body, w);
    },
    readByCode: async (code) => {
      w.calls.readByCode += 1;
      return readByCodeImpl ? readByCodeImpl(code, w) : find(code);
    },
    readById: async (id) => w.msdb.find((c) => c._id === id) ?? null,
    mark: async (fields) => { w.record = { ...w.record, ...fields }; },
    finish: async (plan) => {
      w.calls.finish += 1;
      const r = finishImpl ? finishImpl(plan, w) : { ok: true };
      if (r.ok) { w.privateExists = false; w.record = { ...w.record, status: CONVERSION_STATUS.CONVERTED }; }
      return r;
    },
    readBackFinish: async () => (w.privateExists ? 'private' : 'converted'),
  };
  w.input = () => ({ stored: STORED, choices: CHOICES, msdbHit: find(STORED.course_id), record: w.record, extension: { _id: 'e1', urlAlias: '/ai-teams' } });
  return w;
}
const addToMsdb = (w, body) => {
  const item = { _id: 'm-new', ...body, program: { _id: body.program } };
  w.msdb.push(item);
  return item;
};

test('fake: the happy path — one create, the body resolved, read back, then step 3', async () => {
  const w = world({ createImpl: (body, w2) => ({ ok: true, item: addToMsdb(w2, body) }) });
  const res = await runPrivateConversion(w.input(), w.io);
  assert.equal(res.ok, true);
  assert.equal(res.msdbId, 'm-new');
  assert.equal(res.resumed, false);
  assert.deepEqual(w.calls, { claim: 1, create: 1, finish: 1, readByCode: 0 });
  assert.equal(w.msdb[0].previous_course, 'oid-prev', 'the PREPARED body is what MSDB gets');
  assert.equal(w.record.status, CONVERSION_STATUS.CONVERTED);
  assert.ok(w.record.snapshot, 'the full copy was written before the create');
});

test('fake: MSDB refuses → nothing changed, said so, record marked refused, no step 3', async () => {
  const w = world({ createImpl: () => { throw new Error('[msdb-write] POST /public-course → course_name is required'); } });
  const res = await runPrivateConversion(w.input(), w.io);
  assert.equal(res.ok, false);
  assert.equal(res.state, 'unchanged');
  assert.match(res.error, /ยังไม่มีอะไรเปลี่ยน/);
  assert.equal(w.calls.create, 1);
  assert.equal(w.calls.finish, 0);
  assert.equal(w.record.status, CONVERSION_STATUS.REFUSED);
  assert.equal(w.privateExists, true);
  // …and a refused record does not block the next attempt.
  assert.equal(conversionMode({ msdbHit: null, record: w.record, now: NOW }).mode, 'create');
});

test('fake: MSDB times out but DID create → read back, no second create, conversion completes', async () => {
  const w = world({
    createImpl: (body, w2) => {
      addToMsdb(w2, body);
      throw new Error('[msdb-write] POST /public-course timed out after 10000ms');
    },
  });
  const res = await runPrivateConversion(w.input(), w.io);
  assert.equal(res.ok, true);
  assert.equal(w.calls.create, 1, 'never a second create');
  assert.equal(w.calls.readByCode, 1);
  assert.equal(w.calls.finish, 1);
  assert.equal(w.msdb.length, 1);
});

test('fake: MSDB times out and the outcome cannot be determined → stop, tell the admin not to retry yet', async () => {
  for (const readByCodeImpl of [() => null, () => { throw new Error('read failed'); }]) {
    const w = world({
      createImpl: () => { throw new Error('[msdb-write] POST /public-course timed out after 10000ms'); },
      readByCodeImpl,
    });
    const res = await runPrivateConversion(w.input(), w.io);
    assert.equal(res.ok, false);
    assert.equal(res.state, 'unknown');
    assert.match(res.error, /อย่าเพิ่งลองใหม่/);
    assert.equal(w.calls.create, 1);
    assert.equal(w.calls.finish, 0);
    assert.equal(w.privateExists, true, 'the private page keeps working');
    assert.equal(w.record.status, CONVERSION_STATUS.CREATING, 'left in flight, so an immediate rerun waits');
    assert.equal(conversionMode({ msdbHit: null, record: w.record, now: NOW }).state, 'unknown');
  }
});

test('fake: step 3 fails after MSDB succeeded → private page intact, rerun RESUMES without creating', async () => {
  let failFinish = true;
  const w = world({
    createImpl: (body, w2) => ({ ok: true, item: addToMsdb(w2, body) }),
    finishImpl: () => (failFinish ? { ok: false, error: 'WriteConflict' } : { ok: true }),
  });
  const first = await runPrivateConversion(w.input(), w.io);
  assert.equal(first.ok, false);
  assert.equal(first.state, 'created');
  assert.equal(first.msdbId, 'm-new');
  assert.match(first.error, /จะไม่สร้างใน MSDB ซ้ำ/);
  assert.equal(w.privateExists, true);
  assert.equal(w.record.status, CONVERSION_STATUS.CREATED);
  assert.equal(w.record.msdbId, 'm-new');

  failFinish = false;
  const second = await runPrivateConversion(w.input(), w.io);
  assert.equal(second.ok, true);
  assert.equal(second.resumed, true);
  assert.equal(w.calls.create, 1, 'the rerun did not create again');
  assert.equal(w.calls.claim, 1, 'nor re-claim');
  assert.equal(w.calls.finish, 2);
  assert.equal(w.msdb.length, 1);
});

test('fake: a FOREIGN MSDB course with the same code is never adopted', async () => {
  // Already there before the conversion started.
  const foreign = { _id: 'f1', course_id: 'priv-ai', course_name: 'Someone else', program: PROGRAM, course_type_public: true, course_type_inhouse: false };
  const w = world({ msdb: [foreign], createImpl: () => { throw new Error('unreachable'); } });
  const res = await runPrivateConversion(w.input(), w.io);
  assert.equal(res.ok, false);
  assert.deepEqual(w.calls, { claim: 0, create: 0, finish: 0, readByCode: 0 });

  // Appeared during an unclear create, with a body that is not ours.
  const w2 = world({
    createImpl: (body, wx) => {
      wx.msdb.push({ ...foreign, course_id: body.course_id });
      throw new Error('[msdb-write] POST /public-course timed out after 10000ms');
    },
  });
  const res2 = await runPrivateConversion(w2.input(), w2.io);
  assert.equal(res2.ok, false);
  assert.equal(res2.state, 'unknown');
  assert.equal(w2.calls.finish, 0);
  assert.equal(w2.privateExists, true);
});

// ── the real resolveCourse, before / during / after ───────────────────────

test('resolveCourse: the alias and the code URL reach the course before, during and after conversion', async () => {
  const ext = { courseId: 'PRIV-AI', urlAlias: '/ai-for-teams', isPublished: true, formerCodes: [] };
  const privateDoc = { ...STORED };
  const msdbRow = { _id: 'm-new', course_id: 'PRIV-AI', course_name: 'AI for Teams' };
  const deps = (state) => ({
    fetchExtensionByAlias: async (a) => (a === ext.urlAlias ? ext : null),
    fetchExtension: async (c) => (c === ext.courseId ? ext : null),
    fetchExtensionByFormerCode: async () => null,
    fetchExtensionByFormerAlias: async () => null,
    fetchCourse: async (c) => (state.msdb && c.toUpperCase() === 'PRIV-AI' ? msdbRow : null),
    fetchPrivateCourse: async (c) => (state.private && c.toUpperCase() === 'PRIV-AI' ? privateDoc : null),
  });

  for (const [phase, state, kind, course] of [
    ['before', { private: true, msdb: false }, 'private', privateDoc],
    ['during', { private: true, msdb: true }, 'private', privateDoc],   // MSDB created, step 3 not yet
    ['after', { private: false, msdb: true }, undefined, msdbRow],
  ]) {
    for (const slug of ['ai-for-teams', 'priv-ai-training-course', 'PRIV-AI-training-course']) {
      const r = await resolveCourse(slug, deps(state));
      assert.ok(r, `${phase}: ${slug} resolves`);
      assert.equal(r.kind, kind, `${phase}: ${slug} kind`);
      assert.equal(r.course, course, `${phase}: ${slug} course`);
      assert.equal(r.extension, ext, `${phase}: ${slug} keeps its extension`);
    }
  }
});

// ── the UI wiring ─────────────────────────────────────────────────────────

test('UI: the button sits on the private editor, is disabled while dirty, and success is a full page load', () => {
  const form = readSource('src/app/admin/courses/_components/CourseForm.jsx').code;
  assert.match(
    form,
    /onClick=\{\(\) => setConvertOpen\(true\)\}\s*disabled=\{dirty\}[\s\S]{0,400}?เปลี่ยนเป็นหลักสูตรปกติ/,
    'disabled while the form has unsaved changes'
  );
  assert.match(form, /\{privateCourse && \(\s*<>\s*<button[\s\S]{0,120}?setConvertOpen/, 'private courses only');

  const dialog = readSource('src/app/admin/courses/_components/PrivateCourseConvertDialog.jsx').code;
  assert.match(dialog, /const \[publish, setPublish\] = useState\(null\)/, 'no preselection for หลังเปลี่ยน');
  assert.match(dialog, /window\.location\.assign\(res\.editPath\)/, 'full page load to the normal editor');
  assert.match(
    dialog,
    /commitCourseVersion\(\{[\s\S]{0,120}?preImage: \{ state: PRE_IMAGE\.ABSENT \}/,
    'the first version entry, as a new normal course gets it'
  );
  assert.match(dialog, /clean\(confirmCode\) === clean\(code\)/, 'the code typed again');
  // On failure: the error is shown and pending released — the choices are state, untouched.
  assert.match(dialog, /setError\(res\?\.error \?\? '[^']+'\);\s*setPending\(false\);/);
});
