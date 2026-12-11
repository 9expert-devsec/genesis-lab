/**
 * A page `<title>`, aware of the brand the root layout appends.
 *
 * The root layout's `title.template` is `%s | ${siteConfig.name}` and applies
 * to every child that returns a plain string. Editors (and the approved SEO
 * sheet) very often put the brand in the stored title themselves, so a page
 * shipped `… | 9Expert | 9Expert Training`. And a long title plus the suffix is
 * cut by the SERP somewhere in the brand anyway, which spends the visible
 * characters on a half-word.
 *
 * So:
 *   · base already names 9Expert (any case)   → absolute, no suffix
 *   · base + suffix longer than 65 characters → absolute, no suffix
 *   · otherwise                               → plain string; template appends
 *
 * `base` alone is what Open Graph / Twitter carry: a share card already shows
 * the site name separately, and the template never applied to them.
 *
 * The suffix is restated from the template's FORM with the template's INPUT
 * (siteConfig.name) — layout.jsx cannot be imported here (fonts, app shell).
 * Same arrangement as lib/seo/infoPageJsonLd's renderedTitle.
 *
 * Used by articles (lib/articles/articleTitle), courses
 * (lib/courses/courseMetadata) and the program / skill listing pages
 * (lib/seo/catalogPageMetadata).
 *
 * PURE. Changes nothing stored.
 */

import { siteConfig } from '@/config/site';

/** What the root template appends to a plain-string title. */
export const TITLE_BRAND_SUFFIX = ` | ${siteConfig.name}`;

/** Longest rendered title we let the template build; past this, no suffix. */
export const TITLE_MAX_WITH_SUFFIX = 65;

const BRAND_RE = /9expert/i;

/**
 * @param {string} value  the page's own title, before the template
 * @returns {{ base: string, title: string | { absolute: string } }}
 *   `title` goes to metadata.title; `base` to openGraph/twitter titles.
 */
export function brandAwareTitle(value) {
  const base = String(value ?? '');
  if (BRAND_RE.test(base)) return { base, title: { absolute: base } };
  if (base.length + TITLE_BRAND_SUFFIX.length > TITLE_MAX_WITH_SUFFIX) {
    return { base, title: { absolute: base } };
  }
  return { base, title: base };
}

/**
 * The `<title>` the framework actually renders for a `metadata.title` value: a
 * plain string goes through the root template, `{ absolute }` does not.
 *
 * For JSON-LD `name` fields, which must equal the page's real `<title>`. Taking
 * the SAME value the page hands to `metadata.title` — not a re-spelling of it —
 * is what keeps the two from drifting.
 *
 * @param {string | { absolute: string }} title a `metadata.title` value
 * @returns {string}
 */
export function renderedTitle(title) {
  if (title && typeof title === 'object') return String(title.absolute ?? '');
  return `${title ?? ''}${TITLE_BRAND_SUFFIX}`;
}
