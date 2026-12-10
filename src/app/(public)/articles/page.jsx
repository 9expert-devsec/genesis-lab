import { getArticles, listUsedArticleSkillIds } from '@/lib/actions/articles';
import { pageOpenGraph } from '@/lib/seo/ogImage';
import { listPrograms } from '@/lib/api/programs';
import { listSkills } from '@/lib/api/skills';
import { buildProgramNames, buildSkillNames } from '@/lib/articleTaxonomy';
import { buildListJsonLd } from '@/lib/articles/buildListJsonLd';
import { articlePublicListQuery } from '@/lib/articles/publicListQuery';
import { pageClampTarget } from '@/lib/adminListQuery';
import { withCardWriters } from '@/lib/writers/writerReads';
import { redirect } from 'next/navigation';
import { ArticlesPageClient } from './_components/ArticlesPageClient';

/**
 * D07 — the canonical follows the page, not the filters.
 *
 *   · /articles, or any FILTERED view (q / tag / program / skill / type),
 *     → /articles. A filtered list is a view of the index, not a page to rank.
 *   · an UNFILTERED page ≥ 2 → itself, /articles?page=N. Those pages hold
 *     articles page 1 does not, and the pager now links them; pointing them
 *     at /articles would ask crawlers to fold them into page 1 and drop the
 *     very links the pager exists to expose.
 *
 * Costs nothing extra: this route is already force-dynamic (below), so the
 * metadata was always resolved per request alongside the page.
 */
const FILTER_KEYS = ['q', 'tag', 'program', 'skill', 'type'];

export async function generateMetadata({ searchParams }) {
  const sp = (await searchParams) ?? {};
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);
  const filtered = FILTER_KEYS.some((k) => {
    const v = (sp[k] ?? '').toString().trim();
    return v !== '' && v !== 'all';
  });
  const base = `${process.env.NEXT_PUBLIC_SITE_URL}/articles`;
  return {
    title: 'บทความ',
    description: 'แบ่งปันความรู้เทคโนโลยี เพื่อ "ขับเคลื่อนประเทศไทย"',
    alternates: { canonical: !filtered && page >= 2 ? `${base}?page=${page}` : base },
    // D14: own og:title (inherited from this page's <title>) and site-wide OG fields.
    openGraph: pageOpenGraph({ url: base }),
  };
}

// The list is now page- and filter-driven via searchParams, so render
// fresh per request rather than serving a single ISR snapshot. Server
// Actions still call revalidatePath('/articles') on every write.
export const dynamic = 'force-dynamic';

const PAGE_SIZE = 12;

export default async function ArticlesIndexPage({ searchParams }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp?.page) || 1);
  const search = (sp?.q ?? '').toString();
  const tag = (sp?.tag ?? '').toString();
  const program = (sp?.program ?? '').toString();
  const requestedSkill = (sp?.skill ?? '').toString();
  // `?type=` IS NOW URL-ONLY, AND THAT IS DELIBERATE RATHER THAN AN OVERSIGHT.
  // Nothing on this page offers it any more: the toolbar's ประเภท dropdown was
  // replaced by the skill filter, and the card's type badge was removed the
  // round before that. So `articleType` has NO public surface left — a visitor
  // can only reach it by typing the parameter, or by following a link written
  // before the control existed.
  //
  // Kept rather than deleted, and kept VISIBLY: the field is real, it is still
  // in the schema and in the admin list, and `getArticles` still filters on it,
  // so an old `?type=video` link keeps working instead of silently returning an
  // unfiltered list. Deleting it would be the quiet kind of breakage; leaving it
  // undocumented would be worse, because the next reader would look for the
  // control that feeds it and find nothing. If it should stop working, that is a
  // decision to take on purpose — not a line to drop while doing something else.
  const articleType = (sp?.type ?? '').toString(); // '', 'article', 'video'

  const listArticles = (skill) =>
    getArticles({
      active: true,
      limit: PAGE_SIZE,
      page,
      search,
      tag,
      program,
      skill,
      articleType: articleType === 'all' ? '' : articleType,
    });

  const [requestedList, programsRes, skillsRes, usedSkillIds] = await Promise.all([
    listArticles(requestedSkill),
    listPrograms().catch(() => ({ items: [] })),
    // Same `.catch` shape as listPrograms and for the same reason: upstream is
    // a separate service, and an article list that 500s because a skill lookup
    // did is a worse page than one whose cards show no skill chips.
    listSkills().catch(() => ({ items: [] })),
    // Our own database, so no `.catch`: a silent `[]` here would empty the
    // filter's option list for a reason nobody could see.
    listUsedArticleSkillIds(),
  ]);

  // program_id → program_name and skill_id → skill_name, for the card's overlay
  // and chips. Both built by the SHARED builders in src/lib/articleTaxonomy.js —
  // the landing page needs the same two maps, and the reasoning (which key, what
  // to drop, what a wrong key looks like) travels with them rather than being
  // copied. Still derived from THIS page's single fetch of each list, so the
  // filter <select> and the cards cannot disagree.
  //
  // The list read for this page applies NO projection (getArticles takes
  // `select` opt-in and this call omits it), so `skills` is already on every
  // item — nothing new is fetched from Mongo for this.
  const programNames = buildProgramNames(programsRes.items);
  const skillNames = buildSkillNames(skillsRes.items);

  // The toolbar's skill options — built from the ids ARTICLES ACTUALLY CARRY
  // (listUsedArticleSkillIds), not from the full upstream list in `skillsRes`.
  // Upstream holds skills nothing has been written about yet, and offering one
  // is offering a control whose only possible outcome is
  // "ไม่พบบทความที่ตรงกับเงื่อนไข".
  //
  // An id with no name is DROPPED, never offered raw — the same rule the card's
  // chips follow, resolved through the same map, so the dropdown and the chips
  // cannot disagree about what a skill is called or about which ones are
  // presentable. Sorted by the RESOLVED name with localeCompare('th'), because
  // the ids sort by an upstream code the reader never sees.
  const skillOptions = usedSkillIds
    .map((id) => ({ skill_id: id, skill_name: skillNames[id] }))
    .filter((s) => s.skill_name)
    .sort((a, b) => a.skill_name.localeCompare(b.skill_name, 'th'));

  /**
   * AN UNKNOWN `?skill=` IS "ทุก Skill", NOT AN EMPTY LIST. The card chips link
   * here with a skill_id, and a stale or hand-typed one would otherwise show
   * the dropdown on ทุก Skill (no option matches) over "ไม่พบบทความ" — the
   * control and the list disagreeing. Valid means OFFERED by the dropdown, so
   * the two always agree. The second read happens only on that rare path; the
   * common case is still one parallel round.
   */
  const skill = skillOptions.some((s) => s.skill_id === requestedSkill) ? requestedSkill : '';
  const { items, total } =
    skill === requestedSkill ? requestedList : await listArticles(skill);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  /**
   * THE LIST'S URL STATE, as one string, for every link that leaves this page.
   * Read from the same `sp` as the props above — so a card's link and the
   * filters the grid is showing cannot disagree — and serialised ONCE here
   * rather than in the client, which does not read the URL. `skill` is the
   * EFFECTIVE one, so an ignored unknown value is not carried onward.
   */
  const listQuery = articlePublicListQuery({ ...sp, skill });

  /**
   * A PAGE PAST THE END IS CLAMPED TO THE LAST PAGE THAT HAS ROWS, by redirect.
   * The reader who came back to ?page=29 after the last article on it was
   * unpublished — or who followed a stale link — lands on the last real page
   * with every other param intact, and the address bar says so. Page 1 and any
   * in-range page pass through untouched. See pageClampTarget for the rule;
   * the redirect is outside the fetch's error handling because redirect()
   * works by throwing.
   */
  const clampTo = pageClampTarget({ path: '/articles', query: listQuery, pageKey: 'page', page, pageCount: totalPages });
  if (clampTo) redirect(clampTo);
  const cards = await withCardWriters(items);
  const programs = (programsRes.items ?? []).map((p) => ({
    program_id:   p.program_id,
    program_name: p.program_name,
  }));

  // The set THIS request returned, described for readers that never run the
  // page's JavaScript. Server-side and unconditional on the body markup — see
  // lib/articles/buildListJsonLd.js. `null` when nothing matched, in which case
  // no script tag is emitted at all.
  const listJsonLd = buildListJsonLd(items, { page, pageSize: PAGE_SIZE, total });

  return (
    <>
      {listJsonLd && (
        <script
          type="application/ld+json"
          // Same mechanism as the article detail page: App Router serialises
          // this into the streamed HTML, so a crawler receives it in the
          // response rather than after hydration.
          dangerouslySetInnerHTML={{ __html: JSON.stringify(listJsonLd) }}
        />
      )}
      <section className="relative overflow-hidden bg-gradient-to-br from-[#0D1B2A] via-[#0F2A4A] to-[#005CFF] text-white">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(255,255,255,0.12),transparent_40%)]" />
        <div className="relative mx-auto max-w-6xl px-4 py-16 text-center sm:px-6 sm:py-20">
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">บทความ</h1>
          <p className="mx-auto mt-3 max-w-2xl text-base text-white/80 sm:text-lg">
            แบ่งปันความรู้เทคโนโลยี เพื่อ &ldquo;ขับเคลื่อนประเทศไทย&rdquo;
          </p>
        </div>
      </section>

      <section className="mx-auto mt-8 max-w-[1200px] px-4 pb-16 lg:px-6">
        {/* NO SUSPENSE BOUNDARY, AND THAT IS THE POINT OF THE COMMIT THAT
            REMOVED IT. It was here because ArticlesPageClient called
            useSearchParams, which bails a client subtree out to CSR during a
            STATIC render; the boundary gave that render something to flush.

            The component no longer calls the hook — every filter reaches it as
            a prop, resolved above from `searchParams` — so there is nothing
            left to bail out and nothing for a boundary to catch. Wrapping a
            synchronous subtree in Suspense after that is not harmful, it is
            just a claim about this component that is no longer true, and the
            next reader would take it as evidence the grid cannot be
            server-rendered.

            Note that the boundary was ALREADY not what stood between a crawler
            and the grid: `dynamic = 'force-dynamic'` above means this route is
            never statically rendered, so the bailout the comment described had
            not fired since that line was added. Measured against the
            production build on 2026-08-14 — /articles?skill=DES returned its 3
            filtered articles in the server HTML. Removing the hook is what
            makes that a property of the code rather than a consequence of one
            export nobody may touch. */}
        <ArticlesPageClient
          articles={cards}
          programs={programs}
          programNames={programNames}
          skillNames={skillNames}
          skillOptions={skillOptions}
          page={page}
          totalPages={totalPages}
          total={total}
          q={search}
          tag={tag}
          program={program}
          skill={skill}
          articleType={articleType}
          listQuery={listQuery}
        />
      </section>
    </>
  );
}
