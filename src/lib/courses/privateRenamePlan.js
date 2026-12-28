/**
 * Renaming a PRIVATE course's code — every decision, as pure functions.
 *
 * ── WHY A SEPARATE FLOW FROM renameCourseCode ───────────────────────────────
 * A private course lives only in genesis, split across three collections that
 * are joined by the CODE:
 *
 *   private_courses.course_id        (uppercase)  the course body
 *   course_extensions.courseId                    alias, SEO, gallery, rich
 *                                                 bodies, publish state
 *   course_outline_files.courseId    (lowercase)  outline upload records
 *
 * The MSDB rename (lib/actions/course-rename) is upstream-first and addressed
 * by `CourseExtension.upstreamId`, which a private course never has — so it
 * stopped at "no upstreamId" and told the admin to run a backfill that cannot
 * help. Changing `private_courses.course_id` by hand then detached the
 * extension: the form opened with empty SEO and gallery, and the old alias was
 * refused as belonging to "another" course. This flow moves all three together.
 *
 * ── WHAT A RENAME DOES TO THE URLS ──────────────────────────────────────────
 * `urlAlias` is untouched, so the pretty URL keeps working. The OLD derived
 * path `/<old>-training-course` is added to `formerAliases`, which resolveCourse
 * (path 1b) follows to the renamed course and redirects to its canonical URL.
 * The old code joins `formerCodes`. Renaming BACK removes the new code and the
 * new derived path from this course's own history, so nothing redirects to
 * itself.
 *
 * Pure: no React, db, models or next/*. The writes are performed by the action
 * through `applyPrivateRename`, inside one MongoDB transaction.
 */

import { normaliseCourseId } from '@/lib/courses/courseIdAvailability';
import { normaliseAlias } from '@/lib/courses/aliasAvailability';
import { FORMER_ALIAS_CAP } from '@/lib/courses/aliasHistory';
// Re-exported so callers of the plan have one import; defined dependency-free.
export { privateEditPath, privateRenameExplanation } from '@/lib/courses/privateRenameNotice';

const SUFFIX = '-training-course';

/** `/<code>-training-course`, lowercase with a leading slash — or null. */
export function derivedAlias(code) {
  const c = normaliseCourseId(code);
  return c ? normaliseAlias(`${c}${SUFFIX}`) : null;
}

/**
 * Step 1 — the typed code alone. Returns `{ ok: true, to }` or a refusal.
 * The create flow accepts any non-empty code (shapePayload trims it, the store
 * uppercases it); this is the same rule, plus "must actually change".
 */
export function normaliseNewCode({ from, newCode }) {
  const to = normaliseCourseId(newCode);
  if (!to) return { ok: false, field: 'newCode', error: 'กรุณากรอกรหัสใหม่' };
  if (to === normaliseCourseId(from)) {
    return { ok: false, field: 'newCode', error: 'รหัสใหม่เหมือนรหัสเดิม — ไม่มีอะไรต้องเปลี่ยน' };
  }
  return { ok: true, to };
}

/**
 * Step 2 — every collision, decided from lookups the action already made.
 * The first refusal wins; null means the rename may proceed.
 *
 * @param {object} input
 * @param {string} input.from   the stored current code
 * @param {string} input.to     the normalised new code
 * @param {object|null} input.codeRefusal  courseIdRefusal's answer for `to`
 *   (MSDB, course_extensions, private_courses — or a failed lookup)
 * @param {{courseId:string, formerCodes?:string[]}[]} input.formerCodeOwners
 *   extension rows whose formerCodes contain `to` (any course, this one included)
 * @param {object|null} input.aliasRefusal  checkAliasAvailable's answer for
 *   `/<to>-training-course`, scoped to other courses
 * @param {number} input.newOutlineCount  course_outline_files rows already on `to`
 */
export function privateRenameRefusal({
  from,
  to,
  codeRefusal = null,
  formerCodeOwners = [],
  aliasRefusal = null,
  newOutlineCount = 0,
} = {}) {
  if (codeRefusal) return { ok: false, field: 'newCode', error: codeRefusal.error };

  const self = normaliseCourseId(from);
  const other = (formerCodeOwners ?? []).find((row) => normaliseCourseId(row?.courseId) !== self);
  if (other) {
    return {
      ok: false,
      field: 'newCode',
      error:
        `รหัส "${to}" เคยเป็นรหัสของหลักสูตร "${other.courseId}" มาก่อน — `
        + 'ใช้ซ้ำจะทำให้ลิงก์และใบเสนอราคาเก่าชี้ผิดหลักสูตร',
    };
  }

  if (aliasRefusal) {
    return {
      ok: false,
      field: 'newCode',
      error: `ที่อยู่ ${derivedAlias(to)} ของรหัสใหม่ใช้ไม่ได้ — ${aliasRefusal.error}`,
    };
  }

  if (Number(newOutlineCount) > 0) {
    return {
      ok: false,
      field: 'newCode',
      error:
        `มีไฟล์ Outline ของรหัส "${to}" อยู่แล้ว ${newOutlineCount} รายการ — `
        + 'ย้ายไฟล์ของหลักสูตรนี้ไปทับไม่ได้ กรุณาใช้รหัสอื่น',
    };
  }

  return null;
}

/** Codes, uppercased and de-duplicated, order kept. */
function cleanCodes(list) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const c = normaliseCourseId(raw);
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}

function cleanAliases(list) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const a = normaliseAlias(raw);
    if (a && !out.includes(a)) out.push(a);
  }
  return out;
}

/**
 * The extension's history after the rename.
 *
 *   formerCodes:   + old code (moved to the end), − new code (rename back)
 *   formerAliases: + old derived path (unless it IS the current alias),
 *                  − new derived path (rename back), capped like aliasHistory
 */
export function nextExtensionHistory({ from, to, extension }) {
  const oldCode = normaliseCourseId(from);
  const newCode = normaliseCourseId(to);
  const current = normaliseAlias(extension?.urlAlias);
  const oldPath = derivedAlias(oldCode);
  const newPath = derivedAlias(newCode);

  const codes = cleanCodes(extension?.formerCodes).filter((c) => c !== oldCode && c !== newCode);
  codes.push(oldCode);

  const aliases = cleanAliases(extension?.formerAliases).filter((a) => a !== oldPath && a !== newPath);
  if (oldPath && oldPath !== current) aliases.push(oldPath);

  return {
    formerCodes: codes,
    formerAliases: FORMER_ALIAS_CAP > 0 ? aliases.slice(-FORMER_ALIAS_CAP) : [],
  };
}

/**
 * Step 3 — the three updates, as data. Each filter names the OLD code as well
 * as the row, so a concurrent change to the same row makes the update match
 * nothing — which `applyPrivateRename` treats as a failure, not a success.
 *
 * `extension` is null when the course has no extension row: none is created.
 * Only `courseId`, `formerCodes` and `formerAliases` are set on it — `urlAlias`
 * and every other field stay exactly as they are.
 */
export function planPrivateRename({ privateId, from, to, extension = null }) {
  const oldLower = String(from ?? '').trim().toLowerCase();
  const newCode = normaliseCourseId(to);
  const history = extension ? nextExtensionHistory({ from, to: newCode, extension }) : null;

  return {
    from,
    to: newCode,
    privateCourse: {
      filter: { _id: privateId, course_id: from },
      update: { $set: { course_id: newCode } },
    },
    extension: extension
      ? {
          filter: { _id: extension._id, courseId: extension.courseId },
          update: {
            $set: {
              courseId: newCode,
              formerCodes: history.formerCodes,
              formerAliases: history.formerAliases,
            },
          },
        }
      : null,
    // Rows only. The files, `legacyPath` and `publicId` stay where they are, so
    // every existing outline link keeps working.
    outlines: {
      filter: { courseId: oldLower },
      update: { $set: { courseId: newCode.toLowerCase() } },
    },
  };
}

/** A write that touched the wrong number of rows. */
export class PrivateRenameStepError extends Error {
  constructor(step, message) {
    super(message);
    this.name = 'PrivateRenameStepError';
    this.step = step;
  }
}

/**
 * Step 4 — run the plan. All three writes happen inside `transaction`, so a
 * failure at any step aborts the whole set and nothing is written.
 *
 * @param {ReturnType<typeof planPrivateRename>} plan
 * @param {object} io
 * @param {(fn: (session) => Promise<void>) => Promise<void>} io.transaction
 * @param {{privateCourse, extension, outlines}} io.write  each `(step, session)`
 *   → `{ matched, modified }`
 * @returns {Promise<{ok: true, counts}|{ok: false, step: string|null, error: string, unknownCommit: boolean}>}
 */
export async function applyPrivateRename(plan, { transaction, write }) {
  let counts = {};
  try {
    await transaction(async (session) => {
      // Reset inside: a transaction runner may retry the callback.
      counts = {};

      const pc = await write.privateCourse(plan.privateCourse, session);
      if (pc?.matched !== 1) {
        throw new PrivateRenameStepError('private_courses', 'ไม่พบ Private Course ด้วยรหัสเดิม — อาจถูกแก้ไขไปแล้ว');
      }
      counts.privateCourse = pc.modified ?? 0;

      if (plan.extension) {
        const ext = await write.extension(plan.extension, session);
        if (ext?.matched !== 1) {
          throw new PrivateRenameStepError('course_extensions', 'ข้อมูล SEO/แกลเลอรีของรหัสเดิมเปลี่ยนไประหว่างทำงาน');
        }
        counts.courseExtension = ext.modified ?? 0;
      } else {
        counts.courseExtension = 0;
      }

      const out = await write.outlines(plan.outlines, session);
      counts.courseOutlineFile = out?.modified ?? 0;
    });
    return { ok: true, counts };
  } catch (err) {
    const unknownCommit =
      typeof err?.hasErrorLabel === 'function' && err.hasErrorLabel('UnknownTransactionCommitResult');
    return {
      ok: false,
      step: err?.step ?? null,
      error: err?.message ?? 'เขียนข้อมูลไม่สำเร็จ',
      unknownCommit,
    };
  }
}

/**
 * What the data looks like after a FAILED rename, from a read-back. Never
 * guessed: `oldRows`/`newRows` are counts the action re-read by `_id` and code.
 *
 * @returns {{state: 'unchanged'|'renamed'|'mixed'|'unknown', message: string}}
 */
export function describeFailedRename({ from, to, readBack }) {
  if (!readBack) {
    return {
      state: 'unknown',
      message:
        'ตรวจสอบสถานะข้อมูลหลังเกิดข้อผิดพลาดไม่ได้ — กรุณาโหลดหน้านี้ใหม่และดูว่ารหัสหลักสูตรเป็นรหัสใด '
        + 'ก่อนลองอีกครั้ง',
    };
  }
  const { privateCode, oldRows, newRows } = readBack;
  const onOld = normaliseCourseId(privateCode) === normaliseCourseId(from) && newRows === 0;
  const onNew = normaliseCourseId(privateCode) === normaliseCourseId(to) && oldRows === 0;
  if (onOld) {
    return { state: 'unchanged', message: `ข้อมูลยังเป็นรหัสเดิม "${from}" ทั้งหมด — ไม่มีอะไรถูกเปลี่ยน` };
  }
  if (onNew) {
    return { state: 'renamed', message: `ข้อมูลทั้งหมดเป็นรหัสใหม่ "${to}" แล้ว — โหลดหน้านี้ใหม่` };
  }
  return {
    state: 'mixed',
    message:
      `ข้อมูลไม่ตรงกัน: Private Course เป็นรหัส "${privateCode ?? '—'}", `
      + `แถวที่ยังเป็นรหัสเดิม ${oldRows}, แถวที่เป็นรหัสใหม่ ${newRows} — `
      + 'อย่าแก้ไขหลักสูตรนี้ และแจ้งผู้ดูแลระบบ',
  };
}
