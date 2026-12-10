/**
 * Open Graph image helpers.
 *
 * Social crawlers (Facebook, Twitter/X, LINE) reject relative `og:image`
 * URLs and lay cards out best when given a 1.91:1 (1200×630) asset. This
 * module is the single source of truth for:
 *   - the site-wide default OG card (a dedicated 1200×630 file, NOT the
 *     square favicon/apple-touch asset), and
 *   - resolving a per-course OG image with an absolute-URL guarantee.
 *
 * Kept separate from `/logo/9exp-stand.png`, which stays square for the
 * favicon / apple-touch-icon roles. One asset can't serve both a square
 * icon slot and a 1.91:1 social slot without cropping.
 */

import { siteConfig } from '@/config/site';

/**
 * Site-wide default social card. 1200×630, lives at
 * `public/brand/og-9expert-1200x630.png`. `url` is a root-relative path;
 * callers that emit it into `og:image` must run it through
 * {@link toAbsoluteUrl} first.
 */
export const OG_DEFAULT_IMAGE = {
  url: '/brand/og-9expert-1200x630.png',
  width: 1200,
  height: 630,
  alt: '9Expert Training — Knowledge Provider',
};

/**
 * Return an absolute URL, or `null` when there's nothing usable to emit.
 *
 * - Already-absolute (`http://`, `https://`) values pass through unchanged
 *   (Cloudinary `secure_url`s land here).
 * - Protocol-relative (`//host/…`) values are upgraded to `https:`.
 * - Everything else is treated as a site-relative path and joined onto
 *   `baseUrl`.
 *
 * Returns `null` for empty / non-string input so callers can fall back
 * rather than emit a broken tag.
 */
export function toAbsoluteUrl(url, baseUrl) {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  const base = String(baseUrl ?? '').replace(/\/+$/, '');
  const path = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `${base}${path}`;
}

/**
 * Pick the raw (possibly relative) image URL for a masterclass course,
 * following the fallback chain:
 *   1. `course.cover_image_url`
 *   2. first `gallery` entry with `type === 'image'` and a non-empty `url`
 *   3. `null` — caller supplies the site-wide default
 *
 * NOTE: the live schema (`src/models/MasterclassCourse.js`) names the
 * field `gallery` with image entries shaped `{ type, url }` — NOT
 * `media_gallery` / `image_url`. This walks the real shape.
 *
 * Returns `null` (never an empty string) when the course has no image, so
 * the "no image" case is distinguishable from "found one".
 */
export function pickCourseImageUrl(course) {
  if (!course) return null;
  const cover =
    typeof course.cover_image_url === 'string' ? course.cover_image_url.trim() : '';
  if (cover) return cover;
  const gallery = Array.isArray(course.gallery) ? course.gallery : [];
  const firstImage = gallery.find(
    (g) => g?.type === 'image' && typeof g.url === 'string' && g.url.trim() !== ''
  );
  return firstImage ? firstImage.url.trim() : null;
}

/**
 * Resolve a course's OG image to an ABSOLUTE URL, falling back to the
 * site-wide default. The return value is guaranteed absolute (or the
 * absolute default) — never relative, never empty.
 */
export function resolveCourseOgImage(course, baseUrl) {
  const picked = pickCourseImageUrl(course);
  return (
    toAbsoluteUrl(picked, baseUrl) ??
    toAbsoluteUrl(OG_DEFAULT_IMAGE.url, baseUrl)
  );
}

/**
 * A page's complete `openGraph` object (D14, web audit round A).
 *
 * ── WHY EVERY PUBLIC PAGE GOES THROUGH THIS ─────────────────────────────────
 * Next REPLACES the root layout's `openGraph` with a child's wholesale; it does
 * not deep-merge. A page that set `openGraph: { url }` alone therefore lost
 * og:image, og:type, og:site_name and og:locale, and a branch that emitted
 * `images: []` actively deleted the default card. This helper always returns
 * the site-wide fields, and an image list that is never empty.
 *
 * `title` / `description` are OMITTED (not emitted as undefined) when not
 * given: Next then fills og:title / og:description from the page's own
 * resolved `<title>` and description (resolve-metadata `inheritFromMetadata`),
 * which is page-specific, rather than the root's generic card title.
 *
 * @param {{ url?: string, title?: string, description?: string,
 *           images?: Array<object|string>|null, type?: string }} [input]
 */
export function pageOpenGraph({ url, title, description, images, type } = {}) {
  // An entry with no usable url (`''`, `{ url: '' }`, null) is not an image.
  const usable = (img) =>
    typeof img === 'string' ? img.trim() !== '' : Boolean(img?.url && String(img.url).trim());
  const list = Array.isArray(images) ? images.filter(usable) : [];
  return {
    type: type || 'website',
    locale: 'th_TH',
    siteName: siteConfig.name,
    ...(url ? { url } : {}),
    ...(title ? { title } : {}),
    ...(description ? { description } : {}),
    images: list.length > 0 ? list : [OG_DEFAULT_IMAGE],
  };
}
