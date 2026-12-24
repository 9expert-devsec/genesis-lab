import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LOW_DATA_THRESHOLD,
  bangkokDay,
  buildReport,
  groupOtherAnswers,
  heatBand,
  listDatesAreBangkok,
  registrationListHref,
  searchCourses,
  toSubmissions,
} from '@/lib/marketing/referralReport';

// A fixed range: December 2026 (Bangkok), previous period = Nov 1–30.
const RANGE = { from: '2026-12-01', to: '2026-12-31', firstAnswerDay: '2026-10-01' };
const at = (day, hh = '05') => `${day}T${hh}:00:00Z`; // 12:00 Bangkok on that day
const rs = (channel, extra = {}) => ({ channel, ...extra });

let seq = 0;
const pub = (over = {}) => ({ _id: `p${++seq}`, createdAt: at('2026-12-10'), status: 'pending', courseCode: 'EXL', courseName: 'Excel', referralSource: rs('google'), ...over });

test('a bundle of several legs counts ONCE, as Bundle Promotion, never as Public', () => {
  const legs = ['PBI', 'EXL', 'PY'].map((code, i) =>
    pub({ courseCode: code, courseName: code, status: i === 0 ? 'paid' : 'pending', bundle: { requestId: 'req-1' }, referralSource: rs('friend') }));
  const subs = toSubmissions({ publicDocs: [...legs, pub()] });
  const r = buildReport(subs, RANGE);
  assert.equal(r.total, 2, 'one bundle + one ordinary public');
  assert.equal(r.forms.find((f) => f.key === 'bundle').count, 1);
  assert.equal(r.forms.find((f) => f.key === 'public').count, 1);
  const bundle = subs.find((s) => s.form === 'bundle');
  assert.equal(bundle.status, 'paid', 'the request status (paid wins over pending), not a leg status');
  assert.deepEqual(bundle.courses.map((c) => c.code), ['PBI', 'EXL', 'PY']);
});

test('a superseded payment document is not counted; the newer one is', () => {
  const old = pub({ _id: 'old' });
  const fresh = pub({ _id: 'new', supersedesRegistrationId: 'old' });
  const r = buildReport(toSubmissions({ publicDocs: [old, fresh], supersededIds: ['old'] }), RANGE);
  assert.equal(r.total, 1);
});

test('honeypot-flagged registrations are left out, in every collection', () => {
  const flagged = { abuseFlags: ['honeypot'] };
  const subs = toSubmissions({
    publicDocs: [pub(flagged), pub({ bundle: { requestId: 'b' }, ...flagged }), pub()],
    inhouseDocs: [{ _id: 'i1', createdAt: at('2026-12-02'), status: 'pending', coursesInterested: ['EXL'], referralSource: rs('line'), ...flagged }],
    careerDocs: [{ _id: 'c1', createdAt: at('2026-12-02'), status: 'ลงทะเบียน', referralSource: rs('line'), ...flagged }],
    masterclassDocs: [{ _id: 'm1', createdAt: at('2026-12-02'), status: 'pending', referralSource: rs('line'), ...flagged }],
  });
  assert.equal(subs.length, 1);
});

test('a registration without an answer is not counted — and never shown as ไม่ได้ระบุ', () => {
  const subs = toSubmissions({ publicDocs: [pub({ referralSource: undefined }), pub({ referralSource: rs('carrier-pigeon') }), pub()] });
  const r = buildReport(subs, RANGE);
  assert.equal(r.total, 1);
  assert.ok(!JSON.stringify(r).includes('ไม่ได้ระบุ'));
});

test('days and months are Asia/Bangkok: 30 Nov 17:30 UTC is 1 Dec in Bangkok', () => {
  assert.equal(bangkokDay('2026-11-30T16:59:59Z'), '2026-11-30');
  assert.equal(bangkokDay('2026-11-30T17:30:00Z'), '2026-12-01');
  const r = buildReport(toSubmissions({ publicDocs: [pub({ createdAt: '2026-11-30T17:30:00Z' })] }), { ...RANGE, from: '2026-11-01' });
  assert.deepEqual(r.monthly.months.map((m) => [m.month, m.total]), [['2026-11', 0], ['2026-12', 1]]);
});

test('change from the previous period is in pp; — when that period starts before the first answer', () => {
  const now = Array.from({ length: 12 }, () => pub({ referralSource: rs('google') }));
  const nowOther = Array.from({ length: 8 }, () => pub({ referralSource: rs('line') }));
  // Previous period (Nov): google 5 of 10 = 50%; now google 12 of 20 = 60% → +10 pp.
  const before = [
    ...Array.from({ length: 5 }, () => pub({ createdAt: at('2026-11-15'), referralSource: rs('google') })),
    ...Array.from({ length: 5 }, () => pub({ createdAt: at('2026-11-15'), referralSource: rs('line') })),
  ];
  const subs = toSubmissions({ publicDocs: [...now, ...nowOther, ...before] });
  const r = buildReport(subs, RANGE);
  const g = r.channels.find((c) => c.key === 'google');
  assert.equal(g.count, 12);
  assert.equal(g.change, '+10 pp');
  assert.equal(r.channels.find((c) => c.key === 'line').change, 'ข้อมูลน้อย', `8 < ${LOW_DATA_THRESHOLD}`);

  const early = buildReport(subs, { ...RANGE, firstAnswerDay: '2026-11-10' });
  assert.equal(early.previous.available, false);
  assert.ok(early.channels.every((c) => c.change === '—'));
});

test('fewer than 10 in the range shows ข้อมูลน้อย instead of a change', () => {
  const subs = toSubmissions({ publicDocs: [pub(), pub({ createdAt: at('2026-11-12') })] });
  const r = buildReport(subs, RANGE);
  assert.equal(r.channels.find((c) => c.key === 'google').change, 'ข้อมูลน้อย');
});

test('a zero total gives 0% everywhere — no NaN', () => {
  const r = buildReport([], RANGE);
  assert.equal(r.total, 0);
  const text = JSON.stringify(r);
  assert.ok(!text.includes('NaN') && !text.includes('null,"share"'));
  assert.ok(r.channels.every((c) => c.share === 0));
  assert.ok(r.forms.every((f) => f.leading === null));
});

test('courses: a bundle counts under each of its courses; a career path under each course AND its own row', () => {
  const subs = toSubmissions({
    publicDocs: [
      pub({ courseCode: 'EXL' }),
      pub({ courseCode: 'EXL', bundle: { requestId: 'B1' } }),
      pub({ courseCode: 'PBI', courseName: 'Power BI', bundle: { requestId: 'B1' } }),
    ],
    careerDocs: [{
      _id: 'c1', createdAt: at('2026-12-03'), status: 'สำเร็จ', careerSlug: 'data-analyst', careerName: 'Data Analyst',
      selectedCourses: [{ courseCode: 'EXL', courseName: 'Excel' }, { courseCode: 'PY', courseName: 'Python' }],
      referralSource: rs('friend'),
    }],
    inhouseDocs: [{ _id: 'i1', createdAt: at('2026-12-04'), status: 'quoted', coursesInterested: ['EXL', 'PBI'], referralSource: rs('line') }],
  });
  const r = buildReport(subs, RANGE);
  const row = (code) => r.courses.find((c) => c.code === code);
  assert.equal(r.total, 4, 'public + bundle + career path + in-house');
  assert.equal(row('EXL').count, 4);
  assert.deepEqual(row('EXL').forms, ['public', 'inhouse', 'career_path', 'bundle']);
  assert.equal(row('PBI').count, 2);
  assert.equal(row('PY').count, 1);
  assert.equal(row('career-path:data-analyst').count, 1);
  assert.equal(row('career-path:data-analyst').name, 'Data Analyst');
  const sum = r.courses.reduce((a, c) => a + c.count, 0);
  assert.ok(sum > r.total, 'the course table sums to more than the registrations — the footnote says so');
  assert.equal(searchCourses(r.courses, 'power').length, 1);
  assert.equal(searchCourses(r.courses, 'py').length, 1, 'by code');
});

test('"อื่น ๆ" answers group after trim, space-collapse and case only; the callout starts at 3', () => {
  const groups = groupOtherAnswers(['YouTube', ' youtube ', 'You  Tube', 'YOUTUBE', 'Youtub']);
  assert.deepEqual(groups[0], { key: 'youtube', label: 'YouTube', count: 3 }, 'a tie between spellings keeps the first seen');
  assert.equal(groups.length, 3);
  assert.equal(groups.find((g) => g.key === 'youtube').count, 3);
  assert.equal(groups.find((g) => g.key === 'you tube').count, 1, 'no fuzzy matching');
  const subs = toSubmissions({ publicDocs: ['YouTube', 'youtube', ' YouTube', 'Radio'].map((t) => pub({ referralSource: rs('other', { otherText: t }) })) });
  const r = buildReport(subs, RANGE);
  assert.equal(r.others.suggestion.count, 3);
  const two = buildReport(subs.slice(1), RANGE);
  assert.equal(two.others.suggestion, null);
});

test('past-customer types are counted under their three keys', () => {
  const subs = toSubmissions({ publicDocs: [
    pub({ referralSource: rs('past_customer', { pastCustomerType: 'self' }) }),
    pub({ referralSource: rs('past_customer', { pastCustomerType: 'self' }) }),
    pub({ referralSource: rs('past_customer', { pastCustomerType: 'current_company' }) }),
  ] });
  const r = buildReport(subs, RANGE);
  assert.deepEqual(r.pastCustomer.map((t) => [t.key, t.count]), [['self', 2], ['former_company', 0], ['current_company', 1]]);
});

test('status filter: one vocabulary over four collections', () => {
  const subs = toSubmissions({
    publicDocs: [pub({ status: 'confirmed' })],
    inhouseDocs: [{ _id: 'i', createdAt: at('2026-12-04'), status: 'quoted', referralSource: rs('line') }],
    careerDocs: [{ _id: 'c', createdAt: at('2026-12-04'), status: 'รอเพิ่มข้อมูลผู้เรียน', referralSource: rs('line') }],
    masterclassDocs: [{ _id: 'm', createdAt: at('2026-12-04'), status: 'paid', referralSource: rs('line') }],
  });
  assert.equal(buildReport(subs, { ...RANGE, status: 'quoted' }).total, 3);
  assert.equal(buildReport(subs, { ...RANGE, status: 'paid' }).total, 1);
});

test('heat bands are by share within the form: 1–9, 10–19, 20–34, 35+', () => {
  assert.deepEqual([[0, 0], [1, 9.4], [1, 10], [1, 19], [1, 20], [1, 34.4], [1, 35]].map(([c, p]) => heatBand(c, p)), [0, 1, 2, 2, 3, 3, 4]);
});

test('list links: only In-house, only when the list reads Bangkok days, and never for a status it lacks', () => {
  const base = { form: 'inhouse', channel: 'google', from: '2026-12-01', to: '2026-12-31', bangkokDates: true };
  const h = registrationListHref({ ...base, status: 'quoted' });
  const u = new URL(h, 'http://x');
  assert.equal(u.pathname, '/admin/registrations');
  assert.equal(u.searchParams.get('source'), 'inhouse');
  assert.equal(u.searchParams.get('inhouse.channel'), 'google');
  assert.equal(u.searchParams.get('inhouse.from'), '2026-12-01');
  assert.equal(u.searchParams.get('inhouse.status'), 'quoted');
  assert.equal(registrationListHref({ ...base, status: 'paid' }), null, 'in-house has no paid');
  assert.equal(registrationListHref({ ...base, bangkokDates: false }), null);
  for (const form of ['public', 'bundle', 'career_path', 'masterclass']) {
    assert.equal(registrationListHref({ ...base, form }), null, form);
  }
  assert.equal(listDatesAreBangkok(() => -420), true);
  assert.equal(listDatesAreBangkok(() => 0), false, 'a UTC server');
});
