import { permanentRedirect } from 'next/navigation';
import {
  getArticleBySlug,
  getArticleSlugCaseInsensitive,
  getArticles,
  getArticlesByIds,
} from '@/lib/actions/articles';
import { listPublicCourses } from '@/lib/api/public-courses';
import { readWritersByIds } from '@/lib/writers/writerReads';
import { buildJsonLd } from '@/lib/articles/buildJsonLd';
import { toMetaDescription } from '@/lib/seo/metaDescription';
import { pickPinnedCourses } from '@/lib/articles/pinnedCourses';
import { normalizeAuthoredColors } from '@/lib/articles/normalizeAuthoredColors';
import { wrapArticleTables } from '@/lib/articles/wrapArticleTables';
import { sanitizeRichHtml } from '@/lib/sanitizeRichHtml';
// ADDED beside the statement above rather than folded into it — the standing
// rule in this repo. The catch-all's boundary reads headers() and would make
// this route per-request; this one records the 404 with the canonical host,
// after the response, and only when a render actually happens (a MISS).
// The Redirect Panel rule (if any) comes before the 404, with the same
// canonical host; the miss is still recorded by recordStaticNotFound inside.
import { staticNotFoundOrRedirect } from '@/lib/redirects/staticRedirect';
import { siteConfig } from '@/config/site';
import { OG_DEFAULT_IMAGE } from '@/lib/seo/ogImage';
import { buildArticleBreadcrumbJsonLd } from '@/lib/articles/articleBreadcrumbJsonLd';
import { articleMetaTitle } from '@/lib/articles/articleTitle';
import { lazyLoadArticleImages } from '@/lib/articles/lazyLoadArticleImages';
import { ArticleDetailClient } from './_components/ArticleDetailClient';

export const revalidate = 3600;

/**
 * EMPTY ON PURPOSE. A dynamic segment with no `generateStaticParams` at all is
 * not an ISR route: `next build` leaves it out of prerender-manifest's
 * `dynamicRoutes`, Vercel runs a function for every request, and the
 * `revalidate` above is inert (MEASURED 2026-09-18: `x-vercel-cache: MISS`,
 * `cache-control: private, no-cache, no-store` on repeat requests; 26K
 * invocations / 2 h CPU in 12 h). Declaring it — even returning nothing to
 * prerender — registers the route, and with `dynamicParams` at its default
 * every slug is rendered on first request and served from the cache for the
 * next hour. Admin saves refresh it through `bustCaches` → `revalidatePath`.
 *
 * Nothing in this tree may read `searchParams`, `cookies()`, `headers()` or
 * `draftMode()`; any of those silently turns a render back into a per-request
 * function. `ArticleBackLink` reads the query on the CLIENT under Suspense,
 * which is the one shape that keeps the shell static.
 */
export function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }) {
  const { slug: rawSlug } = await params;
  // Thai slugs arrive URL-encoded from the router — decode before the
  // DB lookup. (`getArticleBySlug` defends against this too, but doing
  // it here keeps the value consistent for any downstream metadata use.)
  let slug = rawSlug;
  try { slug = decodeURIComponent(rawSlug); } catch { /* malformed → keep raw */ }
  const article = await getArticleBySlug(slug);
  if (!article) return { title: 'ไม่พบบทความ' };
  // Truncated at RENDER, not at storage. `seoDescription` is capped at 160 by
  // articleSchema, but the moment the value comes from the FALLBACK that cap
  // does not apply — `excerpt` is capped at 2000 and `title` at 200, so either
  // could put a paragraph in a <meta> tag. See lib/seo/metaDescription.js for
  // the boundary rule and what it does to Thai.
  const description = toMetaDescription(
    article.seoDescription,
    article.excerpt,
    article.title
  );
  const pageUrl = `${process.env.NEXT_PUBLIC_SITE_URL}/articles/${slug}`;
  // Brand-aware: `title` is always `{ absolute }` (` … | 9Expert`, or the bare
  // title when it already names the brand or would pass 65 characters), so the
  // root template's ` | 9Expert Training` never applies here. `base` is the
  // bare title for the share cards. See lib/articles/articleTitle.js.
  const { base, title } = articleMetaTitle(article);
  // A child's `openGraph` / `twitter` REPLACE the root layout's objects
  // wholesale (no deep merge), so everything the article still wants from the
  // site-wide card — site name, locale, the default image when there is no
  // cover — has to be restated here or it silently disappears.
  const ogImage = article.coverUrl ? { url: article.coverUrl } : OG_DEFAULT_IMAGE;
  return {
    title,
    description,
    alternates: { canonical: pageUrl },
    openGraph: {
      title:       base,
      description,
      url: pageUrl,
      siteName: siteConfig.name,
      locale: 'th_TH',
      images: [ogImage],
      type: 'article',
    },
    twitter: {
      card:        'summary_large_image',
      title:       base,
      description,
      images: [ogImage.url],
    },
  };
}

/** Word-based reading time, ~200 wpm. */
function readingTimeMinutes(html) {
  const text = String(html ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return 1;
  const words = text.split(/\s+/).length;
  return Math.max(1, Math.ceil(words / 200));
}

export default async function ArticleDetailPage({ params }) {
  const { slug: rawSlug } = await params;
  let slug = rawSlug;
  try { slug = decodeURIComponent(rawSlug); } catch { /* malformed → keep raw */ }

  const article = await getArticleBySlug(slug);
  if (!article) {
    // D16: a wrong-case slug 308s to the ONE active article it names. Zero or
    // several case-insensitive matches fall through to the 404 below.
    const storedSlug = await getArticleSlugCaseInsensitive(slug);
    if (storedSlug) permanentRedirect(`/articles/${encodeURIComponent(storedSlug)}`);
    // Then a Redirect Panel rule; otherwise the miss is recorded and 404s.
    // The raw (still percent-encoded) slug, so the row normalises the same
    // way the catch-all's pathFromSlug rows do. Never returns.
    await staticNotFoundOrRedirect(`/articles/${rawSlug}`);
  }

  // Related articles: prefer explicit relations the admin set on the
  // doc, fall back to "anything sharing a tag" so we always have
  // something to show.
  let related = [];
  try {
    if (article.relatedArticles?.length) {
      related = await getArticlesByIds(article.relatedArticles);
      related = related.filter((a) => a.slug !== article.slug);
    }
    if (related.length === 0 && article.tags?.[0]) {
      const { items } = await getArticles({
        active: true,
        limit: 6,
        tag: article.tags[0],
      });
      related = items.filter((a) => a.slug !== article.slug).slice(0, 3);
    }
  } catch {
    related = [];
  }

  // Related courses → fetch the public-course catalogue once and
  // resolve the course_ids the admin pinned on the article. One
  // round-trip beats N-by-id lookups when the list is small (it is).
  //
  // Through `pickPinnedCourses`, not a `.filter` over the catalogue: filtering
  // walks the CATALOGUE and therefore returns upstream's order, discarding the
  // sequence the admin arranged — and its `Set.has` was exact-case, so a
  // mixed-case pin resolved to nothing at all. See the module for both.
  let relatedCoursesData = [];
  if (article.relatedCourses?.length) {
    try {
      const { items } = await listPublicCourses();
      relatedCoursesData = pickPinnedCourses(article.relatedCourses, items);
    } catch {
      relatedCoursesData = [];
    }
  }

  // Resolved here on every render and never copied onto the article, so renaming
  // a writer reaches the byline as the page revalidates. If the read fails, the
  // page falls back to the legacy `author` text.
  let writers = [];
  try {
    writers = await readWritersByIds(article.writerIds);
  } catch {
    writers = [];
  }

  const minutes = readingTimeMinutes(article.content);
  // null when the article is a draft, has no publishedAt, JSON-LD is
  // disabled, or rawOverride is on with invalid JSON — in any of those
  // cases we simply omit the script tag.
  const jsonLdData = buildJsonLd({ ...article, writers });
  // Independent of the Article block above: the trail says where the page sits
  // in the site, which does not depend on the article's JSON-LD settings.
  const breadcrumbJsonLd = buildArticleBreadcrumbJsonLd(article);

  return (
    <>
      {jsonLdData && (
        <script
          type="application/ld+json"
          // App Router serializes this into the streamed HTML head as
          // part of the page output — search engines pick it up the
          // same as a hand-written <head> include.
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLdData) }}
        />
      )}
      {breadcrumbJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
        />
      )}
      <ArticleDetailClient
        // Authored inline colours are classified here, on the server, and only
        // for the render path — `minutes` and the JSON-LD above are computed
        // from the untouched body, and nothing is written back to Mongo.
        //
        // Table wrapping runs AFTER the colour pass, and the order is load
        // bearing in one direction only: the colour pass reads inline styles
        // off existing elements and does not care about the wrapper divs, but
        // running it second would make it re-serialise a body this one already
        // re-serialised, for nothing. Both are server-side and both are
        // complete in the first paint — no part of this waits for hydration,
        // which is what keeps a reader without JS from getting the broken
        // version.
        article={{
          ...article,
          // Sanitised FIRST, not last: normalizeAuthoredColors adds its own
          // `--authored-fg-*`/`--authored-bg-*` custom properties onto the
          // style attribute, and sanitizeRichHtml's style allow-list would
          // strip those (they are not color/background-color/text-align/
          // font-size/width) if it ran after. Sanitising the admin-authored
          // bytes first, then letting the two render-only passes add their
          // own markup on top of already-clean content, is the only order
          // that does not silently break the colour dark-mode fix.
          //
          // Image lazy-loading is last: it only adds attributes to <img>, so it
          // is indifferent to the wrappers and colour properties before it, and
          // running it after them means it never re-serialises a body that
          // neither of them touched.
          content: lazyLoadArticleImages(
            wrapArticleTables(normalizeAuthoredColors(sanitizeRichHtml(article.content)))
          ),
        }}
        writers={writers}
        related={related}
        relatedCoursesData={relatedCoursesData}
        minutes={minutes}
      />
    </>
  );
}