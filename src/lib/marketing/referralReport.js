/**
 * /admin/marketing/referral-sources — "ช่องทางที่ลูกค้ารู้จัก 9Expert". THE PURE HALF.
 *
 * Every number on the page AND in the Excel export comes out of this file. The
 * query layer (./referralQueries.js) only reads projected documents; the page
 * and the export route only render what `buildReport` returns. A rule written
 * anywhere else would be a second opinion, and the export would stop agreeing
 * with the screen.
 *
 * ── WHAT COUNTS AS ONE ──────────────────────────────────────────────────────
 *   · ONE SUBMISSION COUNTS ONCE, whatever its number of attendees.
 *   · A BUNDLE is several `register_public` legs sharing `bundle.requestId`: it
 *     counts once, as `bundle`, never also as `public`. Its status is the
 *     request status (lib/registrations/requestStatus.js `requestStatusOf`).
 *   · A SUPERSEDED public document (a newer one names it in
 *     `supersedesRegistrationId` — the customer switched payment method) is
 *     not counted; the newer one is.
 *   · HONEYPOT-flagged documents (`abuseFlags` holds 'honeypot') are not counted.
 *   · A document WITHOUT a usable `referralSource` is not counted. It was made
 *     before the question existed, or from a page opened before the deploy.
 *     It is never shown as ไม่ได้ระบุ: it is simply outside the report.
 *   · Days and months are ASIA/BANGKOK, from `createdAt`.
 *
 * ── PERCENTAGES ─────────────────────────────────────────────────────────────
 * Of the counted total of the set being described. A zero total gives 0, never
 * NaN. Raw (unrounded) shares are kept; rounding happens at display.
 */
import {
  PAST_CUSTOMER_TYPES,
  REFERRAL_CHANNELS,
  REFERRAL_OTHER,
  REFERRAL_PAST_CUSTOMER,
} from '@/lib/registration/referralSource';
import { requestStatusOf } from '@/lib/registrations/requestStatus';
import { addDays, daySpan } from '@/lib/admin/dateRange';

// ── Vocabulary ──────────────────────────────────────────────────────────────

export const REPORT_PATH = '/admin/marketing/referral-sources';
export const EXPORT_PATH = '/api/admin/marketing/referral-sources/export';
export const REPORT_PAGE_KEY = 'referral_sources';

export const REPORT_TITLE = 'ช่องทางที่ลูกค้ารู้จัก 9Expert';
export const REPORT_FOOTNOTE =
  'นับ 1 ครั้งต่อการลงทะเบียน ไม่นับตามจำนวนผู้เข้าอบรม · นับเฉพาะการลงทะเบียนหลังเปิดใช้ช่องนี้ · ' +
  'เทียบช่วงก่อน = สัดส่วนที่เปลี่ยนไปจากช่วงก่อนหน้าที่ยาวเท่ากัน (pp) แสดงเฉพาะช่องทางที่มีอย่างน้อย 10 รายการ';
export const COURSE_FOOTNOTE =
  'มุมมองนี้: Bundle และ Career Path ที่มีหลายหลักสูตร นับให้ทุกหลักสูตรในชุด ผลรวมของตารางนี้จึงมากกว่ายอดการลงทะเบียน';

/** The five form types, in the report's column order. */
export const REPORT_FORMS = Object.freeze([
  Object.freeze({ key: 'public', label: 'Public' }),
  Object.freeze({ key: 'inhouse', label: 'In-house' }),
  Object.freeze({ key: 'career_path', label: 'Career Path' }),
  Object.freeze({ key: 'masterclass', label: 'Masterclass' }),
  Object.freeze({ key: 'bundle', label: 'Bundle Promotion' }),
]);
const FORM_KEYS = REPORT_FORMS.map((f) => f.key);
/** Short badge text, for the course table. */
export const FORM_BADGE_LABELS = Object.freeze({
  public: 'Public', inhouse: 'In-house', career_path: 'Career Path', masterclass: 'Masterclass', bundle: 'Bundle',
});

/** One status vocabulary for four collections. */
export const REPORT_STATUSES = Object.freeze([
  Object.freeze({ key: 'pending', label: 'รอดำเนินการ' }),
  Object.freeze({ key: 'quoted', label: 'ส่งใบเสนอราคาแล้ว' }),
  Object.freeze({ key: 'paid', label: 'ชำระแล้ว / สำเร็จ' }),
  Object.freeze({ key: 'cancelled', label: 'ยกเลิก' }),
]);
const STATUS_KEYS = REPORT_STATUSES.map((s) => s.key);

/**
 * Stored status → report bucket, per collection. Every enum value of every
 * model is listed: test/pure/referralReport pins that against the four
 * schemas, so a status added to a model fails the suite until it is mapped
 * here. In-house has no `paid` — it is settled off platform.
 */
export const STATUS_MAP = Object.freeze({
  public: Object.freeze({ pending: 'pending', confirmed: 'quoted', paid: 'paid', cancelled: 'cancelled' }),
  masterclass: Object.freeze({ pending: 'pending', confirmed: 'quoted', paid: 'paid', cancelled: 'cancelled' }),
  inhouse: Object.freeze({ pending: 'pending', quoted: 'quoted', cancelled: 'cancelled' }),
  career_path: Object.freeze({
    'ลงทะเบียน': 'pending',
    'มีรอบถูกยกเลิก': 'pending',
    'ออกใบเสนอราคาแล้ว': 'quoted',
    'รอเพิ่มข้อมูลผู้เรียน': 'quoted',
    'สำเร็จ': 'paid',
    'ยกเลิก': 'cancelled',
    'ใบเสนอราคาหมดอายุ': 'cancelled',
  }),
});

/** The report bucket for a stored status, or null when unknown. */
export function statusBucket(collection, value) {
  const table = STATUS_MAP[collection === 'bundle' ? 'public' : collection];
  return table?.[String(value ?? '').trim()] ?? null;
}

const CHANNEL_KEYS = REFERRAL_CHANNELS.map((c) => c.key);
const CHANNEL_LABEL = new Map(REFERRAL_CHANNELS.map((c) => [c.key, c.label]));
export const channelLabel = (key) => CHANNEL_LABEL.get(key) ?? key;

/** "ข้อมูลน้อย" below this many in the selected range. */
export const LOW_DATA_THRESHOLD = 10;
/** A typed "อื่น ๆ" answer seen this often is suggested as an option. */
export const SUGGEST_OPTION_AT = 3;
export const COURSE_PAGE_SIZE = 20;
export const OTHER_TOP = 3;
export const OTHER_CHANNELS_LABEL = 'ช่องทางอื่น';

/**
 * The course table's bar segments. `other` folds TikTok, อีเวนต์ and อื่น ๆ;
 * เคยใช้บริการ is its own segment.
 */
export const COURSE_SEGMENTS = Object.freeze([
  Object.freeze({ key: 'facebook_instagram', label: 'Facebook / IG', channels: ['facebook_instagram'] }),
  Object.freeze({ key: 'google', label: 'Google', channels: ['google'] }),
  Object.freeze({ key: 'friend', label: 'เพื่อนแนะนำ', channels: ['friend'] }),
  Object.freeze({ key: 'line', label: 'LINE', channels: ['line'] }),
  Object.freeze({ key: 'past_customer', label: 'เคยใช้บริการ', channels: ['past_customer'] }),
  Object.freeze({ key: 'other', label: 'อื่น ๆ (TikTok, อีเวนต์, อื่น ๆ)', channels: ['tiktok', 'event', 'other'] }),
]);
const SEGMENT_OF = new Map(COURSE_SEGMENTS.flatMap((s) => s.channels.map((c) => [c, s.key])));

/** Heat band of a share (percent, 0–100) within one form. 0 for none. */
export function heatBand(count, sharePct) {
  if (!count) return 0;
  const p = Math.round(sharePct);
  if (p >= 35) return 4;
  if (p >= 20) return 3;
  if (p >= 10) return 2;
  return 1;
}
export const HEAT_BANDS = Object.freeze([
  Object.freeze({ band: 1, label: '1–9%' }),
  Object.freeze({ band: 2, label: '10–19%' }),
  Object.freeze({ band: 3, label: '20–34%' }),
  Object.freeze({ band: 4, label: '35%+' }),
]);

// ── Small helpers ───────────────────────────────────────────────────────────

const BKK_OFFSET_MS = 7 * 60 * 60 * 1000;

/** `YYYY-MM-DD` in Asia/Bangkok for a Date/ISO string, or null. */
export function bangkokDay(value) {
  const ms = value instanceof Date ? value.getTime() : Date.parse(String(value ?? ''));
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + BKK_OFFSET_MS).toISOString().slice(0, 10);
}

/** a/b×100, 0 when b is 0 — never NaN. */
export function sharePct(a, b) {
  return b > 0 ? (a / b) * 100 : 0;
}

/** "34%" — rounded at display only. */
export const pctLabel = (p) => `${Math.round(p)}%`;

const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
/** "2026-07" → "ก.ค. 69". */
export function monthLabel(ym) {
  const [y, m] = String(ym).split('-').map(Number);
  return `${THAI_MONTHS[m - 1] ?? '?'} ${String((y + 543) % 100).padStart(2, '0')}`;
}
/** "2026-07-01" → "1 ก.ค. 2569". */
export function thaiDate(day) {
  const [y, m, d] = String(day ?? '').split('-').map(Number);
  if (!y || !m || !d) return '—';
  return `${d} ${THAI_MONTHS[m - 1]} ${y + 543}`;
}

/** Every `YYYY-MM` from the month of `from` to the month of `to`. */
export function eachMonth(from, to) {
  const out = [];
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  const end = to.slice(0, 7);
  for (let i = 0; i < 400; i += 1) {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    out.push(ym);
    if (ym >= end) break;
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

/** The answer if it is usable, else null. Keys only; unknown keys are not an answer. */
function usableAnswer(rs) {
  const channel = String(rs?.channel ?? '').trim();
  if (!CHANNEL_KEYS.includes(channel)) return null;
  return {
    channel,
    otherText: channel === REFERRAL_OTHER ? String(rs?.otherText ?? '').trim() : '',
    pastCustomerType: channel === REFERRAL_PAST_CUSTOMER ? String(rs?.pastCustomerType ?? '').trim() : '',
  };
}

const isHoneypot = (doc) => Array.isArray(doc?.abuseFlags) && doc.abuseFlags.includes('honeypot');
const cleanCode = (v) => String(v ?? '').trim();

// ── Documents → submissions ─────────────────────────────────────────────────

/**
 * Projected documents from the four collections → one submission per counted
 * registration. Applies every exclusion rule; nothing downstream filters again.
 *
 * @param {object} input
 * @param {object[]} input.publicDocs       register_public (bundle legs included)
 * @param {object[]} input.inhouseDocs      register_inhouse
 * @param {object[]} input.careerDocs       career_path_registrations
 * @param {object[]} input.masterclassDocs  masterclass_registrations
 * @param {Iterable<string>} input.supersededIds public ids some newer document replaces
 * @param {Record<string,{code?:string,title?:string}>} [input.masterclassCourses] course_id → course
 * @param {Record<string,string>} [input.courseNames] lowercased code → name (catalogue)
 * @returns {Array<{id:string, form:string, day:string, month:string, status:string|null,
 *                  channel:string, otherText:string, pastCustomerType:string,
 *                  courses:Array<{code:string,name:string}>, ownRow?:{code:string,name:string}}>}
 */
export function toSubmissions({
  publicDocs = [], inhouseDocs = [], careerDocs = [], masterclassDocs = [],
  supersededIds = [], masterclassCourses = {}, courseNames = {},
} = {}) {
  const superseded = new Set([...supersededIds].map(String));
  const out = [];
  const nameFor = (code, given) => cleanCode(given) || courseNames?.[code.toLowerCase()] || code;

  const push = (sub) => {
    const day = bangkokDay(sub.createdAt);
    if (!day) return;
    out.push({ ...sub, day, month: day.slice(0, 7), createdAt: undefined });
  };

  // Public and bundle — bundles are grouped first, superseded legs dropped first.
  const bundles = new Map();
  for (const doc of publicDocs) {
    const id = String(doc?._id ?? '');
    if (!id || superseded.has(id)) continue;
    const requestId = cleanCode(doc?.bundle?.requestId);
    if (requestId) {
      if (!bundles.has(requestId)) bundles.set(requestId, []);
      bundles.get(requestId).push(doc);
      continue;
    }
    if (isHoneypot(doc)) continue;
    const answer = usableAnswer(doc.referralSource);
    if (!answer) continue;
    const code = cleanCode(doc.courseCode) || cleanCode(doc.courseId);
    push({
      id, form: 'public', createdAt: doc.createdAt, status: statusBucket('public', doc.status), ...answer,
      courses: code ? [{ code, name: nameFor(code, doc.courseName) }] : [],
    });
  }
  for (const [requestId, legs] of bundles) {
    if (legs.some(isHoneypot)) continue;
    const answer = legs.map((l) => usableAnswer(l.referralSource)).find(Boolean);
    if (!answer) continue;
    const first = legs.reduce((a, b) => (Date.parse(a.createdAt) <= Date.parse(b.createdAt) ? a : b));
    const codes = new Map();
    for (const leg of legs) {
      const code = cleanCode(leg.courseCode) || cleanCode(leg.courseId);
      if (code && !codes.has(code)) codes.set(code, nameFor(code, leg.courseName));
    }
    push({
      id: `bundle:${requestId}`, form: 'bundle', createdAt: first.createdAt,
      status: statusBucket('public', requestStatusOf(legs.map((l) => l.status)).status), ...answer,
      courses: [...codes].map(([code, name]) => ({ code, name })),
    });
  }

  for (const doc of inhouseDocs) {
    if (isHoneypot(doc)) continue;
    const answer = usableAnswer(doc.referralSource);
    if (!answer) continue;
    const codes = [...new Set((Array.isArray(doc.coursesInterested) ? doc.coursesInterested : []).map(cleanCode).filter(Boolean))];
    push({
      id: String(doc._id), form: 'inhouse', createdAt: doc.createdAt, status: statusBucket('inhouse', doc.status), ...answer,
      courses: codes.map((code) => ({ code, name: nameFor(code, '') })),
    });
  }

  for (const doc of careerDocs) {
    if (isHoneypot(doc)) continue;
    const answer = usableAnswer(doc.referralSource);
    if (!answer) continue;
    const codes = new Map();
    for (const c of Array.isArray(doc.selectedCourses) ? doc.selectedCourses : []) {
      const code = cleanCode(c?.courseCode);
      if (code && !codes.has(code)) codes.set(code, nameFor(code, c?.courseName));
    }
    const slug = cleanCode(doc.careerSlug) || cleanCode(doc.careerPathId);
    push({
      id: String(doc._id), form: 'career_path', createdAt: doc.createdAt, status: statusBucket('career_path', doc.status), ...answer,
      courses: [...codes].map(([code, name]) => ({ code, name })),
      ownRow: slug ? { code: `career-path:${slug}`, name: cleanCode(doc.careerName) || slug } : undefined,
    });
  }

  for (const doc of masterclassDocs) {
    if (isHoneypot(doc)) continue;
    const answer = usableAnswer(doc.referralSource);
    if (!answer) continue;
    const courseId = String(doc.course_id ?? '');
    const course = masterclassCourses?.[courseId] ?? {};
    // Joined on the course code. A masterclass course with no code set has
    // nothing to join on, so it keys on its own id and stands alone.
    const code = cleanCode(course.code) || (courseId ? `masterclass:${courseId}` : '');
    push({
      id: String(doc._id), form: 'masterclass', createdAt: doc.createdAt, status: statusBucket('masterclass', doc.status), ...answer,
      courses: code ? [{ code, name: cleanCode(course.title) || cleanCode(doc.course_title) || nameFor(code, '') }] : [],
    });
  }

  return out;
}

// ── Query (URL) ─────────────────────────────────────────────────────────────

export const REPORT_TABS = Object.freeze([
  Object.freeze({ key: 'overview', label: 'ภาพรวม' }),
  Object.freeze({ key: 'forms', label: 'ตามประเภทฟอร์ม' }),
  Object.freeze({ key: 'courses', label: 'ตามหลักสูตร' }),
]);

const first = (v) => (Array.isArray(v) ? v[0] : v);

/** The report's own URL params (the date range is lib/admin/dateRange's). */
export function parseReportQuery(sp) {
  const tab = String(first(sp?.tab) ?? '');
  const form = String(first(sp?.form) ?? '');
  const status = String(first(sp?.status) ?? '');
  const page = Math.max(1, parseInt(String(first(sp?.page) ?? '1'), 10) || 1);
  return {
    tab: REPORT_TABS.some((t) => t.key === tab) ? tab : 'overview',
    form: FORM_KEYS.includes(form) ? form : 'all',
    status: STATUS_KEYS.includes(status) ? status : 'all',
    q: String(first(sp?.q) ?? '').trim().slice(0, 100),
    page,
  };
}

/**
 * A report URL from a state and a patch. Defaults are left out so the address
 * stays readable: tab overview, form/status all, range 90 (the default preset).
 */
export function reportHref(state, patch = {}, path = REPORT_PATH) {
  const s = { ...state, ...patch };
  const p = new URLSearchParams();
  if (s.tab && s.tab !== 'overview') p.set('tab', s.tab);
  if (s.from && s.to) { p.set('from', s.from); p.set('to', s.to); }
  else if (s.range && s.range !== 90) p.set('range', String(s.range));
  if (s.form && s.form !== 'all') p.set('form', s.form);
  if (s.status && s.status !== 'all') p.set('status', s.status);
  if (s.q) p.set('q', s.q);
  if (s.page && s.page > 1) p.set('page', String(s.page));
  // Opens the custom-date inputs; never carried by `state`, only by that link.
  if (s.custom) p.set('custom', '1');
  const qs = p.toString();
  return qs ? `${path}?${qs}` : path;
}

// ── The report ──────────────────────────────────────────────────────────────

/** The equal-length period immediately before [from, to]. */
export function previousPeriod({ from, to }) {
  const len = daySpan(from, to);
  return { from: addDays(from, -len), to: addDays(from, -1) };
}

const inRange = (s, from, to) => s.day >= from && s.day <= to;

function countChannels(subs) {
  const counts = Object.fromEntries(CHANNEL_KEYS.map((k) => [k, 0]));
  for (const s of subs) counts[s.channel] += 1;
  return counts;
}

const byCountThenOrder = (counts) => (a, b) =>
  counts[b] - counts[a] || CHANNEL_KEYS.indexOf(a) - CHANNEL_KEYS.indexOf(b);

/** Normalised grouping key for a typed answer: trim, collapse spaces, ignore case. */
export function otherAnswerKey(text) {
  return String(text ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Typed "อื่น ๆ" answers, grouped exactly (no fuzzy matching), most first. */
export function groupOtherAnswers(texts) {
  const groups = new Map();
  for (const raw of texts) {
    const key = otherAnswerKey(raw);
    if (!key) continue;
    const shown = String(raw).trim().replace(/\s+/g, ' ');
    if (!groups.has(key)) groups.set(key, { key, count: 0, variants: new Map() });
    const g = groups.get(key);
    g.count += 1;
    g.variants.set(shown, (g.variants.get(shown) ?? 0) + 1);
  }
  return [...groups.values()]
    .map((g) => {
      // The most-typed spelling labels the group; the first seen breaks a tie.
      let label = '';
      let best = 0;
      for (const [v, n] of g.variants) if (n > best) { label = v; best = n; }
      return { key: g.key, label, count: g.count };
    })
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'th'));
}

/**
 * The change in share, in percentage points, as shown:
 *   '—'          no usable previous period (it starts before the first answer,
 *                or held nothing)
 *   'ข้อมูลน้อย'  fewer than LOW_DATA_THRESHOLD in the selected range
 *   '+2 pp' / '−2 pp' / '0 pp'
 */
export function changeLabel({ count, share, prevShare, previousAvailable }) {
  if (!previousAvailable) return '—';
  if (count < LOW_DATA_THRESHOLD) return 'ข้อมูลน้อย';
  const pp = Math.round(share - prevShare);
  if (pp === 0) return '0 pp';
  return `${pp > 0 ? '+' : '−'}${Math.abs(pp)} pp`;
}

function topChannel(counts, total) {
  const key = Object.keys(counts).sort(byCountThenOrder(counts))[0];
  if (!key || !counts[key]) return null;
  return { key, label: channelLabel(key), count: counts[key], share: sharePct(counts[key], total) };
}

/**
 * Everything the page and the export show, from the counted submissions.
 *
 * @param {ReturnType<typeof toSubmissions>} submissions  covering at least the
 *        selected range and the previous period
 * @param {object} opts
 * @param {string} opts.from  Bangkok day, inclusive
 * @param {string} opts.to    Bangkok day, inclusive
 * @param {string} [opts.form]    'all' or a REPORT_FORMS key
 * @param {string} [opts.status]  'all' or a REPORT_STATUSES key
 * @param {string|null} opts.firstAnswerDay  the earliest Bangkok day any
 *        registration carries an answer; null when none ever has
 */
export function buildReport(submissions, { from, to, form = 'all', status = 'all', firstAnswerDay = null }) {
  const scoped = (submissions ?? []).filter(
    (s) => (form === 'all' || s.form === form) && (status === 'all' || s.status === status)
  );
  const current = scoped.filter((s) => inRange(s, from, to));
  const prev = previousPeriod({ from, to });
  const previousRows = scoped.filter((s) => inRange(s, prev.from, prev.to));
  const total = current.length;
  const prevTotal = previousRows.length;
  const previousAvailable = Boolean(firstAnswerDay) && prev.from >= firstAnswerDay && prevTotal > 0;

  const counts = countChannels(current);
  const prevCounts = countChannels(previousRows);
  const order = [...CHANNEL_KEYS].sort(byCountThenOrder(counts));

  const channels = order.map((key) => {
    const share = sharePct(counts[key], total);
    const prevShare = sharePct(prevCounts[key], prevTotal);
    return {
      key, label: channelLabel(key), count: counts[key], share, prevShare,
      change: changeLabel({ count: counts[key], share, prevShare, previousAvailable }),
    };
  });

  // Monthly trend: the top two channels of the selected range, the rest folded.
  const topTwo = order.filter((k) => counts[k] > 0).slice(0, 2);
  const seriesKeys = [...topTwo, 'rest'];
  const months = eachMonth(from, to).map((month) => {
    const rows = current.filter((s) => s.month === month);
    const segs = Object.fromEntries(seriesKeys.map((k) => [k, 0]));
    for (const s of rows) segs[topTwo.includes(s.channel) ? s.channel : 'rest'] += 1;
    return { month, label: monthLabel(month), total: rows.length, segments: seriesKeys.map((k) => ({ key: k, count: segs[k] })) };
  });
  const monthly = {
    series: seriesKeys.map((k) => ({ key: k, label: k === 'rest' ? OTHER_CHANNELS_LABEL : channelLabel(k) })),
    months,
  };

  const otherGroups = groupOtherAnswers(current.filter((s) => s.channel === REFERRAL_OTHER).map((s) => s.otherText));
  const others = {
    groups: otherGroups,
    top: otherGroups.slice(0, OTHER_TOP),
    suggestion: otherGroups[0] && otherGroups[0].count >= SUGGEST_OPTION_AT ? otherGroups[0] : null,
  };

  const pastRows = current.filter((s) => s.channel === REFERRAL_PAST_CUSTOMER);
  const pastCustomer = PAST_CUSTOMER_TYPES.map((t) => ({
    key: t.key, label: t.label, count: pastRows.filter((s) => s.pastCustomerType === t.key).length,
  }));

  // By form.
  const formCounts = Object.fromEntries(FORM_KEYS.map((f) => [f, countChannels(current.filter((s) => s.form === f))]));
  const formTotals = Object.fromEntries(FORM_KEYS.map((f) => [f, current.filter((s) => s.form === f).length]));
  const forms = REPORT_FORMS.map((f) => ({
    key: f.key, label: f.label, count: formTotals[f.key], leading: topChannel(formCounts[f.key], formTotals[f.key]),
  }));
  const formTop = Object.fromEntries(forms.map((f) => [f.key, f.leading?.key ?? null]));
  const matrix = {
    rows: order.map((key) => ({
      key, label: channelLabel(key),
      cells: Object.fromEntries(FORM_KEYS.map((f) => {
        const count = formCounts[f][key];
        const share = sharePct(count, formTotals[f]);
        return [f, { count, share, band: heatBand(count, share), top: count > 0 && formTop[f] === key }];
      })),
    })),
    totals: formTotals,
  };

  // By course: once under each course in a submission, plus a career path's own row.
  const courseMap = new Map();
  const addTo = (code, name, s) => {
    if (!courseMap.has(code)) {
      courseMap.set(code, { code, name, forms: new Set(), count: 0, counts: Object.fromEntries(CHANNEL_KEYS.map((k) => [k, 0])) });
    }
    const row = courseMap.get(code);
    if ((!row.name || row.name === code) && name) row.name = name;
    row.forms.add(s.form);
    row.count += 1;
    row.counts[s.channel] += 1;
  };
  for (const s of current) {
    for (const c of s.courses) addTo(c.code, c.name, s);
    if (s.ownRow) addTo(s.ownRow.code, s.ownRow.name, s);
  }
  const courses = [...courseMap.values()]
    .map((r) => ({
      code: r.code,
      name: r.name || r.code,
      isCareerPathRow: r.code.startsWith('career-path:'),
      forms: FORM_KEYS.filter((f) => r.forms.has(f)),
      count: r.count,
      top: topChannel(r.counts, r.count),
      segments: COURSE_SEGMENTS.map((seg) => {
        const n = seg.channels.reduce((acc, ch) => acc + r.counts[ch], 0);
        return { key: seg.key, label: seg.label, count: n, share: sharePct(n, r.count) };
      }),
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'th'));

  return {
    range: { from, to, days: daySpan(from, to) },
    previous: { ...prev, available: previousAvailable, total: prevTotal },
    filters: { form, status },
    total,
    hasAnyAnswer: Boolean(firstAnswerDay),
    channels,
    monthly,
    others,
    pastCustomer,
    forms,
    matrix,
    courses,
  };
}

/** Course rows matching a search on name or code (case-insensitive substring). */
export function searchCourses(courses, q) {
  const term = String(q ?? '').trim().toLowerCase();
  if (!term) return courses;
  return courses.filter((c) => c.name.toLowerCase().includes(term) || (!c.isCareerPathRow && c.code.toLowerCase().includes(term)));
}

/** One page of rows. */
export function paginate(rows, page, size = COURSE_PAGE_SIZE) {
  const total = rows.length;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const p = Math.min(Math.max(1, page), pageCount);
  const start = (p - 1) * size;
  return { rows: rows.slice(start, start + size), page: p, pageCount, total, a: total ? start + 1 : 0, b: Math.min(total, start + size) };
}

// ── Links to the registration lists ─────────────────────────────────────────

/**
 * Do the Public/In-house list's date bounds fall on Bangkok midnight?
 *
 * That list (lib/registrations/listFilter `parseDateInput`) builds its window
 * at the SERVER'S local midnight. The report counts Bangkok days. The two agree
 * only when the server runs at UTC+7 — so a link carrying dates is exact only
 * then, and otherwise is not offered. Asia/Bangkok has no daylight saving, so
 * two probes settle it.
 */
export function listDatesAreBangkok(offsetAt = (y, m) => new Date(y, m, 1).getTimezoneOffset()) {
  return offsetAt(2026, 0) === -420 && offsetAt(2026, 6) === -420;
}

/** Report status bucket → the in-house list's own status value. */
const INHOUSE_LIST_STATUS = Object.freeze({ pending: 'pending', quoted: 'quoted', cancelled: 'cancelled' });

/**
 * The registration list that shows EXACTLY the rows a report number counts, or
 * null when no list can.
 *
 * Only the In-house list can today, and only when its dates are Bangkok days:
 *   · Public and Bundle share one list with no way to tell them apart, and its
 *     status filter matches a bundle's LEGS, not the request status;
 *   · the Masterclass list has no date filter;
 *   · the Career Path list has no date or status filter.
 * A link to any of those would open a list showing a different number.
 *
 * `channel` is a channel key, or 'any' for "answered at all" (the course table).
 */
export function registrationListHref({ form, channel, course = '', from, to, status = 'all', bangkokDates }) {
  if (form !== 'inhouse' || !bangkokDates) return null;
  const listStatus = status === 'all' ? '' : INHOUSE_LIST_STATUS[status];
  if (listStatus === undefined) return null;
  const p = new URLSearchParams({ source: 'inhouse' });
  if (listStatus) p.set('inhouse.status', listStatus);
  p.set('inhouse.from', from);
  p.set('inhouse.to', to);
  if (course) p.set('inhouse.course', course);
  p.set('inhouse.channel', channel);
  return `/admin/registrations?${p.toString()}`;
}

/** The page key that gates each form's list. */
export const LIST_PAGE_KEYS = Object.freeze({
  public: 'registrations', bundle: 'registrations', inhouse: 'registrations',
  career_path: 'career_path_registrations', masterclass: 'mc_registrations',
});
