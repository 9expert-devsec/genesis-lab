/**
 * The CollectionPage + ItemList + BreadcrumbList `@graph`, shared by the listing
 * pages added in web-audit round C (D13): program / skill `-all-courses` pages,
 * career paths, and promotions.
 *
 * It is the shape lib/seo/courseListJsonLd emits for /training-course, lifted so
 * the new pages cannot drift from it or from each other. courseListJsonLd itself
 * is deliberately NOT migrated onto this (out of scope for the round); the two
 * are kept in step by test/pure/collectionPageJsonLd, which asserts a category
 * graph's Course items are byte-identical to the ones /training-course emits.
 *
 * ── THE RULES, SAME AS courseListJsonLd ─────────────────────────────────────
 *   · Course items come from `courseListNode` ONLY, so a course's `@id` is the
 *     one /training-course, /schedule and the detail page emit. A row it returns
 *     null for is SKIPPED, never guessed; positions stay contiguous.
 *   · `isPartOf` / `about` reference Home's `@id`s through `homeGraphIds`.
 *   · `url` is the caller's canonical and `name` the caller's rendered <title> —
 *     this module composes neither, so it cannot assert a different one.
 *   · No items → null, and the caller emits no script tag.
 *
 * PURE: no I/O, no database, no env, no React.
 */

import { SITE_URL } from '@/lib/seo/siteUrl';
import { homeGraphIds } from '@/lib/seo/homeJsonLd';
import { courseListNode } from '@/lib/seo/courseNode';
import { HOME_BREADCRUMB_LABEL, TRAINING_COURSE_TITLE } from '@/lib/seo/courseListJsonLd';

/** /training-course, the breadcrumb parent of every course category page. */
export const TRAINING_COURSE_PATH = '/training-course';

/** An origin with no trailing slash. */
export function trimBase(siteUrl = SITE_URL) {
  return String(siteUrl ?? '').replace(/\/+$/, '');
}

/**
 * Course ListItems from rows, in the order given.
 *
 * De-duplicated by `@id`: a course listed twice (a skill page shows a course
 * under each program it belongs to) is ONE entity, and an ItemList naming it
 * twice would count it twice. The first occurrence keeps its place.
 *
 * @param {object[]} rows public course rows (course_id, urlAlias, course_name…)
 * @param {string} base trimmed origin
 * @param {string} organizationId Home's organization `@id`
 */
export function courseListItems(rows, base, organizationId) {
  const items = [];
  const seen = new Set();
  for (const row of Array.isArray(rows) ? rows : []) {
    const item = courseListNode(row, base, organizationId);
    if (!item) continue;
    if (seen.has(item['@id'])) continue;
    seen.add(item['@id']);
    items.push({ '@type': 'ListItem', position: items.length + 1, url: item.url, item });
  }
  return items;
}

/**
 * Plain `url` + `name` ListItems, for entries that are not Course nodes (career
 * paths, promotions). An entry missing either is skipped; positions stay
 * contiguous.
 *
 * @param {{ url?: string|null, name?: string|null }[]} entries
 */
export function linkListItems(entries) {
  const items = [];
  const seen = new Set();
  for (const e of Array.isArray(entries) ? entries : []) {
    const url = e?.url;
    const name = typeof e?.name === 'string' ? e.name.trim() : '';
    if (!url || !name || seen.has(url)) continue;
    seen.add(url);
    items.push({ '@type': 'ListItem', position: items.length + 1, url, name });
  }
  return items;
}

/**
 * The BreadcrumbList node. `trail` is every crumb AFTER Home, last one = this page.
 *
 * @param {string} breadcrumbId
 * @param {string} base trimmed origin (Home's `item`)
 * @param {{ name: string, url: string }[]} trail
 */
export function breadcrumbNode(breadcrumbId, base, trail) {
  return {
    '@type': 'BreadcrumbList',
    '@id': breadcrumbId,
    itemListElement: [
      { name: HOME_BREADCRUMB_LABEL, url: base },
      ...trail,
    ].map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.url })),
  };
}

/**
 * The standard course-category trail: หน้าแรก > หลักสูตรทั้งหมด > <this page>.
 */
export function courseCategoryTrail(base, pageName, pageUrl) {
  return [
    { name: TRAINING_COURSE_TITLE, url: `${base}${TRAINING_COURSE_PATH}` },
    { name: pageName, url: pageUrl },
  ];
}

/**
 * Assemble the graph.
 *
 * @param {object} spec
 * @param {string} spec.pageUrl the page's canonical, exactly as its metadata emits it
 * @param {string} spec.name the page's rendered <title>
 * @param {object[]} spec.listItems from courseListItems / linkListItems
 * @param {string} spec.listFragment the ItemList `@id` fragment, e.g. 'courselist'
 * @param {{ name: string, url: string }[]} spec.trail crumbs after Home
 * @param {string} [siteUrl] origin; a test passes a different one
 * @returns {object|null}
 */
export function buildCollectionPageGraph(
  { pageUrl, name, listItems, listFragment, trail },
  siteUrl = SITE_URL
) {
  if (!pageUrl || !name) return null;
  if (!Array.isArray(listItems) || listItems.length === 0) return null;

  const base = trimBase(siteUrl);
  const { website: websiteId, organization: organizationId } = homeGraphIds(base);

  const webPageId = `${pageUrl}#webpage`;
  const itemListId = `${pageUrl}#${listFragment}`;
  const breadcrumbId = `${pageUrl}#breadcrumb`;

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': webPageId,
        url: pageUrl,
        name,
        inLanguage: 'th',
        isPartOf: { '@id': websiteId },
        about: { '@id': organizationId },
        mainEntity: { '@id': itemListId },
        breadcrumb: { '@id': breadcrumbId },
      },
      {
        '@type': 'ItemList',
        '@id': itemListId,
        url: pageUrl,
        numberOfItems: listItems.length,
        itemListElement: listItems,
      },
      breadcrumbNode(breadcrumbId, base, trail),
    ],
  };
}
