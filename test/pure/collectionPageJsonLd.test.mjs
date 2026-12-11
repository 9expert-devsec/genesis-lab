import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildCategoryPageJsonLd, skillCourseRows } from '@/lib/seo/categoryPageJsonLd';
import {
  buildCareerPathJsonLd,
  buildCareerPathListJsonLd,
  careerPathCourseRows,
  careerPathMetaTitle,
  CAREER_PATH_LIST_TITLE,
} from '@/lib/seo/careerPathJsonLd';
import {
  buildPromotionListJsonLd,
  promotionDetailJsonLdDocuments,
  PROMOTIONS_TITLE,
} from '@/lib/seo/promotionJsonLd';
import {
  buildCourseListJsonLd,
  HOME_BREADCRUMB_LABEL,
  TRAINING_COURSE_TITLE,
} from '@/lib/seo/courseListJsonLd';
import { homeGraphIds } from '@/lib/seo/homeJsonLd';
import {
  catalogPageMetadata,
  catalogPageTitle,
  segmentPageUrl,
} from '@/lib/seo/catalogPageMetadata';
import { renderedTitle, TITLE_BRAND_SUFFIX } from '@/lib/seo/brandAwareTitle';

/**
 * Web audit round C (D13): CollectionPage / ItemList / BreadcrumbList for the
 * program & skill `-all-courses` pages, career paths and promotions.
 *
 * Every builder takes an origin; these tests build on one nothing in src could
 * contain, so a hardcoded host survives the swap and goes red. Same control as
 * test/pure/courseListJsonLd.
 */

const OTHER = 'https://control.example.invalid';
const ids = homeGraphIds(OTHER);

const nodeOfType = (g, type) => g['@graph'].find((n) => n['@type'] === type);
const crumbs = (g) => nodeOfType(g, 'BreadcrumbList').itemListElement;

const row = (i, over = {}) => ({
  _id: `69b25a3177e3680cba66${String(i).padStart(4, '0')}`,
  course_id: `COURSE-${i}`,
  course_name: `หลักสูตรที่ ${i}`,
  course_teaser: `คำโปรย ${i}`,
  ...over,
});

const programSpec = (over = {}) => ({
  pageUrl: `${OTHER}/power-bi-all-courses`,
  name: 'รวมหลักสูตร Power BI | 9Expert',
  breadcrumbName: 'Power BI',
  rows: [row(1), row(2), row(3)],
  ...over,
});

// ── category (program / skill) ──────────────────────────────────────────────

test('category: CollectionPage url / name / @id are the inputs, Home @ids reused', () => {
  const g = buildCategoryPageJsonLd(programSpec(), OTHER);
  const cp = nodeOfType(g, 'CollectionPage');
  assert.equal(cp.url, `${OTHER}/power-bi-all-courses`);
  assert.equal(cp['@id'], `${OTHER}/power-bi-all-courses#webpage`);
  assert.equal(cp.name, 'รวมหลักสูตร Power BI | 9Expert');
  assert.deepEqual(cp.isPartOf, { '@id': ids.website });
  assert.deepEqual(cp.about, { '@id': ids.organization });
  assert.deepEqual(cp.mainEntity, { '@id': `${OTHER}/power-bi-all-courses#courselist` });
  assert.deepEqual(cp.breadcrumb, { '@id': `${OTHER}/power-bi-all-courses#breadcrumb` });
  const il = nodeOfType(g, 'ItemList');
  assert.equal(il['@id'], cp.mainEntity['@id']);
  assert.equal(il.numberOfItems, 3);
});

test('category: Course items are byte-identical to /training-course\'s for the same rows', () => {
  const rows = [row(1), row(2, { urlAlias: '/alias-two' })];
  const mine = nodeOfType(buildCategoryPageJsonLd(programSpec({ rows }), OTHER), 'ItemList').itemListElement;
  const theirs = nodeOfType(buildCourseListJsonLd(rows, OTHER), 'ItemList').itemListElement;
  assert.deepEqual(mine, theirs);
  assert.equal(mine[1].item['@id'], `${OTHER}/alias-two`);
  assert.equal(mine[0].item.provider['@id'], ids.organization);
});

test('category: a row courseListNode cannot name is skipped; positions stay contiguous', () => {
  const rows = [row(1), { course_name: 'no code' }, row(3, { course_name: '' }), row(4)];
  const items = nodeOfType(buildCategoryPageJsonLd(programSpec({ rows }), OTHER), 'ItemList').itemListElement;
  assert.deepEqual(items.map((i) => i.position), [1, 2]);
  assert.deepEqual(items.map((i) => i.item.name), ['หลักสูตรที่ 1', 'หลักสูตรที่ 4']);
});

test('category: no nameable rows → null (no script tag)', () => {
  assert.equal(buildCategoryPageJsonLd(programSpec({ rows: [] }), OTHER), null);
  assert.equal(buildCategoryPageJsonLd(programSpec({ rows: [{ course_name: 'x' }] }), OTHER), null);
  assert.equal(buildCategoryPageJsonLd(programSpec({ rows: undefined }), OTHER), null);
});

test('category: breadcrumb is หน้าแรก > หลักสูตรทั้งหมด > <H1 name>, in order', () => {
  const c = crumbs(buildCategoryPageJsonLd(programSpec(), OTHER));
  assert.deepEqual(
    c.map((x) => [x.position, x.name, x.item]),
    [
      [1, HOME_BREADCRUMB_LABEL, OTHER],
      [2, TRAINING_COURSE_TITLE, `${OTHER}/training-course`],
      [3, 'Power BI', `${OTHER}/power-bi-all-courses`],
    ]
  );
  assert.equal(TRAINING_COURSE_TITLE, 'หลักสูตรทั้งหมด');
  assert.equal(HOME_BREADCRUMB_LABEL, 'หน้าแรก');
});

test('skill: coursesByProgram flattened in render order and de-duplicated by @id', () => {
  const shared = row(2);
  const rows = skillCourseRows([
    { program: { _id: 'p1' }, courses: [row(1), shared] },
    { program: { _id: 'p2' }, courses: [{ ...shared }, row(3)] },
  ]);
  assert.equal(rows.length, 4);
  const items = nodeOfType(buildCategoryPageJsonLd(programSpec({ rows }), OTHER), 'ItemList').itemListElement;
  assert.deepEqual(items.map((i) => i.item.name), ['หลักสูตรที่ 1', 'หลักสูตรที่ 2', 'หลักสูตรที่ 3']);
  assert.deepEqual(items.map((i) => i.position), [1, 2, 3]);
  assert.deepEqual(skillCourseRows(undefined), []);
});

test('program page: CollectionPage url equals the metadata canonical; name equals the rendered <title>', () => {
  for (const [metaTitle, name] of [
    ['', 'Power BI'], // plain → template appends the brand
    ['รวมหลักสูตรอบรม Power BI | 9Expert', 'Power BI'], // brand-aware → absolute
  ]) {
    const pageUrl = segmentPageUrl(OTHER, 'power-bi-all-courses');
    const meta = catalogPageMetadata({ metaTitle, name, description: 'd', ogImage: '', pageUrl });
    const g = buildCategoryPageJsonLd(
      {
        pageUrl: segmentPageUrl(OTHER, 'power-bi-all-courses'),
        name: renderedTitle(catalogPageTitle({ metaTitle, name }).title),
        breadcrumbName: name,
        rows: [row(1)],
      },
      OTHER
    );
    const cp = nodeOfType(g, 'CollectionPage');
    assert.equal(cp.url, meta.alternates.canonical);
    const expectedTitle =
      typeof meta.title === 'string' ? `${meta.title}${TITLE_BRAND_SUFFIX}` : meta.title.absolute;
    assert.equal(cp.name, expectedTitle);
  }
});

test('renderedTitle: string gets the template suffix, { absolute } does not', () => {
  assert.equal(renderedTitle('เส้นทางอาชีพ'), `เส้นทางอาชีพ${TITLE_BRAND_SUFFIX}`);
  assert.equal(renderedTitle({ absolute: 'X | 9Expert' }), 'X | 9Expert');
});

// ── career paths ────────────────────────────────────────────────────────────

const careerPath = {
  title: 'Data Analyst',
  curriculum: [
    {
      items: [
        { kind: 'public', publicCourse: row(2)._id, course_id: 'whatever' },
        { kind: 'public', course_id: 'course-1' }, // code, case-insensitive
        { kind: 'online', course_id: 'COURSE-3' }, // not an on-site Course page
        { kind: 'external', externalName: 'x' },
      ],
    },
    { items: [{ kind: 'public', snap: { code: 'COURSE-4' } }, { kind: 'public', course_id: 'GONE' }] },
  ],
};
const publicRows = [row(1), row(2), row(3), row(4)];

test('career path: items resolve to public rows in curriculum order; online/external/unknown skipped', () => {
  const rows = careerPathCourseRows(careerPath, publicRows);
  assert.deepEqual(rows.map((r) => r.course_id), ['COURSE-2', 'COURSE-1', 'COURSE-4']);
  assert.deepEqual(careerPathCourseRows(null, publicRows), []);
});

test('career path detail: graph, breadcrumb หน้าแรก > เส้นทางอาชีพ > title, null on empty', () => {
  const pageUrl = `${OTHER}/data-analyst-career-path`;
  const name = renderedTitle(careerPathMetaTitle(careerPath));
  assert.equal(name, `Data Analyst | เส้นทางอาชีพ${TITLE_BRAND_SUFFIX}`);
  const g = buildCareerPathJsonLd(
    { pageUrl, name, breadcrumbName: careerPath.title, rows: careerPathCourseRows(careerPath, publicRows) },
    OTHER
  );
  const cp = nodeOfType(g, 'CollectionPage');
  assert.equal(cp.url, pageUrl);
  assert.equal(cp.name, name);
  assert.deepEqual(cp.isPartOf, { '@id': ids.website });
  const il = nodeOfType(g, 'ItemList');
  assert.equal(il.numberOfItems, 3);
  assert.equal(il.itemListElement[0].item['@type'], 'Course');
  assert.deepEqual(
    crumbs(g).map((x) => [x.name, x.item]),
    [
      [HOME_BREADCRUMB_LABEL, OTHER],
      [CAREER_PATH_LIST_TITLE, `${OTHER}/career-path-project`],
      ['Data Analyst', pageUrl],
    ]
  );
  assert.equal(buildCareerPathJsonLd({ pageUrl, name, breadcrumbName: 'x', rows: [] }, OTHER), null);
});

test('/career-path-project: ListItems url + name only, slug-less paths skipped, contiguous', () => {
  const pageUrl = `${OTHER}/career-path-project`;
  const g = buildCareerPathListJsonLd(
    {
      pageUrl,
      name: renderedTitle(CAREER_PATH_LIST_TITLE),
      paths: [
        { api_slug: 'a-career-path', title: 'A' },
        { api_slug: '', title: 'no slug' },
        { api_slug: 'b-career-path', title: 'B' },
      ],
    },
    OTHER
  );
  const items = nodeOfType(g, 'ItemList').itemListElement;
  assert.deepEqual(items, [
    { '@type': 'ListItem', position: 1, url: `${OTHER}/a-career-path`, name: 'A' },
    { '@type': 'ListItem', position: 2, url: `${OTHER}/b-career-path`, name: 'B' },
  ]);
  assert.equal(nodeOfType(g, 'CollectionPage').name, `เส้นทางอาชีพ${TITLE_BRAND_SUFFIX}`);
  assert.deepEqual(crumbs(g).map((x) => x.name), [HOME_BREADCRUMB_LABEL, CAREER_PATH_LIST_TITLE]);
  assert.equal(buildCareerPathListJsonLd({ pageUrl, name: 'x', paths: [] }, OTHER), null);
});

// ── promotions ──────────────────────────────────────────────────────────────

test('/promotions: ItemList of the cards (url + name), bad hrefs skipped, null on empty', () => {
  const pageUrl = `${OTHER}/promotions`;
  const g = buildPromotionListJsonLd(
    {
      pageUrl,
      name: renderedTitle(PROMOTIONS_TITLE),
      cards: [
        { href: '/promotions/claude-ai-duo', title: 'Claude Duo' },
        { href: '/promotions/', title: 'empty slug' },
        { href: '/promotions/x', title: '' },
        { href: '/promotions/early', title: 'Early' },
      ],
    },
    OTHER
  );
  assert.deepEqual(
    nodeOfType(g, 'ItemList').itemListElement.map((i) => [i.position, i.url, i.name]),
    [
      [1, `${OTHER}/promotions/claude-ai-duo`, 'Claude Duo'],
      [2, `${OTHER}/promotions/early`, 'Early'],
    ]
  );
  assert.deepEqual(crumbs(g).map((x) => [x.name, x.item]), [
    [HOME_BREADCRUMB_LABEL, OTHER],
    [PROMOTIONS_TITLE, pageUrl],
  ]);
  assert.equal(buildPromotionListJsonLd({ pageUrl, name: 'x', cards: [] }, OTHER), null);
});

test('promotion detail: BreadcrumbList only when the page emits no WebPage', () => {
  const pageUrl = `${OTHER}/promotions/claude-ai-duo`;
  const docs = promotionDetailJsonLdDocuments({ pageUrl, title: 'Claude Duo' }, OTHER);
  assert.equal(docs.length, 1);
  assert.equal(docs[0]['@type'], 'BreadcrumbList');
  assert.equal(docs[0]['@context'], 'https://schema.org');
  assert.deepEqual(
    docs[0].itemListElement.map((x) => [x.position, x.name, x.item]),
    [
      [1, HOME_BREADCRUMB_LABEL, OTHER],
      [2, PROMOTIONS_TITLE, `${OTHER}/promotions`],
      [3, 'Claude Duo', pageUrl],
    ]
  );
});

test('promotion detail: an existing single WebPage is kept as ONE WebPage linked to the breadcrumb', () => {
  const pageUrl = `${OTHER}/promotions/p`;
  const existing = { '@context': 'https://schema.org', '@type': 'WebPage', name: 'P', url: 'u' };
  const docs = promotionDetailJsonLdDocuments({ pageUrl, title: 'P', existing }, OTHER);
  assert.equal(docs.length, 1);
  const graph = docs[0]['@graph'];
  assert.equal(graph.filter((n) => n['@type'] === 'WebPage').length, 1);
  const wp = graph.find((n) => n['@type'] === 'WebPage');
  assert.equal(wp.name, 'P');
  assert.deepEqual(wp.breadcrumb, { '@id': `${pageUrl}#breadcrumb` });
  assert.equal(graph.find((n) => n['@type'] === 'BreadcrumbList')['@id'], `${pageUrl}#breadcrumb`);
});

test('promotion detail: any other existing JSON-LD is passed through untouched alongside', () => {
  const existing = { '@context': 'https://schema.org', '@type': 'Article', headline: 'h' };
  const docs = promotionDetailJsonLdDocuments({ pageUrl: `${OTHER}/promotions/p`, title: 'P', existing }, OTHER);
  assert.equal(docs.length, 2);
  assert.equal(docs[0], existing);
  assert.equal(docs[1]['@type'], 'BreadcrumbList');
  assert.deepEqual(promotionDetailJsonLdDocuments({ pageUrl: 'u', title: '' }, OTHER), []);
});
