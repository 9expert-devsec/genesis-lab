import { notFound, permanentRedirect } from 'next/navigation';
import { pageOpenGraph } from '@/lib/seo/ogImage';
import { siteConfig } from '@/config/site';
import { listPrograms } from '@/lib/api/programs';
import { listPublicCourses } from '@/lib/api/public-courses';
import { enrichCoursesWithDetails } from '@/lib/api/enrich-courses';
import { getAllActiveEarlyBirdMap } from '@/lib/actions/course-promos';
import { resolveProgramBySlug, getPageLinkability } from '@/lib/resolvePageSlug';
import { getLocalFaqsForCourse } from '@/lib/local-faqs/getLocalFaqs';
import { getOnlineCourses } from '@/lib/api/online-courses';
import { listSkills } from '@/lib/api/skills';
import { getArticles } from '@/lib/actions/articles';
import { withCardWriters } from '@/lib/writers/writerReads';
import { PROGRAM_ARTICLE_CARD_FIELDS, PROGRAM_ARTICLE_LIMIT } from '@/lib/articleListFields';
import { buildProgramNames, buildSkillNames } from '@/lib/articleTaxonomy';
import { ProgramPageClient } from './_components/ProgramPageClient';
import { siteCurrentYear } from '@/lib/articlePublishTime';
import { renderedTitle } from '@/lib/seo/brandAwareTitle';
import { resolveHeroTitle } from '@/lib/pageHero';
import { buildCategoryPageJsonLd } from '@/lib/seo/categoryPageJsonLd';
import { serializeJsonLd } from '@/lib/writers/writerJsonLd';

export const revalidate = 3600;

/**
 * Stable FAQ ref for a program — prefer the upstream business code
 * (`program_id`), fall back to `_id`. Matches the precedence used across the
 * admin order clients and resolvePageSlug so FAQs key on a durable code.
 */
function programRefId(program) {
  return String(program?.program_id ?? program?._id ?? '');
}

/**
 * `metadata.title` and the canonical, shared by generateMetadata and the
 * render's JSON-LD (D13) so CollectionPage name/url are these values, not
 * re-spellings. Not exported: a page module may only export Next's own names.
 */
function programPageTitle(program, config) {
  return config?.metaTitle?.trim() || `${program.program_name}`;
}

function programPageCanonical(slug, config) {
  const custom = config?.urlSlug?.trim();
  return `${process.env.NEXT_PUBLIC_SITE_URL}/${custom || `program/${slug}`}`;
}

/**
 * /program/[slug] is now a transitional route. When the program has an
 * admin-set custom `urlSlug`, the canonical page lives at /<urlSlug> via
 * the catch-all route, so we redirect there. Programs without a custom
 * slug keep rendering inline here (canonical stays /program/<slug>), so
 * existing links never break.
 *
 * We resolve the config first and redirect before doing the heavier
 * course/early-bird fetches, so a redirect doesn't pay for work it
 * throws away.
 */
export default async function ProgramPage({ params }) {
  const { slug } = await params;
  const programsRes = await listPrograms().catch(() => ({ items: [] }));
  const programs = programsRes.items ?? [];

  const resolved = await resolveProgramBySlug(slug, programs);
  if (!resolved) notFound();
  if (resolved.config?.isPublished === false) notFound();

  const custom = resolved.config?.urlSlug?.trim();
  // 308: the admin-set urlSlug IS this page's one home (the canonical below
  // names it), so the move is permanent (D16, web audit round A).
  if (custom) permanentRedirect(`/${custom}`);

  // No custom slug — render inline under /program/<slug>.
  const { program, config } = resolved;
  const [coursesRes, earlyBirdMap, faqs, linkability, onlineRes, articlesRes, skillsRes] = await Promise.all([
    listPublicCourses().catch(() => ({ items: [] })),
    getAllActiveEarlyBirdMap().catch(() => ({})),
    getLocalFaqsForCourse('program', programRefId(program)).catch(() => []),
    // Server-side, once per render, for the cards' skill capsules. Fails
    // closed to empty maps — a capsule then renders unlinked, never dead.
    getPageLinkability(),
    /**
     * Online courses for the section between the course grid and the FAQ.
     * Filtered upstream by the program SHORT CODE — the same `programRefId`
     * the FAQ ref uses, and deliberately not the `String(program._id)` the
     * course filter below uses. See the note in [...slug]/page.jsx's
     * loadProgram; the divergence is pre-existing and out of scope here.
     *
     * Fails closed to `{ items: [] }` for the reason listPublicCourses does:
     * upstream is a separate service, and a program page that 500s because an
     * optional section could not load is worse than one without the section.
     */
    getOnlineCourses({ program: programRefId(program) }).catch(() => ({ items: [] })),
    /**
     * Related articles, for the section after the FAQ. Same three decisions as
     * the catch-all route's loadProgram, and for the same reasons:
     *   · filtered by the program SHORT CODE, which is what Article.programs
     *     stores;
     *   · NO ordering here — getArticles applies the shipped ARTICLE_SORT, and
     *     a second sort at a call site would be a second owner of it;
     *   · an EXPLICIT select from one named constant, because the read path
     *     .lean()s then JSON-round-trips, so an omitted field vanishes rather
     *     than arriving empty and the pin badge disappears silently.
     */
    getArticles({
      program: programRefId(program),
      active: true,
      limit: PROGRAM_ARTICLE_LIMIT,
      select: PROGRAM_ARTICLE_CARD_FIELDS,
    }).catch(() => ({ items: [] })),
    // For the article cards' skill chips. Same fail-closed shape as
    // listPrograms above — an empty map renders no chips, never a raw id.
    listSkills().catch(() => ({ items: [] })),
  ]);
  const programKey = String(program._id);
  const programCourses = (coursesRes.items ?? []).filter(
    (c) => String(c?.program?._id ?? '') === programKey
  );
  const courses = await enrichCoursesWithDetails(programCourses);

  // D13 (round C): CollectionPage + ItemList of the course cards rendered.
  const jsonLd = buildCategoryPageJsonLd({
    pageUrl: programPageCanonical(slug, config),
    name: renderedTitle(programPageTitle(program, config)),
    breadcrumbName: resolveHeroTitle(config, program?.program_name),
    rows: courses,
  });

  return (
    <>
    {jsonLd && (
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
    )}
    <ProgramPageClient
      program={program}
      config={config}
      courses={courses}
      earlyBirdMap={earlyBirdMap}
      faqs={faqs}
      currentYear={siteCurrentYear()}
      skillSlugs={linkability.skillSlugs}
      onlineCourses={onlineRes.items ?? []}
      articles={await withCardWriters(articlesRes.items)}
      articlesTotal={articlesRes.total ?? 0}
      programNames={buildProgramNames(programs)}
      skillNames={buildSkillNames(skillsRes.items ?? [])}
    />
    </>
  );
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const programsRes = await listPrograms().catch(() => ({ items: [] }));
  const resolved = await resolveProgramBySlug(slug, programsRes.items ?? []);
  if (!resolved) return {};

  const { program, config } = resolved;
  const title = programPageTitle(program, config);
  // og:title gets no template, so the brand the root template adds to <title>
  // is restated here, once, from the same input.
  const shareTitle = `${title} | ${siteConfig.name}`;
  const description =
    config?.metaDescription?.trim() ||
    program.program_description ||
    program.program_teaser ||
    '';
  const ogImage = config?.ogImage?.trim() || program.programiconurl || '';
  // The page itself redirects to /<urlSlug> when the admin set one (see the
  // note on Page below), so the canonical names that URL; otherwise this one.
  const canonical = programPageCanonical(slug, config);

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: pageOpenGraph({
      title: shareTitle,
      description,
      url: canonical,
      images: ogImage ? [{ url: ogImage }] : null,
    }),
  };
}
