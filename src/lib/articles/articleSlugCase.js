/**
 * Wrong-case article slugs (D16, web audit round A).
 *
 * `/articles/<Slug>` with a slug whose case differs from the stored one used to
 * 404, because the slug lookup is exact. The page now does ONE extra,
 * case-insensitive lookup when the exact one misses, and 308s to the stored
 * slug only when that lookup is unambiguous.
 *
 * PURE: the query shape and the 0 / 1 / many decision live here so a test can
 * run them; the database call is getArticleSlugCaseInsensitive in
 * lib/actions/articles.js.
 */

// The repo's one escape (lib/searchTerm) — every metacharacter, so a slug
// matches only itself.
import { escapeRegex } from '@/lib/searchTerm';

/**
 * The Mongo filter for the case-insensitive lookup: anchored at both ends,
 * regex-escaped, active articles only. `null` for an empty slug.
 */
export function caseInsensitiveSlugFilter(slug) {
  const key = String(slug ?? '');
  if (!key) return null;
  return {
    slug: { $regex: `^${escapeRegex(key)}$`, $options: 'i' },
    active: true,
  };
}

/**
 * Decide the redirect target from the lookup's matches.
 *
 * Returns the stored slug ONLY when exactly one article matched and its slug
 * differs from the requested one. Zero matches, several matches (ambiguous —
 * the case alone cannot say which was meant) or an identical slug → `null`,
 * and the caller keeps its not-found path.
 *
 * @param {string} requested the decoded slug from the URL
 * @param {Array<{slug?: string}>} matches
 * @returns {string|null}
 */
export function caseRedirectSlug(requested, matches) {
  if (!Array.isArray(matches) || matches.length !== 1) return null;
  const stored = matches[0]?.slug;
  if (typeof stored !== 'string' || stored === '') return null;
  if (stored === requested) return null;
  return stored;
}
