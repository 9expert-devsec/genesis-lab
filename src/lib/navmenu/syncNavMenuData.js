/**
 * Build a nav menu course-data snapshot and upsert it into NavMenuCache.
 *
 * For every ordered program: fetch all courses + the first course's cover.
 * For every configured skill:  fetch all courses + the first course's cover.
 *
 * Runs as a Vercel Cron (every 3 hours, see vercel.json) so the mega menu
 * never calls the upstream API at request time — it reads from MongoDB via
 * getNavMenuData() instead. A failure on any single program/skill is
 * isolated (Promise.allSettled) so one bad upstream row can't sink the
 * whole snapshot; the overall status downgrades to 'partial'.
 *
 * Programs with zero public courses (e.g. online-only programs) are
 * intentionally excluded from the snapshot: the mega menu is a public-course
 * browser, so an empty program has nothing to show and must not appear.
 */

import { revalidatePath } from 'next/cache';
import { dbConnect } from '@/lib/db/connect';
import NavMenuCache from '@/models/NavMenuCache';
import CourseExtension from '@/models/CourseExtension';
import { listPublicCourses, getCourseByCode } from '@/lib/api/public-courses';
import { listPrograms } from '@/lib/api/programs';
import { getOrderedPrograms } from '@/lib/actions/program-order';
import { bustUpstream, UPSTREAM_TAGS } from '@/lib/api/bustUpstream';
import { skills as SKILLS_CONFIG } from '@/config/site';
import { loadHiddenCourseIds, isHiddenCourse } from '@/lib/courses/hiddenCourses';
import { firstVisibleCourse } from '@/lib/navmenu/defaultCover';
import {
  assessNavDowngrade,
  sectionCountsOf,
  leafCountsOf,
  permitsSnapshotWrite,
} from '@/lib/cache-console/downgradeGuard';

const CACHE_KEY = 'navmenu_v1';

/**
 * Fetch a course list + first-course cover for one program/skill filter.
 * Returns { items, firstCover } — never throws (caller handles via allSettled).
 *
 * `hidden` is the hidden-course set, read ONCE per sync by the caller.
 */
async function buildEntry(filter, hidden) {
  /**
   * includeHidden — THE SNAPSHOT STORES THE SUPERSET, getNavMenuData FILTERS.
   *
   * Not an oversight and not a leak. This job runs as a Vercel Cron on the
   * PRODUCTION deployment, which builds `main`; the site under test is served
   * from `dev`. A filter here would therefore not reach the UAT mega menu until
   * main shipped — on the very surface the defect was found on. Worse, it would
   * make un-hiding asymmetric: a write-time filter DELETES the row, so
   * re-publishing a course would leave it missing from the menu for up to three
   * hours until the next sync re-added it, while the read-time filter restores
   * it on the next request.
   */
  const { items } = await listPublicCourses({ ...filter, includeHidden: true });
  const courseList = (items ?? []).map((c) => ({
    course_id: c.course_id,
    course_name: c.course_name ?? '',
  }));

  // Enrich with urlAlias from CourseExtension — the upstream list API
  // doesn't carry it. Stored aliases keep a leading slash (e.g.
  // "/power-bi-...-training-course"); strip it so courseHref() yields a
  // single-slash URL on the client.
  const courseIds = courseList.map((c) => c.course_id).filter(Boolean);
  const extensions = await CourseExtension.find(
    { courseId: { $in: courseIds } },
    { courseId: 1, urlAlias: 1 }
  ).lean();
  const aliasMap = Object.fromEntries(
    extensions.map((e) => [
      String(e.courseId).toUpperCase(),
      e.urlAlias ? String(e.urlAlias).replace(/^\/+/, '') : null,
    ])
  );

  const courseListWithAlias = courseList.map((c) => ({
    ...c,
    urlAlias: aliasMap[String(c.course_id).toUpperCase()] ?? null,
  }));

  // The cover comes from the first course a visitor can SEE. `items` keeps
  // the superset (above), but a cover built from a hidden `items[0]` is
  // cleared on read by filterNavMenuGroups and column 4 opened empty —
  // measured on production for CLAUDE, the first program. All hidden → null.
  let firstCover = null;
  const coverCourse = firstVisibleCourse(items, (id) => isHiddenCourse(hidden, id));
  if (coverCourse) {
    const detail = await getCourseByCode(coverCourse.course_id);
    if (detail) {
      firstCover = {
        course_id: coverCourse.course_id,
        course_name: coverCourse.course_name ?? '',
        course_cover_url: detail.course_cover_url ?? null,
        urlAlias: aliasMap[String(coverCourse.course_id).toUpperCase()] ?? null,
      };
    }
  }
  return { items: courseListWithAlias, firstCover };
}

/**
 * @param {object} [options]
 * @param {boolean} [options.allowShrink] bypass the downgrade guard for THIS
 *   run only — set by an admin override, never persisted.
 * @param {string} [options.actor] who a refusal is attributed to; defaults to
 *   the reserved system:cron id.
 */
export async function syncNavMenuData({ allowShrink = false, actor = 'system:cron' } = {}) {
  await dbConnect();
  const errors = [];

  // BEFORE the first read, not after the write — the same rule syncFaqs,
  // syncPromotions, syncCareerPaths, syncInstructors and program-order already
  // follow, and this job was the one that did not.
  //
  // Every read below is cached for an hour under one of these tags. Without
  // the bust, a manual resync (the admin button, POST /api/admin/navmenu/sync)
  // re-reads the SAME cached response the last run saw and writes it into
  // NavMenuCache with a fresh `syncedAt` and status 'ok' — so a course
  // published upstream ten minutes ago is still missing from the mega menu
  // afterwards, and the sync reports success. The admin's only recourse is to
  // press the button again in an hour, which looks like the button not
  // working.
  //
  // The per-course `course:<id>` tags set by getCourseByCode are NOT busted:
  // they are per-record and this job does not know the id set until after the
  // list read. Those only feed the cover image, so a stale one shows an old
  // thumbnail rather than a missing menu entry. Named here so the gap is a
  // decision rather than an oversight.
  bustUpstream(UPSTREAM_TAGS.PROGRAMS, UPSTREAM_TAGS.PUBLIC_COURSES);

  // Once per sync, shared by every group. Only picks each group's cover —
  // `items` still stores the superset. Fails open to an empty set (the old
  // behaviour: cover from the first listed course).
  const hidden = await loadHiddenCourseIds();

  // ── Programs ──────────────────────────────────────────────────────
  const programsData = {};
  try {
    const raw = await listPrograms();
    const programs = await getOrderedPrograms(raw.items).catch(() => raw.items ?? []);

    await Promise.allSettled(
      programs.map(async (p) => {
        const pid = String(p.program_id ?? p._id ?? '');
        try {
          const entry = await buildEntry({ program: pid }, hidden);
          // Mega menu is a public-course browser: omit programs that have
          // no public courses (e.g. online-only programs) so they don't
          // render as empty menu items.
          if (entry.items.length > 0) {
            programsData[pid] = entry;
          }
        } catch (err) {
          errors.push(`program:${pid}: ${err.message}`);
          // omit on error — an empty program has nothing to show
        }
      })
    );
  } catch (err) {
    errors.push(`listPrograms: ${err.message}`);
  }

  // ── Skills ────────────────────────────────────────────────────────
  const skillsData = {};
  await Promise.allSettled(
    SKILLS_CONFIG.map(async (s) => {
      const sid = s.upstreamId;
      try {
        skillsData[sid] = await buildEntry({ skill: sid }, hidden);
      } catch (err) {
        errors.push(`skill:${sid}: ${err.message}`);
        skillsData[sid] = { items: [], firstCover: null };
      }
    })
  );

  // ── Upsert ────────────────────────────────────────────────────────
  const status = errors.length === 0 ? 'ok' : 'partial';

  /**
   * ── THE DOWNGRADE GUARD, ON THIS WRITE TOO ──────────────────────────────
   *
   * Same invariant, same place: in the writer, not in its callers. This job has
   * two — the cron route and the admin resync route — and neither should have
   * to remember.
   *
   * The previous document is read HERE and only here; this sync did not read it
   * before, because it had no reason to. The counts come from `data`, which for
   * nav is two maps of groups — `sectionCountsOf` handles both shapes, so there
   * is one guard rather than a second implementation that could drift.
   *
   * NAV_SECTION_SHRINK_RATIO, not landing's. Measured: `skills` holds SIX
   * groups, so at landing's 50% it would have to lose four before anything
   * stopped it — two-thirds of the mega menu, on every public page. The
   * constant's own docstring carries the arithmetic.
   */
  const previousDoc = await NavMenuCache.findOne({ key: CACHE_KEY }).lean().exec();
  const incomingData = { programs: programsData, skills: skillsData };
  const storedCounts = sectionCountsOf(previousDoc?.data);
  const incomingCounts = sectionCountsOf(incomingData);

  /**
   * TWO MEASURES AND ONE BOOLEAN — see assessNavDowngrade.
   *
   * Group count alone cannot see the failure this sync produces most readily:
   * the skills arm above KEEPS a failed group with `items: []`, so six groups
   * stay six while a mega-menu column renders blank on every public page. The
   * programs arm drops a failed group instead, so only skills has the hole —
   * which is precisely why the leaf measure is not optional.
   */
  const downgrade = assessNavDowngrade({
    storedData: previousDoc?.data,
    incomingData,
    allowShrink,
  });

  if (!permitsSnapshotWrite(downgrade.verdict)) {
    // Only the refusal record is written — `data`, `syncedAt` and `status` are
    // left exactly as they were, so the mega menu keeps serving what it has.
    await NavMenuCache.updateOne(
      { key: CACHE_KEY },
      {
        $set: {
          lastRefusal: {
            at: new Date(),
            actor,
            storedSections: storedCounts,
            incomingSections: incomingCounts,
            // Both measures are recorded, so the console can show an admin
            // WHICH one objected — "6 groups became 6, but 107 courses became
            // 78" is the sentence that makes an emptied group legible.
            storedLeaves: leafCountsOf(previousDoc?.data),
            incomingLeaves: leafCountsOf(incomingData),
            shrunk: downgrade.shrunk,
            vanished: downgrade.vanished,
            emptied: downgrade.emptied,
            reason: downgrade.reason,
            syncStatus: status,
            syncErrors: errors,
          },
        },
      }
    );

    // eslint-disable-next-line no-console
    console.warn(`[syncNavMenuData] ${downgrade.reason}`);

    // No revalidatePath: nothing was published, so there is nothing to
    // regenerate — and `('/', 'layout')` is the widest bust in the codebase to
    // spend on a write that did not happen.
    return {
      ok: false,
      refused: true,
      verdict: downgrade.verdict,
      reason: downgrade.reason,
      shrunk: downgrade.shrunk,
      storedSections: storedCounts,
      incomingSections: incomingCounts,
      status,
      errors,
    };
  }

  await NavMenuCache.findOneAndUpdate(
    { key: CACHE_KEY },
    {
      $set: {
        'data.programs': programsData,
        'data.skills':   skillsData,
        syncedAt: new Date(),
        status,
        // Writing clears the refusal: whatever was blocked has either been
        // repaired by a healthy run or deliberately overridden.
        lastRefusal: null,
      },
    },
    { upsert: true, new: true }
  );

  /**
   * REGENERATE THE PAGES THAT BAKED THE OLD MENU. Writing the cache is only
   * half the job — the same half syncLandingData used to stop at.
   *
   * getNavMenuData() reads Mongo through mongoose, NOT through `fetch`. That
   * means it carries no Next cache tag and there is nothing to `revalidateTag`:
   * its result is captured into the statically rendered output and can only be
   * released by a path revalidation. Measured on this branch: `/` is ○ Static
   * (Revalidate 1h), `/training-course` ○ Static (30m), `/policies` ○ Static
   * (1h). So a snapshot written here reached a visitor only when an unrelated
   * ISR timer happened to expire.
   *
   * MEASURED, and why the scope is 'layout' rather than a bare path. Three
   * surfaces mount PublicHeader, and they do not share one URL prefix:
   *
   *   src/app/(public)/layout.jsx:15   every route in the (public) group
   *   src/app/page.jsx:122             the home page, mounted INLINE because
   *                                    it sits outside the group and does not
   *                                    inherit that layout
   *   src/app/not-found.jsx:9          the 404 page
   *
   * `revalidatePath('/')` alone covers only the home page — a visitor on
   * /training-course would still be served the stale menu, which is most of the
   * site. `(public)` is a route GROUP, so it contributes no path segment and
   * there is no expression that selects exactly its routes; the alternative is
   * enumerating ~30 paths that rot the moment a route is added.
   *
   * 'layout' at '/' is also the idiom this repo already uses for precisely
   * "the header changed" — eight existing call sites, including
   * page-configs.js:86 which busts the nav slug maps that this same menu reads,
   * and site-notifications.js:48. Home's own comment (page.jsx:63) names it as
   * the mechanism that keeps the inline header and the group layout in step.
   * Copying it keeps one pattern rather than adding a second.
   *
   * Here rather than in the two callers because the invariant belongs to the
   * WRITE: whoever rewrites the snapshot has, by definition, made the rendered
   * menu stale. Both callers forgetting it is what that looks like when it is
   * spread across call sites.
   *
   * Guarded exactly as syncLandingData is: `revalidatePath` throws outside a
   * request/render scope, and failing to regenerate must not fail a sync that
   * has already written successfully — the next write tries again.
   */
  try {
    revalidatePath('/', 'layout');
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn(
      '[syncNavMenuData] revalidatePath("/", "layout") skipped:',
      err?.message ?? err
    );
  }

  return {
    status,
    errors,
    programCount: Object.keys(programsData).length,
    skillCount: Object.keys(skillsData).length,
  };
}
