/**
 * The Mongo half of renaming a PRIVATE course — lookups, the transactional
 * write, and the read-back. Every decision lives in lib/courses/privateRenamePlan.
 *
 * ══ NOTHING HERE MAY REACH MSDB ═════════════════════════════════════════════
 * Same rule as privateCourseStore, pinned by test/fs/privateCourseNoMsdb: no
 * msdb-write, no aiFetch, no upstream client. Models are imported lazily for
 * the reason privateCourseStore gives (`@/lib/db/connect` throws at load when
 * MONGODB_URI is unset).
 *
 * ── ONE TRANSACTION ─────────────────────────────────────────────────────────
 * The three writes run in one MongoDB transaction, as the bundle registration
 * route already does (see its note on why a transaction must never degrade to
 * an unwrapped write). If the cluster ever stops supporting transactions the
 * rename FAILS before writing anything; there is deliberately no fallback.
 */

import { applyPrivateRename } from '@/lib/courses/privateRenamePlan';
import { searchTermPattern } from '@/lib/searchTerm';

async function models() {
  const { dbConnect } = await import('@/lib/db/connect');
  await dbConnect();
  const [mongoose, pc, ext, outline] = await Promise.all([
    import('mongoose'),
    import('@/models/PrivateCourse'),
    import('@/models/CourseExtension'),
    import('@/models/CourseOutlineFile'),
  ]);
  return {
    mongoose: mongoose.default,
    PrivateCourse: pc.default,
    CourseExtension: ext.CourseExtension ?? ext.default,
    CourseOutlineFile: outline.default,
  };
}

/** The extension row for the stored code — EXACT, as the edit page reads it. */
export async function findExtensionForRename(code) {
  const { CourseExtension } = await models();
  return CourseExtension.findOne(
    { courseId: code },
    { _id: 1, courseId: 1, urlAlias: 1, formerCodes: 1, formerAliases: 1 }
  ).lean();
}

/** Extension rows whose `formerCodes` contain `code`, case-insensitively. */
export async function findFormerCodeOwners(code) {
  const { CourseExtension } = await models();
  return CourseExtension.find(
    { formerCodes: { $elemMatch: { $regex: `^${searchTermPattern(code)}$`, $options: 'i' } } },
    { _id: 0, courseId: 1, formerCodes: 1 }
  ).lean();
}

/** `course_outline_files` rows already on `code` (stored lowercase). */
export async function countOutlineRows(code) {
  const { CourseOutlineFile } = await models();
  return CourseOutlineFile.countDocuments({ courseId: String(code ?? '').trim().toLowerCase() });
}

/** Run the plan inside one transaction. See applyPrivateRename for the result. */
export async function runPrivateRename(plan) {
  const { mongoose, PrivateCourse, CourseExtension, CourseOutlineFile } = await models();
  const counted = (res) => ({ matched: res?.matchedCount ?? 0, modified: res?.modifiedCount ?? 0 });

  return applyPrivateRename(plan, {
    transaction: async (fn) => {
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(() => fn(session));
      } finally {
        await session.endSession();
      }
    },
    write: {
      privateCourse: async (step, session) =>
        counted(await PrivateCourse.updateOne(step.filter, step.update, { session })),
      extension: async (step, session) =>
        counted(await CourseExtension.updateOne(step.filter, step.update, { session })),
      outlines: async (step, session) =>
        counted(await CourseOutlineFile.updateMany(step.filter, step.update, { session })),
    },
  });
}

/**
 * Re-read where the data actually is after a failure: the private row's code
 * (by `_id`), and how many extension + outline rows sit on each code.
 * Returns null when the read itself fails.
 */
export async function readBackPrivateRename({ id, from, to }) {
  try {
    const { PrivateCourse, CourseExtension, CourseOutlineFile } = await models();
    const [doc, extOld, extNew, outOld, outNew] = await Promise.all([
      PrivateCourse.findById(id).select('course_id').lean(),
      CourseExtension.countDocuments({ courseId: from }),
      CourseExtension.countDocuments({ courseId: to }),
      CourseOutlineFile.countDocuments({ courseId: String(from).toLowerCase() }),
      CourseOutlineFile.countDocuments({ courseId: String(to).toLowerCase() }),
    ]);
    return {
      privateCode: doc?.course_id ?? null,
      oldRows: extOld + outOld,
      newRows: extNew + outNew,
    };
  } catch {
    return null;
  }
}
