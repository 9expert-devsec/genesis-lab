/**
 * The mega menu's column-4 default cover, and the guard that keeps a late
 * cover from landing on the wrong group.
 *
 * ── THE DEFECT ──────────────────────────────────────────────────────────────
 * Measured on production 2026-12-24: 7 of 32 nav groups had courses but
 * `firstCover: null`, and CLAUDE (the first program, so every visitor's first
 * open) was one of them — column 4 rendered a grey placeholder. The sync builds
 * `items` from the SUPERSET (`includeHidden: true`, deliberately — see
 * syncNavMenuData's buildEntry) and used to take `firstCover` from `items[0]`
 * even when that course was hidden. The read-time filter then rightly cleared
 * it, and nothing picked the next visible course.
 *
 * Two fixes, both needed:
 *   · the sync takes the cover from the first VISIBLE course
 *     (`firstVisibleCourse`);
 *   · the menu, when a group still arrives with courses but no cover (an older
 *     snapshot, or a course hidden between syncs), loads the cover of its
 *     first listed course through the ordinary row-hover path
 *     (`col4Default` says when).
 *
 * Pure: no React, db, models or next/* — and deliberately NOT importing
 * lib/courses/hiddenCourses, whose deferred db imports must stay out of the
 * header's client bundle. The sync passes `isHiddenCourse` in as a predicate.
 */

/**
 * First course in `items` for which `isHidden(course_id)` is false, or null.
 * The sync calls it as `firstVisibleCourse(items, (id) => isHiddenCourse(hidden, id))`.
 */
export function firstVisibleCourse(items, isHidden = () => false) {
  for (const item of items ?? []) {
    if (item?.course_id && !isHidden(item.course_id)) return item;
  }
  return null;
}

/**
 * What column 4 should do for a resolved program/skill group.
 *
 *   · `preview`     — show this now (the stored `firstCover`), or null;
 *   · `coverCourse` — when set, load this row's cover the way a row hover does.
 *
 * A stored cover always wins, so nothing is fetched when one is present.
 */
export function col4Default(entry) {
  if (entry?.firstCover) return { preview: entry.firstCover, coverCourse: null };
  const first = (entry?.items ?? []).find((c) => c?.course_id) ?? null;
  return { preview: null, coverCourse: first };
}

/**
 * Only the latest claimant may write. Each hover claims a token; an async
 * result checks `isCurrent(token)` before touching state, so a slow response
 * for a group or course the visitor has already left is dropped.
 */
export function createLatestGate() {
  let current = 0;
  return {
    claim() {
      current += 1;
      return current;
    },
    isCurrent(token) {
      return token === current;
    },
  };
}
