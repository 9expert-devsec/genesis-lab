import { notFound, permanentRedirect } from 'next/navigation';
import { pageOpenGraph } from '@/lib/seo/ogImage';
import { siteConfig } from '@/config/site';
import { listSkills } from '@/lib/api/skills';
import { listPrograms } from '@/lib/api/programs';
import { listPublicCourses } from '@/lib/api/public-courses';
import { enrichCoursesWithDetails } from '@/lib/api/enrich-courses';
import { resolveSkillBySlug, getPageLinkability } from '@/lib/resolvePageSlug';
import { getOrderedPrograms } from '@/lib/actions/program-order';
import { getLocalFaqsForCourse } from '@/lib/local-faqs/getLocalFaqs';
import { getArticles } from '@/lib/actions/articles';
import { withCardWriters } from '@/lib/writers/writerReads';
import { getOnlineCourses } from '@/lib/api/online-courses';
import { PROGRAM_ARTICLE_CARD_FIELDS, PROGRAM_ARTICLE_LIMIT } from '@/lib/articleListFields';
import { buildProgramNames, buildSkillNames } from '@/lib/articleTaxonomy';
import { SkillPageClient } from './_components/SkillPageClient';
import { siteCurrentYear } from '@/lib/articlePublishTime';
import { renderedTitle } from '@/lib/seo/brandAwareTitle';
import { resolveHeroTitle } from '@/lib/pageHero';
import { buildCategoryPageJsonLd, skillCourseRows } from '@/lib/seo/categoryPageJsonLd';
import { serializeJsonLd } from '@/lib/writers/writerJsonLd';

export const revalidate = 3600;

/**
 * Stable FAQ ref for a skill — prefer the upstream business code (`skill_id`),
 * fall back to `_id`. Matches the precedence used across the admin order
 * clients and resolvePageSlug so FAQs key on a durable code.
 */
function skillRefId(skill) {
  return String(skill?.skill_id ?? skill?._id ?? '');
}

/**
 * `metadata.title` and the canonical, shared by generateMetadata and the
 * render's JSON-LD (D13) so CollectionPage name/url are these values, not
 * re-spellings. Not exported: a page module may only export Next's own names.
 */
function skillPageTitle(skill, config) {
  return config?.metaTitle?.trim() || `${skill.skill_name}`;
}

function skillPageCanonical(slug, config) {
  const custom = config?.urlSlug?.trim();
  return `${process.env.NEXT_PUBLIC_SITE_URL}/${custom || `skill/${slug}`}`;
}

function courseInSkill(course, skillId) {
  const arr = Array.isArray(course?.skills) ? course.skills : [];
  return arr.some((s) => {
    if (typeof s === 'string') return s === skillId;
    return s?._id === skillId || s?.skill_id === skillId;
  });
}

/**
 * /skill/[slug] is now a transitional route. When the skill has an
 * admin-set custom `urlSlug`, the canonical page lives at /<urlSlug> via
 * the catch-all route, so we redirect there. Skills without a custom
 * slug keep rendering inline here (canonical stays /skill/<slug>).
 */
export default async function SkillPage({ params }) {
  const { slug } = await params;
  const skillsRes = await listSkills().catch(() => ({ items: [] }));
  const skills = skillsRes.items ?? [];

  const resolved = await resolveSkillBySlug(slug, skills);
  if (!resolved) notFound();
  if (resolved.config?.isPublished === false) notFound();

  const custom = resolved.config?.urlSlug?.trim();
  // 308: the admin-set urlSlug IS this page's one home (the canonical below
  // names it), so the move is permanent (D16, web audit round A).
  if (custom) permanentRedirect(`/${custom}`);

  // No custom slug — render inline under /skill/<slug>.
  const { skill, config } = resolved;
  const skillId = String(skill._id);
  const [programsRes, coursesRes, faqs, linkability, articlesRes, onlineCourses] = await Promise.all([
    listPrograms().catch(() => ({ items: [] })),
    listPublicCourses().catch(() => ({ items: [] })),
    getLocalFaqsForCourse('skill', skillRefId(skill)).catch(() => []),
    // Server-side, once per render, for the cards' skill capsules. Fails
    // closed to empty maps — a capsule then renders unlinked, never dead.
    getPageLinkability(),
    // Related articles, by the skill SHORT CODE that Article.skills stores.
    // The program route's call with `skill` in place of `program`.
    getArticles({
      skill: skillRefId(skill),
      active: true,
      limit: PROGRAM_ARTICLE_LIMIT,
      select: PROGRAM_ARTICLE_CARD_FIELDS,
    }).catch(() => ({ items: [], total: 0 })),
    // Online courses, by the same short code — the catch-all's loadSkill call.
    getOnlineCourses({ skill: skillRefId(skill) })
      .then((r) => r.items ?? [])
      .catch(() => []),
  ]);

  const enriched = await enrichCoursesWithDetails(coursesRes.items ?? []);
  const skillCourses = enriched.filter((c) => courseInSkill(c, skillId));

  const ordered = await getOrderedPrograms(programsRes.items ?? []).catch(
    () => programsRes.items ?? []
  );
  const coursesByProgram = ordered
    .map((prog) => ({
      program: prog,
      courses: skillCourses.filter(
        (c) => String(c?.program?._id ?? '') === String(prog._id)
      ),
    }))
    .filter((g) => g.courses.length > 0);

  // D13 (round C): CollectionPage + ItemList of the course cards rendered,
  // flattened in render order and de-duplicated by @id.
  const jsonLd = buildCategoryPageJsonLd({
    pageUrl: skillPageCanonical(slug, config),
    name: renderedTitle(skillPageTitle(skill, config)),
    breadcrumbName: resolveHeroTitle(config, skill?.skill_name),
    rows: skillCourseRows(coursesByProgram),
  });

  return (
    <>
    {jsonLd && (
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
    )}
    <SkillPageClient
      skill={skill}
      config={config}
      coursesByProgram={coursesByProgram}
      totalCourses={skillCourses.length}
      faqs={faqs}
      currentYear={siteCurrentYear()}
      skillSlugs={linkability.skillSlugs}
      onlineCourses={onlineCourses}
      articles={await withCardWriters(articlesRes.items)}
      articlesTotal={articlesRes.total ?? 0}
      programNames={buildProgramNames(programsRes.items ?? [])}
      skillNames={buildSkillNames(skills)}
    />
    </>
  );
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const skillsRes = await listSkills().catch(() => ({ items: [] }));
  const resolved = await resolveSkillBySlug(slug, skillsRes.items ?? []);
  if (!resolved) return {};

  const { skill, config } = resolved;
  const title = skillPageTitle(skill, config);
  // og:title gets no template, so the brand the root template adds to <title>
  // is restated here, once, from the same input.
  const shareTitle = `${title} | ${siteConfig.name}`;
  const description =
    config?.metaDescription?.trim() ||
    skill.skill_description ||
    skill.skill_teaser ||
    '';
  const ogImage = config?.ogImage?.trim() || skill.skilliconurl || '';
  // The page itself redirects to /<urlSlug> when the admin set one (see the
  // note on Page below), so the canonical names that URL; otherwise this one.
  const canonical = skillPageCanonical(slug, config);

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
