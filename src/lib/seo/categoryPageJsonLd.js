/**
 * Program and skill listing pages (`/<slug>-all-courses`, and /program/<slug> or
 * /skill/<slug> when those render rather than redirect) — web audit D13.
 *
 * CollectionPage + ItemList of the courses the page renders, + BreadcrumbList
 * หน้าแรก > หลักสูตรทั้งหมด > <name in the page's H1>.
 *
 * ── WHERE EACH VALUE COMES FROM ─────────────────────────────────────────────
 *   · `pageUrl` — the canonical. The catch-all composes it with
 *     catalogPageMetadata's `segmentPageUrl`, the same call generateMetadata
 *     makes; the /program and /skill routes pass the canonical they compute.
 *   · `name` — the rendered <title>: `renderedTitle(catalogPageTitle(…))` from
 *     the inputs generateMetadata uses, so it is the <title>, not a nicer string.
 *   · `breadcrumbName` — `resolveHeroTitle(config, name)`, the page's H1.
 *   · rows — the exact rows handed to the client component, in render order.
 *
 * The courseListJsonLd docblock (written before the -all-courses routes were
 * filtered) warns these pages rendered the whole catalog. They no longer do:
 * loadProgram / loadSkill filter by program / skill, and the ItemList is built
 * from those filtered rows only.
 *
 * PURE.
 */

import { SITE_URL } from '@/lib/seo/siteUrl';
import { homeGraphIds } from '@/lib/seo/homeJsonLd';
import {
  buildCollectionPageGraph,
  courseCategoryTrail,
  courseListItems,
  trimBase,
} from '@/lib/seo/collectionPageGraph';

/**
 * A skill page's rows, flattened from `coursesByProgram` in render order. A
 * course under two programs appears twice here; courseListItems de-duplicates
 * by `@id`, keeping the first.
 *
 * @param {{ courses?: object[] }[]} coursesByProgram
 */
export function skillCourseRows(coursesByProgram) {
  return (Array.isArray(coursesByProgram) ? coursesByProgram : []).flatMap((g) =>
    Array.isArray(g?.courses) ? g.courses : []
  );
}

/**
 * @param {object} spec
 * @param {string} spec.pageUrl canonical
 * @param {string} spec.name rendered <title>
 * @param {string} spec.breadcrumbName the page's H1
 * @param {object[]} spec.rows course rows in render order
 * @param {string} [siteUrl]
 * @returns {object|null}
 */
export function buildCategoryPageJsonLd({ pageUrl, name, breadcrumbName, rows }, siteUrl = SITE_URL) {
  const base = trimBase(siteUrl);
  const { organization } = homeGraphIds(base);
  return buildCollectionPageGraph(
    {
      pageUrl,
      name,
      listItems: courseListItems(rows, base, organization),
      listFragment: 'courselist',
      trail: courseCategoryTrail(base, breadcrumbName || name, pageUrl),
    },
    base
  );
}
