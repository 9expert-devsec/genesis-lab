/**
 * /admin/courses/rename — the course-code rename DRY RUN, and only that.
 *
 * ── WHY ITS OWN SCREEN RATHER THAN A FIELD ON THE EDIT FORM ────────────────
 * A rename is a migration across twelve stores in two phases, not an edit. Put
 * beside `course_id` on the course form it would teach exactly the wrong mental
 * model — that this is another field, that saving is the whole of it, and that
 * the URL and the SEO look after themselves. The form already shows the code as
 * non-editable for that reason; this is where the answer to "then how do I
 * change it" lives, and it is reached from there by a link.
 *
 * `/admin/courses/rename` resolves to the `courses` RBAC key by the prefix rule
 * in lib/rbac/pages.js, so no permission entry is added. The static segment
 * wins over the sibling `[courseId]` route in Next's matcher, and `[courseId]`
 * takes an MSDB ObjectId rather than a code, so nothing can collide with it.
 *
 * NO RENAME CONTROL EXISTS HERE. The write action is not imported anywhere in
 * this subtree — asserted in test/fs/renameUiNoWrite rather than promised.
 */

import { requirePage } from '@/lib/rbac/guard';
import { courseListQuery } from '@/lib/courses/adminListQuery';
import { listPublicCourses } from '@/lib/api/public-courses';
import { dbConnect } from '@/lib/db/connect';
import { CourseExtension } from '@/models/CourseExtension';
import { detachedGenesisCodes } from '@/lib/courses/renameCoursePreview';
import { RenamePreviewClient } from './_components/RenamePreviewClient';
import Link from 'next/link';
import { withListQuery } from '@/lib/courses/adminListQuery';
import {
  listPrivateCourseCodes,
  findPrivateCourseIdentityInsensitive,
} from '@/lib/courses/privateCourseCodes';
import { privateRenameExplanation, privateEditPath } from '@/lib/courses/privateRenameNotice';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'ตรวจสอบการเปลี่ยนรหัสหลักสูตร',
  robots: { index: false, follow: false },
};

export default async function CourseRenamePreviewPage({ searchParams }) {
  await requirePage('courses');

  /**
   * THE DEEP-LINKED COURSE, READ HERE AND PASSED DOWN.
   *
   * The course edit form links here as `?course=<course_id>`, so an admin who
   * was already looking at a course arrives with it selected instead of having
   * to find it again.
   *
   * Read from `searchParams` on EVERY render and handed over as a prop — never
   * copied into `useState` in the client. That is the rule the register in
   * test/fs/urlFilterNoState exists for: a URL value seeded once into state
   * goes stale the moment a navigation keeps the component instance, and this
   * screen is not going to be the next entry on it.
   *
   * The CODE and not the ObjectId: the picker is keyed on `course_id`, the
   * preview action takes a code, and the code is the thing being renamed. An
   * `_id` would need a second lookup to become any of those.
   */
  const sp = await searchParams;
  // The course list's filter, carried in by the edit form's link so ← can put
  // it back — the same chain the promos/FAQ page is on (lib/courses/adminListQuery).
  const listQuery = courseListQuery(sp);
  const raw = sp?.course;
  const course = (Array.isArray(raw) ? raw[0] : raw ?? '').toString().trim();

  // includeHidden — the picker must offer every course the admin can manage,
  // for the same reason the management table does: a hidden course is exactly
  // the kind whose code nobody has looked at in a while.
  const [res, extensionCodes, privateCodes, privateHit] = await Promise.all([
    listPublicCourses({ includeHidden: true }).catch(() => ({ items: [] })),
    dbConnect()
      .then(() => CourseExtension.distinct('courseId'))
      .catch(() => []),
    // Private courses are genesis-only by design and are renamed from their own
    // edit page, so their codes must never be offered below as "detached".
    // A failed read falls back to [] here only because the preview and the
    // action re-check against private_courses and refuse — this list is the
    // picker, not the guard.
    listPrivateCourseCodes().catch(() => []),
    course ? findPrivateCourseIdentityInsensitive(course).catch(() => null) : null,
  ]);
  const upstreamCourses = (res.items ?? []).map((c) => ({
    course_id: c.course_id,
    course_name: c.course_name,
    course_name_th: c.course_name_th ?? '',
  }));

  /**
   * ── THE PICKER ALSO OFFERS CODES GENESIS HOLDS AND UPSTREAM DOES NOT ───────
   *
   * `includeHidden` widened this list past `CourseExtension.isPublished`, but
   * every ROW in it is still an upstream row — so a course whose `course_id`
   * was changed at MSDB while genesis was left behind had its genesis-held code
   * offered NOWHERE. Measured 2026-08-16: ZZTEST-EXCEL-01 → EXCEL-HR-01 at MSDB
   * alone, eleven genesis rows still on the old code, and the only code this
   * picker could offer for that course was the new one. The admin's honest
   * attempt therefore produced `from === to`, and the screen answered "nothing
   * to change".
   *
   * ── WHY THE PICKER AND NOT AN `_id` LOOKUP ────────────────────────────────
   * Resolving the course by ObjectId so the preview could hold both codes at
   * once sounds like the deeper fix and is not: upstream has NO row under the
   * old code, so an `_id` yields the NEW code and the old one still has to be
   * found by searching genesis — which is this diff. It would add a second
   * identifier axis to buy the half that was already free.
   *
   * The rows carry an explicit Thai label rather than a bare code, because
   * `courseOptionLabel` renders "name (CODE)" and a nameless entry in a list of
   * named ones reads as a rendering fault. The label is also part of the search
   * haystack, so typing "ค้าง" finds them.
   */
  const detached = detachedGenesisCodes(
    extensionCodes,
    [...upstreamCourses.map((c) => c.course_id), ...privateCodes]
  );
  const courses = [
    ...detached.map((code) => ({
      course_id: code,
      course_name: 'genesis-only code — no longer in MSDB',
      course_name_th: 'รหัสที่ค้างอยู่ฝั่งระบบนี้ — MSDB ไม่มีแล้ว',
    })),
    ...upstreamCourses,
  ];

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-bold text-[var(--text-primary)]">
          ตรวจสอบการเปลี่ยนรหัสหลักสูตร
        </h1>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-[var(--text-secondary)]">
          ดูว่าการเปลี่ยนรหัสหลักสูตรจะกระทบข้อมูลส่วนใดบ้าง ก่อนตัดสินใจ —
          หน้านี้ไม่เขียนข้อมูลใด ๆ และยังสั่งเปลี่ยนรหัสจากที่นี่ไม่ได้
          การเปลี่ยนจริงต้องทำสองขั้น: ฝั่งระบบนี้ก่อน แล้วจึงแก้ course_id ที่ MSDB
        </p>
      </div>

      {privateHit ? (
        /* Opened with a PRIVATE course's code: no rename controls here — this
           flow is MSDB-first and cannot rename it. Send the admin to the
           course's own "เปลี่ยนรหัส" control instead. */
        <div
          role="note"
          className="max-w-3xl rounded-9e-md border border-amber-300 bg-amber-50 p-4 text-sm leading-relaxed text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
        >
          <p>{privateRenameExplanation(privateHit.course_id)}</p>
          <Link
            href={withListQuery(privateEditPath(privateHit._id), listQuery)}
            className="mt-2 inline-block font-semibold text-9e-action hover:underline"
          >
            ไปหน้าแก้ไขหลักสูตร {privateHit.course_id}
          </Link>
        </div>
      ) : (
        <RenamePreviewClient courses={courses} course={course} listQuery={listQuery} />
      )}
    </div>
  );
}
