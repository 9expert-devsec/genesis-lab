import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  derivedAlias,
  normaliseNewCode,
  privateRenameRefusal,
  planPrivateRename,
  nextExtensionHistory,
  applyPrivateRename,
  describeFailedRename,
  privateRenameExplanation,
} from '@/lib/courses/privateRenamePlan';
import { resolveCourse } from '@/lib/resolveCourse';
import { buildRenamePreview } from '@/lib/courses/renameCoursePreview';
import { normaliseCourseId } from '@/lib/courses/courseIdAvailability';

/**
 * Renaming a PRIVATE course moves three genesis collections together
 * (private_courses, course_extensions, course_outline_files) and never MSDB.
 * Everything decided here is pure; the action only gathers lookups and runs
 * the plan in a transaction.
 */

const EXT = () => ({
  _id: 'ext1',
  courseId: 'PRIV-OLD',
  urlAlias: '/pretty-course',
  metaTitle: 'kept',
  formerCodes: [],
  formerAliases: [],
});

/** Apply a plan step's `$set` to a plain object — enough for these shapes. */
const applySet = (doc, step) => ({ ...doc, ...step.update.$set });

// ── the typed code ─────────────────────────────────────────────────────────

test('new code: normalised like create; empty and unchanged are refused', () => {
  assert.deepEqual(normaliseNewCode({ from: 'PRIV-OLD', newCode: '  priv-new ' }), { ok: true, to: 'PRIV-NEW' });
  assert.equal(normaliseNewCode({ from: 'PRIV-OLD', newCode: '   ' }).ok, false);
  assert.equal(normaliseNewCode({ from: 'PRIV-OLD', newCode: 'priv-old' }).ok, false, 'case-only is unchanged');
});

test('derived path is lowercase with a leading slash', () => {
  assert.equal(derivedAlias('PRIV-OLD'), '/priv-old-training-course');
  assert.equal(derivedAlias(''), null);
});

// ── refusals, each before any write ────────────────────────────────────────

test('no collision → may proceed', () => {
  assert.equal(privateRenameRefusal({ from: 'PRIV-OLD', to: 'PRIV-NEW' }), null);
});

test('a code used in MSDB / extensions / private_courses (courseIdRefusal) is refused', () => {
  const r = privateRenameRefusal({
    from: 'PRIV-OLD', to: 'EXCEL',
    codeRefusal: { field: 'course_id', error: 'รหัสหลักสูตร "EXCEL" มีอยู่แล้วในระบบ' },
  });
  assert.equal(r.ok, false);
  assert.match(r.error, /EXCEL/);
});

test("another course's former code is refused; this course's own is not", () => {
  const other = privateRenameRefusal({
    from: 'PRIV-OLD', to: 'GONE', formerCodeOwners: [{ courseId: 'SOMEONE-ELSE', formerCodes: ['GONE'] }],
  });
  assert.equal(other.ok, false);
  assert.match(other.error, /SOMEONE-ELSE/);
  const own = privateRenameRefusal({
    from: 'PRIV-OLD', to: 'GONE', formerCodeOwners: [{ courseId: 'priv-old', formerCodes: ['GONE'] }],
  });
  assert.equal(own, null);
});

test('a derived path another course holds as an alias is refused', () => {
  const r = privateRenameRefusal({
    from: 'PRIV-OLD', to: 'PRIV-NEW', aliasRefusal: { field: 'urlAlias', error: 'ถูกใช้โดย X' },
  });
  assert.equal(r.ok, false);
  assert.match(r.error, /\/priv-new-training-course/);
});

test('existing outline rows on the new code are refused', () => {
  const r = privateRenameRefusal({ from: 'PRIV-OLD', to: 'PRIV-NEW', newOutlineCount: 2 });
  assert.equal(r.ok, false);
  assert.match(r.error, /Outline/);
});

// ── the update shapes ──────────────────────────────────────────────────────

test('normal rename: three updates, filtered on the old code, urlAlias untouched', () => {
  const plan = planPrivateRename({ privateId: 'pc1', from: 'PRIV-OLD', to: 'priv-new', extension: EXT() });
  assert.deepEqual(plan.privateCourse, {
    filter: { _id: 'pc1', course_id: 'PRIV-OLD' },
    update: { $set: { course_id: 'PRIV-NEW' } },
  });
  assert.deepEqual(plan.extension.filter, { _id: 'ext1', courseId: 'PRIV-OLD' });
  assert.deepEqual(plan.extension.update, {
    $set: {
      courseId: 'PRIV-NEW',
      formerCodes: ['PRIV-OLD'],
      formerAliases: ['/priv-old-training-course'],
    },
  });
  assert.ok(!('urlAlias' in plan.extension.update.$set), 'the alias is not rewritten');
  assert.deepEqual(plan.outlines, {
    filter: { courseId: 'priv-old' },
    update: { $set: { courseId: 'priv-new' } },
  });
  // Only the row's courseId moves — legacyPath/publicId are not in the update.
  assert.deepEqual(Object.keys(plan.outlines.update.$set), ['courseId']);
});

test('no extension row: none is created', () => {
  const plan = planPrivateRename({ privateId: 'pc1', from: 'PRIV-OLD', to: 'PRIV-NEW', extension: null });
  assert.equal(plan.extension, null);
  assert.equal(plan.privateCourse.update.$set.course_id, 'PRIV-NEW');
});

test('an old derived path that IS the current alias is not added to formerAliases', () => {
  const h = nextExtensionHistory({
    from: 'PRIV-OLD', to: 'PRIV-NEW', extension: { ...EXT(), urlAlias: '/priv-old-training-course' },
  });
  assert.deepEqual(h.formerAliases, []);
});

test('rename back: the new code and new derived path leave this course\'s own history', () => {
  // A → B
  let ext = EXT();
  ext = applySet(ext, planPrivateRename({ privateId: 'pc1', from: 'PRIV-OLD', to: 'PRIV-NEW', extension: ext }).extension);
  assert.deepEqual(ext.formerCodes, ['PRIV-OLD']);
  // The collision check lets this course reuse its own former code …
  assert.equal(
    privateRenameRefusal({ from: 'PRIV-NEW', to: 'PRIV-OLD', formerCodeOwners: [{ courseId: ext.courseId, formerCodes: ext.formerCodes }] }),
    null
  );
  // B → A
  ext = applySet(ext, planPrivateRename({ privateId: 'pc1', from: 'PRIV-NEW', to: 'PRIV-OLD', extension: ext }).extension);
  assert.equal(ext.courseId, 'PRIV-OLD');
  assert.deepEqual(ext.formerCodes, ['PRIV-NEW'], 'PRIV-OLD is current again, not former');
  assert.deepEqual(ext.formerAliases, ['/priv-new-training-course'], 'nothing redirects to itself');
  assert.equal(ext.urlAlias, '/pretty-course');
  assert.equal(ext.metaTitle, 'kept');
});

// ── the transactional apply ────────────────────────────────────────────────

/** An in-memory store whose `transaction` restores a snapshot on throw — the abort. */
function fakeStore({ failAt = null } = {}) {
  const db = {
    privateCourse: { _id: 'pc1', course_id: 'PRIV-OLD' },
    extension: EXT(),
    outlines: [{ courseId: 'priv-old', lang: 'th', legacyPath: '/files/course-outline/priv-old.pdf' }],
  };
  const sessions = [];
  const io = {
    transaction: async (fn) => {
      const snapshot = structuredClone(db);
      try {
        await fn('S');
      } catch (err) {
        Object.assign(db, snapshot); // abort
        throw err;
      }
    },
    write: {
      privateCourse: async (step, session) => {
        sessions.push(session);
        if (failAt === 'privateCourse') throw new Error('boom 1');
        db.privateCourse = applySet(db.privateCourse, step);
        return { matched: 1, modified: 1 };
      },
      extension: async (step, session) => {
        sessions.push(session);
        if (failAt === 'extension') throw new Error('boom 2');
        db.extension = applySet(db.extension, step);
        return { matched: 1, modified: 1 };
      },
      outlines: async (step, session) => {
        sessions.push(session);
        db.outlines = db.outlines.map((o) =>
          o.courseId === step.filter.courseId ? { ...o, ...step.update.$set } : o
        );
        return { matched: db.outlines.length, modified: db.outlines.length };
      },
    },
  };
  return { db, io, sessions };
}

const PLAN = () => planPrivateRename({ privateId: 'pc1', from: 'PRIV-OLD', to: 'PRIV-NEW', extension: EXT() });

test('all three writes succeed inside one transaction session', async () => {
  const { db, io, sessions } = fakeStore();
  const res = await applyPrivateRename(PLAN(), io);
  assert.equal(res.ok, true);
  assert.deepEqual(res.counts, { privateCourse: 1, courseExtension: 1, courseOutlineFile: 1 });
  assert.deepEqual(sessions, ['S', 'S', 'S'], 'every write carries the session');
  assert.equal(db.privateCourse.course_id, 'PRIV-NEW');
  assert.equal(db.extension.courseId, 'PRIV-NEW');
  assert.equal(db.outlines[0].courseId, 'priv-new');
  assert.equal(db.outlines[0].legacyPath, '/files/course-outline/priv-old.pdf', 'files not moved');
});

test('a failed second write restores the first, and success is not reported', async () => {
  const { db, io } = fakeStore({ failAt: 'extension' });
  const res = await applyPrivateRename(PLAN(), io);
  assert.equal(res.ok, false);
  assert.match(res.error, /boom 2/);
  assert.equal(db.privateCourse.course_id, 'PRIV-OLD', 'the first write was put back');
  assert.equal(db.extension.courseId, 'PRIV-OLD');
});

test('an update that matches no row (concurrent change) is a failure, and rolls back', async () => {
  const { db, io } = fakeStore();
  io.write.extension = async () => ({ matched: 0, modified: 0 });
  const res = await applyPrivateRename(PLAN(), io);
  assert.equal(res.ok, false);
  assert.equal(res.step, 'course_extensions');
  assert.equal(db.privateCourse.course_id, 'PRIV-OLD');
});

test('the failure report comes from the read-back, never a guess', () => {
  assert.equal(describeFailedRename({ from: 'A', to: 'B', readBack: { privateCode: 'A', oldRows: 2, newRows: 0 } }).state, 'unchanged');
  assert.equal(describeFailedRename({ from: 'A', to: 'B', readBack: { privateCode: 'B', oldRows: 0, newRows: 2 } }).state, 'renamed');
  assert.equal(describeFailedRename({ from: 'A', to: 'B', readBack: { privateCode: 'B', oldRows: 1, newRows: 1 } }).state, 'mixed');
  assert.equal(describeFailedRename({ from: 'A', to: 'B', readBack: null }).state, 'unknown');
});

// ── the URLs after a rename, through the real resolver ─────────────────────

test('after a rename the alias, the new derived path and the old derived path all reach the course', async () => {
  const course = { _id: 'pc1', course_id: 'PRIV-OLD', course_name: 'Private' };
  const plan = planPrivateRename({ privateId: 'pc1', from: 'PRIV-OLD', to: 'PRIV-NEW', extension: EXT() });
  const renamed = applySet(course, plan.privateCourse);
  const ext = applySet(EXT(), plan.extension);

  const deps = {
    fetchExtensionByAlias: async (alias) => (alias === ext.urlAlias ? ext : null),
    fetchExtension: async (code) => (code === ext.courseId ? ext : null),
    fetchExtensionByFormerCode: async () => null,
    fetchExtensionByFormerAlias: async (alias) => (ext.formerAliases.includes(alias) ? ext : null),
    fetchCourse: async () => null, // a private course is never in MSDB
    fetchPrivateCourse: async (code) => (normaliseCourseId(code) === renamed.course_id ? renamed : null),
  };

  for (const slug of ['pretty-course', 'priv-new-training-course', 'priv-old-training-course']) {
    const hit = await resolveCourse(slug, deps);
    assert.ok(hit, `${slug} resolves`);
    assert.equal(hit.kind, 'private', slug);
    assert.equal(hit.course.course_id, 'PRIV-NEW', slug);
    assert.equal(hit.extension?.metaTitle, 'kept', `${slug} carries the extension`);
  }
  // the old derived path reaches it through the former alias — a redirect
  assert.equal((await resolveCourse('priv-old-training-course', deps)).mode, 'alias-former');
});

// ── the MSDB rename screen meets a private code ────────────────────────────

test('MSDB rename preview: a private OLD code is refused with the private explanation', () => {
  const p = buildRenamePreview({
    oldCode: 'PRIV-OLD', newCode: 'PRIV-NEW', msdbCodes: ['EXCEL'],
    extensionCodes: ['PRIV-OLD'], privateCodes: ['PRIV-OLD'], matches: {},
  });
  assert.equal(p.ok, false);
  assert.ok(p.blocked.includes(privateRenameExplanation('PRIV-OLD')));
  assert.ok(!p.detached.codes.includes('PRIV-OLD'), 'a private code is never "detached"');
});

test('MSDB rename preview: a NEW code held by a private course is a collision', () => {
  const p = buildRenamePreview({
    oldCode: 'EXCEL', newCode: 'priv-x', msdbCodes: ['EXCEL'],
    extensionCodes: ['EXCEL'], privateCodes: ['PRIV-X'], matches: {},
  });
  assert.equal(p.ok, false);
  assert.equal(p.collision.inPrivate, 'PRIV-X');
  assert.ok(p.blocked.some((b) => b.includes('Private Course: "PRIV-X"')));
});

test('CONTROL: without private codes the same preview is not blocked by them', () => {
  const p = buildRenamePreview({
    oldCode: 'EXCEL', newCode: 'PRIV-X', msdbCodes: ['EXCEL'], extensionCodes: ['EXCEL'], matches: {},
  });
  assert.equal(p.collision.inPrivate, null);
});
