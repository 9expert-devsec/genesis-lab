/**
 * Promotion JSON-LD — web audit D13.
 *
 *   · /promotions        → CollectionPage + ItemList of the cards the page
 *     renders (ListItem url + name) + BreadcrumbList หน้าแรก > โปรโมชัน.
 *   · /promotions/<slug> → BreadcrumbList หน้าแรก > โปรโมชัน > <title>. When the
 *     page already emits a WebPage (an Advanced-HTML promotion's
 *     buildPageJsonLd), that ONE WebPage gains a `breadcrumb` reference instead
 *     of a second WebPage being emitted.
 *
 * No promotion ItemList of courses: neither the MSDB promotion record nor the
 * builder / custom page carries a course reference the server can read, and a
 * list guessed from rendered HTML is worse than none.
 *
 * PURE.
 */

import { SITE_URL } from '@/lib/seo/siteUrl';
import {
  breadcrumbNode,
  buildCollectionPageGraph,
  linkListItems,
  trimBase,
} from '@/lib/seo/collectionPageGraph';

/** /promotions' route, `<title>` segment and breadcrumb label. */
export const PROMOTIONS_PATH = '/promotions';
export const PROMOTIONS_TITLE = 'โปรโมชัน';

/**
 * /promotions.
 *
 * @param {object} spec
 * @param {string} spec.pageUrl canonical
 * @param {string} spec.name rendered <title>
 * @param {{ href?: string, title?: string }[]} spec.cards buildPromotionCards' output
 * @param {string} [siteUrl]
 */
export function buildPromotionListJsonLd({ pageUrl, name, cards }, siteUrl = SITE_URL) {
  const base = trimBase(siteUrl);
  const entries = (Array.isArray(cards) ? cards : []).map((c) => {
    const href = typeof c?.href === 'string' ? c.href : '';
    // `/promotions/` with no slug is the listing itself, not a promotion.
    const ok = href.startsWith(`${PROMOTIONS_PATH}/`) && href.length > PROMOTIONS_PATH.length + 1;
    return { url: ok ? `${base}${href}` : null, name: c?.title };
  });
  return buildCollectionPageGraph(
    {
      pageUrl,
      name,
      listItems: linkListItems(entries),
      listFragment: 'promotionlist',
      trail: [{ name: PROMOTIONS_TITLE, url: pageUrl }],
    },
    base
  );
}

const isSingleWebPage = (doc) =>
  Boolean(doc) &&
  typeof doc === 'object' &&
  !Array.isArray(doc) &&
  !doc['@graph'] &&
  doc['@type'] === 'WebPage';

/**
 * /promotions/<slug>: the JSON-LD documents to emit, one script tag each.
 *
 * @param {object} spec
 * @param {string} spec.pageUrl canonical
 * @param {string} spec.title the promotion's title as the page shows it
 * @param {object|null} [spec.existing] what the page emitted before (custom
 *   pages' buildPageJsonLd), passed through untouched unless it is a single
 *   WebPage, which is merged so there is exactly one
 * @param {string} [siteUrl]
 * @returns {object[]}
 */
export function promotionDetailJsonLdDocuments({ pageUrl, title, existing = null }, siteUrl = SITE_URL) {
  const name = typeof title === 'string' ? title.trim() : '';
  if (!pageUrl || !name) return existing ? [existing] : [];

  const base = trimBase(siteUrl);
  const breadcrumbId = `${pageUrl}#breadcrumb`;
  const breadcrumb = breadcrumbNode(breadcrumbId, base, [
    { name: PROMOTIONS_TITLE, url: `${base}${PROMOTIONS_PATH}` },
    { name, url: pageUrl },
  ]);

  if (isSingleWebPage(existing)) {
    const { '@context': _ctx, ...webPage } = existing;
    return [
      {
        '@context': 'https://schema.org',
        '@graph': [{ ...webPage, breadcrumb: { '@id': breadcrumbId } }, breadcrumb],
      },
    ];
  }

  const bc = { '@context': 'https://schema.org', ...breadcrumb };
  return existing ? [existing, bc] : [bc];
}
