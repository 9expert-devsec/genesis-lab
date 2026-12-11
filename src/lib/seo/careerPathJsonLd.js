/**
 * Career-path JSON-LD — web audit D13.
 *
 *   · /<slug>-career-path  → CollectionPage + ItemList of the path's courses (in
 *     curriculum order) + BreadcrumbList หน้าแรก > เส้นทางอาชีพ > <path title>.
 *   · /career-path-project → CollectionPage + ItemList of the active paths
 *     (ListItem url + name: a career path is not a Course) + BreadcrumbList
 *     หน้าแรก > เส้นทางอาชีพ.
 *
 * ── HOW A CURRICULUM ITEM BECOMES A COURSE NODE ─────────────────────────────
 * The page renders each item from its synced `snap` (name, image, an absolute
 * `publicUrl`). The snap is a copy and its URL is not the canonical rule, so it
 * is NOT used for the node. Each item is resolved instead to the live public
 * course row (`listPublicCourses`: hidden courses dropped, `urlAlias`
 * attached) — by its `publicCourse` ObjectId, else by its course code — and
 * that row goes through `courseListNode`, so the `@id` is the one every other
 * page emits. An item that does not resolve (online, external, unpublished) is
 * skipped, never guessed.
 *
 * PURE.
 */

import { SITE_URL } from '@/lib/seo/siteUrl';
import { homeGraphIds } from '@/lib/seo/homeJsonLd';
import {
  buildCollectionPageGraph,
  courseListItems,
  linkListItems,
  trimBase,
} from '@/lib/seo/collectionPageGraph';

/** /career-path-project's route, `<title>` segment and breadcrumb label. */
export const CAREER_PATH_LIST_PATH = '/career-path-project';
export const CAREER_PATH_LIST_TITLE = 'เส้นทางอาชีพ';

/**
 * A career-path detail page's `metadata.title`. generateMetadata and the
 * CollectionPage `name` both read this, so they are one value.
 *
 * @param {{ title?: string }} careerPath
 */
export function careerPathMetaTitle(careerPath) {
  return `${careerPath?.title ?? ''} | ${CAREER_PATH_LIST_TITLE}`.trim();
}

/** Curriculum items that can be on-site Course pages. */
const NOT_A_PUBLIC_COURSE = new Set(['online', 'external']);

/**
 * The public course rows a career path lists, in curriculum order.
 *
 * @param {{ curriculum?: { items?: object[] }[] }} careerPath
 * @param {object[]} publicRows listPublicCourses().items
 * @returns {object[]}
 */
export function careerPathCourseRows(careerPath, publicRows) {
  const rows = Array.isArray(publicRows) ? publicRows : [];
  const byId = new Map();
  const byCode = new Map();
  for (const r of rows) {
    if (r?._id != null) byId.set(String(r._id), r);
    if (r?.course_id) byCode.set(String(r.course_id).toLowerCase(), r);
  }

  const groups = Array.isArray(careerPath?.curriculum) ? careerPath.curriculum : [];
  const out = [];
  for (const group of groups) {
    for (const item of Array.isArray(group?.items) ? group.items : []) {
      if (!item || NOT_A_PUBLIC_COURSE.has(item.kind)) continue;
      const id = item.publicCourse != null ? String(item.publicCourse) : '';
      const code = String(item.course_id ?? item.snap?.code ?? '').toLowerCase();
      const row = (id && byId.get(id)) || (code && byCode.get(code)) || null;
      if (row) out.push(row);
    }
  }
  return out;
}

/**
 * /<slug>-career-path.
 *
 * @param {object} spec
 * @param {string} spec.pageUrl canonical
 * @param {string} spec.name rendered <title>
 * @param {string} spec.breadcrumbName the path's title
 * @param {object[]} spec.rows from careerPathCourseRows
 * @param {string} [siteUrl]
 */
export function buildCareerPathJsonLd({ pageUrl, name, breadcrumbName, rows }, siteUrl = SITE_URL) {
  const base = trimBase(siteUrl);
  const { organization } = homeGraphIds(base);
  return buildCollectionPageGraph(
    {
      pageUrl,
      name,
      listItems: courseListItems(rows, base, organization),
      listFragment: 'courselist',
      trail: [
        { name: CAREER_PATH_LIST_TITLE, url: `${base}${CAREER_PATH_LIST_PATH}` },
        { name: breadcrumbName || name, url: pageUrl },
      ],
    },
    base
  );
}

/**
 * /career-path-project. Entries are the cards the page renders: a path with no
 * `api_slug` links back to the listing itself, so it is skipped.
 *
 * @param {object} spec
 * @param {string} spec.pageUrl canonical
 * @param {string} spec.name rendered <title>
 * @param {{ api_slug?: string, title?: string }[]} spec.paths active paths, in render order
 * @param {string} [siteUrl]
 */
export function buildCareerPathListJsonLd({ pageUrl, name, paths }, siteUrl = SITE_URL) {
  const base = trimBase(siteUrl);
  const entries = (Array.isArray(paths) ? paths : []).map((p) => ({
    url: p?.api_slug ? `${base}/${p.api_slug}` : null,
    name: p?.title,
  }));
  return buildCollectionPageGraph(
    {
      pageUrl,
      name,
      listItems: linkListItems(entries),
      listFragment: 'careerpathlist',
      trail: [{ name: CAREER_PATH_LIST_TITLE, url: pageUrl }],
    },
    base
  );
}
