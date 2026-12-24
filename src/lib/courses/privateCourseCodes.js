/**
 * READ-ONLY lookups of private course codes, for the MSDB rename screen, its
 * preview and renameCourseCode. Separate from privateCourseStore on purpose:
 * that module also holds the private writers, and the rename PREVIEW must not
 * be able to reach a write through its imports (test/fs/renamePreviewReadOnly).
 * Nothing here writes, and nothing here reaches MSDB.
 */

import { searchTermPattern } from '@/lib/searchTerm';

async function defaultModel() {
  const { dbConnect } = await import('@/lib/db/connect');
  await dbConnect();
  return (await import('@/models/PrivateCourse')).default;
}

/** Every private course code. */
export async function listPrivateCourseCodes({ model } = {}) {
  const M = model ?? (await defaultModel());
  return (await M.distinct('course_id')).map(String);
}

/**
 * `{ _id, course_id }` of the private course whose code matches IGNORING CASE,
 * or null — anchored and escaped like findPrivateCourseCodeInsensitive.
 */
export async function findPrivateCourseIdentityInsensitive(code, { model } = {}) {
  const wanted = String(code ?? '').trim();
  if (!wanted) return null;
  const M = model ?? (await defaultModel());
  const doc = await M.findOne({
    course_id: { $regex: `^${searchTermPattern(wanted)}$`, $options: 'i' },
  })
    .select('_id course_id')
    .lean();
  return doc ? { _id: String(doc._id), course_id: doc.course_id } : null;
}
