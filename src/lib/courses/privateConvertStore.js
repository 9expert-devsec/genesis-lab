/**
 * The Mongo half of turning a PRIVATE course into a normal one: the conversion
 * record (archive + resume marker), the extension lookup, the step-3
 * transaction and its read-back. Every decision lives in
 * lib/courses/privateConvertPlan.
 *
 * NOTHING HERE REACHES MSDB — the MSDB create is the action's, and only the
 * action's (test/fs/privateCourseNoMsdb). Models are imported lazily, for the
 * reason privateCourseStore gives.
 *
 * ── ONE TRANSACTION ─────────────────────────────────────────────────────────
 * Step 3 runs in one MongoDB transaction, as renamePrivateCourse does. If the
 * cluster stops supporting transactions the step FAILS before writing; there
 * is deliberately no unwrapped fallback.
 */

export class ConvertStepError extends Error {
  constructor(step, message) {
    super(message);
    this.step = step;
  }
}

async function models() {
  const { dbConnect } = await import('@/lib/db/connect');
  await dbConnect();
  const [mongoose, pc, ext, conv] = await Promise.all([
    import('mongoose'),
    import('@/models/PrivateCourse'),
    import('@/models/CourseExtension'),
    import('@/models/PrivateCourseConversion'),
  ]);
  return {
    mongoose: mongoose.default,
    PrivateCourse: pc.default,
    CourseExtension: ext.CourseExtension ?? ext.default,
    PrivateCourseConversion: conv.default,
  };
}

export async function findConversionRecord(privateId) {
  const { PrivateCourseConversion } = await models();
  return PrivateCourseConversion.findOne({ privateId }).lean();
}

/** The extension row for the stored code — EXACT, as the edit page reads it. */
export async function findExtensionForConvert(code) {
  const { CourseExtension } = await models();
  return CourseExtension.findOne(
    { courseId: code },
    { _id: 1, courseId: 1, urlAlias: 1, formerAliases: 1, upstreamId: 1, isPublished: 1 }
  ).lean();
}

/**
 * Write the `creating` record — OPTIMISTICALLY. With no earlier record it is an
 * insert, and the unique `privateId` index turns a second admin's simultaneous
 * click into a duplicate-key failure. With one, the update matches only if the
 * record is still exactly what this run read. Either way: false = not claimed.
 */
export async function claimConversion(privateId, prev, doc) {
  const { PrivateCourseConversion } = await models();
  if (!prev) {
    try {
      await PrivateCourseConversion.create({ privateId, ...doc });
      return true;
    } catch {
      return false;
    }
  }
  const res = await PrivateCourseConversion.updateOne(
    { _id: prev._id, status: prev.status, attemptAt: prev.attemptAt ?? null },
    { $set: { ...doc, msdbId: '', lastError: '' } }
  );
  return res?.matchedCount === 1;
}

export async function markConversion(privateId, fields) {
  const { PrivateCourseConversion } = await models();
  await PrivateCourseConversion.updateOne({ privateId }, { $set: fields });
}

/**
 * STEP 3, in one transaction:
 *   1. the private document, read inside the transaction (it must still exist);
 *   2. the extension row → `upstreamId` + `isPublished`; nothing else touched.
 *      No row: insert a minimal one WITHOUT a `urlAlias` key at all — the
 *      index is unique + sparse, and sparse skips an ABSENT key but indexes a
 *      null, so a null would collide with any other alias-less row;
 *   3. the record → `converted`, with the copy refreshed to exactly (1);
 *   4. the private document removed.
 */
export async function finishConversion({ privateId, code, msdbId, publish, extension }) {
  const { mongoose, PrivateCourse, CourseExtension, PrivateCourseConversion } = await models();
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const doc = await PrivateCourse.findOne({ _id: privateId, course_id: code }).session(session).lean();
      if (!doc) throw new ConvertStepError('private_courses', 'ไม่พบ Private Course นี้แล้ว — อาจถูกลบหรือเปลี่ยนรหัสระหว่างทำงาน');

      let extensionBefore = null;
      if (extension) {
        extensionBefore = {
          _id: String(extension._id),
          upstreamId: extension.upstreamId ?? '',
          isPublished: extension.isPublished !== false,
        };
        const res = await CourseExtension.updateOne(
          { _id: extension._id, courseId: code },
          { $set: { upstreamId: msdbId, isPublished: publish } },
          { session }
        );
        if (res?.matchedCount !== 1) {
          throw new ConvertStepError('course_extensions', 'ข้อมูล SEO/แกลเลอรีของหลักสูตรนี้เปลี่ยนไประหว่างทำงาน');
        }
      } else {
        const existing = await CourseExtension.countDocuments({ courseId: code }).session(session);
        if (existing > 0) {
          throw new ConvertStepError('course_extensions', 'มีข้อมูล SEO/แกลเลอรีของรหัสนี้เกิดขึ้นระหว่างทำงาน');
        }
        const row = new CourseExtension({ courseId: code, upstreamId: msdbId, isPublished: publish }).toObject();
        delete row.urlAlias;
        const now = new Date();
        await CourseExtension.collection.insertOne({ ...row, createdAt: now, updatedAt: now }, { session });
      }

      const rec = await PrivateCourseConversion.updateOne(
        { privateId },
        {
          $set: {
            status: 'converted',
            msdbId,
            snapshot: doc,
            extensionBefore,
            convertedAt: new Date(),
          },
        },
        { session }
      );
      if (rec?.matchedCount !== 1) throw new ConvertStepError('private_course_conversions', 'ไม่พบบันทึกการเปลี่ยน');

      const del = await PrivateCourse.deleteOne({ _id: privateId, course_id: code }, { session });
      if (del?.deletedCount !== 1) throw new ConvertStepError('private_courses', 'ลบ Private Course ไม่สำเร็จ');
    });
    return { ok: true };
  } catch (err) {
    const unknownCommit =
      typeof err?.hasErrorLabel === 'function' && err.hasErrorLabel('UnknownTransactionCommitResult');
    return { ok: false, step: err?.step ?? null, error: err?.message ?? 'เขียนข้อมูลไม่สำเร็จ', unknownCommit };
  } finally {
    await session.endSession();
  }
}

/** After a failed step 3: 'private' (still there), 'converted' (it committed), or null. */
export async function readBackConversion(privateId) {
  const { PrivateCourse, PrivateCourseConversion } = await models();
  const [doc, rec] = await Promise.all([
    PrivateCourse.findById(privateId).select('_id').lean(),
    PrivateCourseConversion.findOne({ privateId }).select('status').lean(),
  ]);
  if (doc) return 'private';
  if (rec?.status === 'converted') return 'converted';
  return null;
}
