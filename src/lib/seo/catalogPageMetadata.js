/**
 * Metadata for a program or skill listing page (`/<slug>-all-courses`), from
 * its ProgramPageConfig / SkillPageConfig row and the upstream fallbacks the
 * catch-all page already picked.
 *
 * Extracted from the two branches of generateMetadata in
 * app/(public)/[...slug]/page.jsx so the title rule is one pure, testable
 * call. Everything except the title is exactly what those branches returned
 * before: description, canonical, OG url and images.
 *
 * The title is brand-aware (lib/seo/brandAwareTitle): a stored metaTitle that
 * already ends in `| 9Expert` goes out as `{ absolute }`, so the root template
 * does not render `… | 9Expert | 9Expert Training`. Open Graph gets the base.
 *
 * PURE.
 */

import { brandAwareTitle } from '@/lib/seo/brandAwareTitle';
import { pageOpenGraph } from '@/lib/seo/ogImage';

/**
 * The absolute URL of a single-segment page under the catch-all — what both
 * `generateMetadata` (as the canonical) and the render (as the CollectionPage
 * `url`) use, so the two are one derivation rather than two that agree.
 *
 * @param {string|undefined} origin the same origin the canonical always used
 *   (process.env.NEXT_PUBLIC_SITE_URL at the call site)
 * @param {string} segment the URL segment, no slashes
 */
export function segmentPageUrl(origin, segment) {
  return `${origin}/${segment}`;
}

/**
 * The listing page's `metadata.title` (and its OG base), from the same inputs
 * generateMetadata passes. Exported so the page's CollectionPage `name` is
 * composed from this value rather than re-spelled.
 *
 * @param {{ metaTitle?: string, name?: string }} input
 * @returns {{ base: string, title: string | { absolute: string } }}
 */
export function catalogPageTitle({ metaTitle, name }) {
  return brandAwareTitle(metaTitle?.trim() || `${name ?? ''}`);
}

/**
 * @param {{ metaTitle?: string, name?: string, description?: string,
 *           ogImage?: string, pageUrl: string }} input
 */
export function catalogPageMetadata({ metaTitle, name, description, ogImage, pageUrl }) {
  const { base, title } = catalogPageTitle({ metaTitle, name });
  return {
    title,
    description: description || '',
    alternates: { canonical: pageUrl },
    // D14: through pageOpenGraph, so no image means the site default card
    // (never `images: []`) and type / siteName / locale are always present.
    openGraph: pageOpenGraph({
      title: base,
      description: description || '',
      url: pageUrl,
      images: ogImage ? [{ url: ogImage }] : null,
    }),
  };
}
