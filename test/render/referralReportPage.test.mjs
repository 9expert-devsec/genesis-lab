import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ExcelJS from 'exceljs';
import RegisterPublic from '@/models/RegisterPublic';
import RegisterInhouse from '@/models/RegisterInhouse';
import CareerPathRegistration from '@/models/CareerPathRegistration';
import MasterclassRegistration from '@/models/MasterclassRegistration';
import { ADMIN_PAGES } from '@/lib/rbac/pages';
import {
  REPORT_FORMS,
  REPORT_STATUSES,
  STATUS_MAP,
  buildReport,
  pctLabel,
  toSubmissions,
} from '@/lib/marketing/referralReport';
import { exportSheets, toCellValue } from '@/lib/marketing/referralExport';
import { buildRegistrationFilter } from '@/lib/registrations/listFilter';
import { PER_SOURCE_PARAMS } from '@/lib/registrations/filterScope';
import { referralChannelClause } from '@/lib/registrations/referralChannelFilter';
import { OverviewTab } from '@/app/admin/marketing/referral-sources/_components/OverviewTab';
import { FormsTab } from '@/app/admin/marketing/referral-sources/_components/FormsTab';
import { CoursesTab } from '@/app/admin/marketing/referral-sources/_components/CoursesTab';
import ReferralSourcesPage from '@/app/admin/marketing/referral-sources/page';
import { GET as exportGET } from '@/app/api/admin/marketing/referral-sources/export/route';
import { currentSession, setSessionUser } from '../fakeDb.mjs';
import { readSource, walkSources } from '../sourceScan.mjs';

// ── status mapping ───────────────────────────────────────────────────────

test('the status mapping covers EVERY enum value of all four models, and only those', () => {
  const models = { public: RegisterPublic, inhouse: RegisterInhouse, career_path: CareerPathRegistration, masterclass: MasterclassRegistration };
  const buckets = REPORT_STATUSES.map((s) => s.key);
  for (const [key, Model] of Object.entries(models)) {
    const enumValues = Model.schema.path('status').enumValues;
    assert.ok(enumValues.length >= 3, `${key}: enum read`);
    assert.deepEqual(Object.keys(STATUS_MAP[key]).sort(), [...enumValues].sort(), `${key}: a new status must be mapped`);
    for (const v of enumValues) assert.ok(buckets.includes(STATUS_MAP[key][v]), `${key}.${v} → a report bucket`);
  }
});

// ── permission, on the server ────────────────────────────────────────────

const withUser = async (user, fn) => {
  const before = currentSession().user;
  // Set and call in one synchronous step: both guards read the session before
  // their first await, so a concurrent file cannot swap it in between.
  setSessionUser(user);
  const pending = fn();
  setSessionUser(before);
  return pending;
};

test('the page refuses a user without referral_sources: redirect to /admin/403', async () => {
  const err = await withUser({ id: 'u-1', pages: ['registrations', 'dashboard'] }, () =>
    ReferralSourcesPage({ searchParams: Promise.resolve({}) }).then(() => null, (e) => e));
  assert.ok(err, 'the page rendered for a user without the key');
  assert.match(String(err.digest ?? err.message), /NEXT_REDIRECT;replace;\/admin\/403;/);
});

test('the export refuses a user without referral_sources (403) and a missing session (401) before reading', async () => {
  const req = () => new Request('http://localhost/api/admin/marketing/referral-sources/export?form=public');
  const res = await withUser({ id: 'u-1', pages: ['registrations'] }, () => exportGET(req()));
  assert.equal(res.status, 403);
  assert.match((await res.json()).error, /ไม่มีสิทธิ์/);
  const anon = await withUser(undefined, () => exportGET(req()));
  assert.equal(anon.status, 401);
  // The guard is the route's first statement.
  const { code } = readSource('src/app/api/admin/marketing/referral-sources/export/route.js');
  const body = code.slice(code.indexOf('export async function GET'));
  assert.ok(body.indexOf('requirePageAction(REPORT_PAGE_KEY)') < body.indexOf('loadReferralReport('));
});

test('the page is gated with its own key and only links to a list the viewer may open', () => {
  const { code } = readSource('src/app/admin/marketing/referral-sources/page.jsx');
  assert.match(code, /await requirePage\(REPORT_PAGE_KEY\);/);
  assert.match(code, /canAccess\(session\.user, LIST_PAGE_KEYS\[form\]\)/);
  assert.doesNotMatch(code, /use client|useState/);
});

// ── menu ─────────────────────────────────────────────────────────────────

test('Marketing sits directly after การลงทะเบียน in the registry and the sidebar; seeded to nobody', () => {
  const groups = ADMIN_PAGES.map((g) => g.group);
  assert.equal(groups[groups.indexOf('การลงทะเบียน') + 1], 'Marketing');
  assert.deepEqual(ADMIN_PAGES.find((g) => g.group === 'Marketing').pages.map((p) => [p.key, p.href]),
    [['referral_sources', '/admin/marketing/referral-sources']]);
  const sidebar = readSource('src/components/layout/AdminSidebar.jsx').code;
  const reg = sidebar.indexOf("id: 'registrations'");
  const mkt = sidebar.indexOf("id: 'marketing'");
  const next = sidebar.indexOf("id: 'courses'");
  assert.ok(reg > 0 && mkt > reg && next > mkt, 'marketing group between registrations and courses');
  assert.match(sidebar, /pageKey: 'referral_sources'/);
  const seed = readSource('src/scripts/migrate-rbac.mjs').code;
  assert.match(seed, /referral_sources: 'SUPER',/);
  assert.match(seed, /'article_views', 'referral_sources'\]\);/, 'and excluded from the widened admin role');
});

// ── the page and the export say the same numbers ─────────────────────────

const at = (day) => `${day}T05:00:00Z`;
let n = 0;
const doc = (channel, over = {}) => ({ _id: `d${++n}`, createdAt: at('2026-12-10'), status: 'pending', courseCode: 'EXL', courseName: 'Excel', referralSource: { channel }, ...over });
const fixture = () => {
  const subs = toSubmissions({
    publicDocs: [
      ...Array.from({ length: 11 }, () => doc('google')),
      ...Array.from({ length: 4 }, () => doc('facebook_instagram', { courseCode: 'PBI', courseName: 'Power BI' })),
      doc('other', { referralSource: { channel: 'other', otherText: '=HYPERLINK("x")' } }),
      doc('friend', { bundle: { requestId: 'B' } }), doc('friend', { bundle: { requestId: 'B' }, courseCode: 'PY' }),
      ...Array.from({ length: 6 }, () => doc('google', { createdAt: at('2026-11-10') })),
    ],
    inhouseDocs: [{ _id: 'i', createdAt: at('2026-12-05'), status: 'quoted', coursesInterested: ['EXL'], referralSource: { channel: 'line' } }],
    masterclassDocs: [{ _id: 'm', createdAt: at('2026-12-05'), status: 'paid', course_title: 'AI', course_id: 'mc1', referralSource: { channel: 'past_customer', pastCustomerType: 'self' } }],
  });
  return buildReport(subs, { from: '2026-12-01', to: '2026-12-31', firstAnswerDay: '2026-10-01' });
};
const text = (html) => html.replace(/<[^>]+>/g, '|').replace(/&quot;/g, '"').replace(/\|+/g, '|');

test('export numbers equal page numbers for the same fixture', () => {
  const report = fixture();
  const sheets = Object.fromEntries(exportSheets(report, { exportedAt: 'x' }).map((s) => [s.name, s.rows]));

  // Overview: the summary table rows vs the ภาพรวม sheet.
  const overview = text(renderToStaticMarkup(createElement(OverviewTab, { report })));
  const head = sheets['ภาพรวม'].findIndex((r) => r[0] === 'ช่องทาง');
  for (const [label, count, share, change] of sheets['ภาพรวม'].slice(head + 1, head + 1 + report.channels.length)) {
    assert.ok(overview.includes(`|${label}|${count}|${share}%|${change}|`), `overview row ${label}`);
  }
  assert.ok(overview.includes(`|รวม|${report.total}|100%|`));

  // By form: every non-empty matrix cell vs the ตามประเภทฟอร์ม sheet.
  const forms = text(renderToStaticMarkup(createElement(FormsTab, { report, listLink: () => null })));
  const mHead = sheets['ตามประเภทฟอร์ม'].findIndex((r) => r[0] === 'ช่องทาง');
  for (const row of sheets['ตามประเภทฟอร์ม'].slice(mHead + 1, mHead + 1 + report.matrix.rows.length)) {
    const cells = REPORT_FORMS.map((f, i) => (row[1 + i * 2] === '–' ? '–' : `${row[1 + i * 2]} · ${row[2 + i * 2]}%`));
    assert.ok(forms.includes(`|${row[0]}|${cells.join('|')}|`), `matrix row ${row[0]}: ${cells.join(' / ')}`);
  }
  for (const f of report.forms) assert.ok(forms.includes(`|${f.label}|${f.count} |รายการ|`), `card ${f.label}`);

  // By course: count and leading channel, every row.
  const courses = text(renderToStaticMarkup(createElement(CoursesTab, {
    report, query: { q: '', page: 1, tab: 'courses' }, href: () => '/x?tab=courses', listLink: () => null,
  })));
  for (const [, name, , count, top, share] of sheets['ตามหลักสูตร'].slice(1, 1 + report.courses.length)) {
    assert.ok(courses.includes(`|${count}|${top} ${share}%|`), `course ${name}`);
  }
  assert.equal(sheets['ตามหลักสูตร'].length, report.courses.length + 3, 'all rows, not one page');
});

test('the workbook stores customer-typed text as text, never as a formula', async () => {
  const report = fixture();
  assert.equal(toCellValue('=1+1'), '=1+1');
  const wb = new ExcelJS.Workbook();
  for (const sheet of exportSheets(report, { exportedAt: 'x' })) {
    const ws = wb.addWorksheet(sheet.name);
    sheet.rows.forEach((row, r) => row.forEach((v, c) => { ws.getCell(r + 1, c + 1).value = toCellValue(v); }));
  }
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(await wb.xlsx.writeBuffer());
  const ws = back.getWorksheet('คำตอบอื่น ๆ');
  assert.equal(ws.getCell(2, 1).value, '=HYPERLINK("x")');
  back.eachSheet((s) => s.eachRow((row) => row.eachCell((cell) => {
    assert.notEqual(cell.type, ExcelJS.ValueType.Formula, `${s.name}!${cell.address}`);
  })));
});

test('exceljs is imported by the export route and nowhere else in src', () => {
  const importers = walkSources('src').filter((s) => /from ['"]exceljs['"]/.test(s.withImports)).map((s) => s.rel);
  assert.deepEqual(importers, ['src/app/api/admin/marketing/referral-sources/export/route.js']);
});

// ── the lists' channel filter ────────────────────────────────────────────

test('the lists filter on referralSource.channel; unknown values filter nothing', () => {
  assert.deepEqual(referralChannelClause('google'), { 'referralSource.channel': 'google' });
  assert.equal(referralChannelClause('any')['referralSource.channel'].$in.length, 8);
  assert.deepEqual(referralChannelClause('nonsense'), {});
  assert.equal(buildRegistrationFilter({ source: 'inhouse', channel: 'line' })['referralSource.channel'], 'line');
  assert.ok(PER_SOURCE_PARAMS.includes('channel'), 'per-source URL state, so in-house reads inhouse.channel');
  for (const rel of ['src/lib/actions/masterclass-registrations.js', 'src/lib/actions/career-path-registrations.js']) {
    assert.match(readSource(rel).code, /Object\.assign\(filter, referralChannelClause\(channel\)\);/, rel);
  }
  for (const rel of [
    'src/app/admin/registrations/_components/RegistrationsClient.jsx',
    'src/app/admin/masterclass/registrations/_components/MasterclassRegistrationsClient.jsx',
    'src/app/admin/career-path-registrations/page.jsx',
  ]) {
    const { code } = readSource(rel);
    assert.match(code, /<ReferralChannelChip channel=\{channel\}/, `${rel}: chip`);
    assert.doesNotMatch(code, /useState\([^)]*channel/, `${rel}: never copied into state`);
  }
});

test('rendered numbers use whole percent (the export rounds the same way)', () => {
  assert.equal(pctLabel(33.5), '34%');
  assert.equal(pctLabel(0), '0%');
});
