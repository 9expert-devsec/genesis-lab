import 'server-only';
import { dbConnect } from '@/lib/db/connect';
import RegisterPublic from '@/models/RegisterPublic';
import RegisterInhouse from '@/models/RegisterInhouse';
import CareerPathRegistration from '@/models/CareerPathRegistration';
import MasterclassRegistration from '@/models/MasterclassRegistration';
import MasterclassCourse from '@/models/MasterclassCourse';
import { buildCourseNameMap } from '@/lib/api/courseNameMap';
import { addDays } from '@/lib/admin/dateRange';
import { bangkokDay, buildReport, previousPeriod, toSubmissions } from '@/lib/marketing/referralReport';

/**
 * /admin/marketing/referral-sources — THE READS. READ-ONLY: find / distinct
 * only, nothing is written. Every count is decided in the pure
 * ./referralReport.js; this file only fetches what it needs.
 *
 * ── PROJECTIONS: NO CUSTOMER NAME, EMAIL OR PHONE ───────────────────────────
 * Each find selects the fields the counting rules read and nothing else. The
 * only customer-typed text that leaves the database is `referralSource
 * .otherText` (the "อื่น ๆ" answer), which the report exists to show.
 *
 * ── INDEXES: NONE ADDED ─────────────────────────────────────────────────────
 * Every range read is a `createdAt` window, which all four collections already
 * index (`{createdAt:-1, …}`). `referralSource` is tested on the documents the
 * window returns. The two whole-collection reads — the superseded ids and the
 * earliest answer — run over collections of hundreds of documents today.
 */

const PUBLIC_FIELDS = '_id createdAt status courseCode courseId courseName bundle.requestId referralSource abuseFlags';
const INHOUSE_FIELDS = '_id createdAt status coursesInterested referralSource abuseFlags';
const CAREER_FIELDS = '_id createdAt status careerPathId careerSlug careerName selectedCourses.courseCode selectedCourses.courseName referralSource abuseFlags';
const MASTERCLASS_FIELDS = '_id createdAt status course_id course_title referralSource abuseFlags';

const HAS_ANSWER = { 'referralSource.channel': { $exists: true } };

/** [from 00:00, the day after `to` 00:00) in Asia/Bangkok, as Dates. */
export function bangkokWindow(from, to) {
  return {
    $gte: new Date(`${from}T00:00:00+07:00`),
    $lt: new Date(`${addDays(to, 1)}T00:00:00+07:00`),
  };
}

/** The earliest Bangkok day any registration carries an answer, or null. */
async function firstAnswerDay() {
  const firsts = await Promise.all(
    [RegisterPublic, RegisterInhouse, CareerPathRegistration, MasterclassRegistration].map((M) =>
      M.findOne(HAS_ANSWER).sort({ createdAt: 1 }).select('createdAt').lean()
    )
  );
  const days = firsts.map((d) => (d ? bangkokDay(d.createdAt) : null)).filter(Boolean).sort();
  return days[0] ?? null;
}

/**
 * The counted submissions from `from` (inclusive) to `to` (inclusive), plus
 * the earliest answer day — everything `buildReport` needs.
 */
export async function loadReferralSubmissions({ from, to }) {
  await dbConnect();
  const createdAt = bangkokWindow(from, to);
  const match = { createdAt, ...HAS_ANSWER };

  const [publicDocs, inhouseDocs, careerDocs, masterclassDocs, supersededIds, first] = await Promise.all([
    // Bundle legs are fetched by the same window: the legs of one request are
    // written in one transaction, milliseconds apart.
    RegisterPublic.find(match).select(PUBLIC_FIELDS).lean(),
    RegisterInhouse.find(match).select(INHOUSE_FIELDS).lean(),
    CareerPathRegistration.find(match).select(CAREER_FIELDS).lean(),
    MasterclassRegistration.find(match).select(MASTERCLASS_FIELDS).lean(),
    RegisterPublic.distinct('supersedesRegistrationId', { supersedesRegistrationId: { $nin: [null, ''] } }),
    firstAnswerDay(),
  ]);

  const mcIds = [...new Set(masterclassDocs.map((d) => String(d.course_id ?? '')).filter(Boolean))];
  const needCatalogue = inhouseDocs.length > 0;
  const [mcCourses, courseNames] = await Promise.all([
    mcIds.length ? MasterclassCourse.find({ _id: { $in: mcIds } }).select('_id course_code title_th').lean() : [],
    // In-house stores course CODES only; the catalogue names them. A failure
    // degrades every name to its code (buildCourseNameMap never throws).
    needCatalogue ? buildCourseNameMap() : {},
  ]);
  const masterclassCourses = Object.fromEntries(
    mcCourses.map((c) => [String(c._id), { code: c.course_code, title: c.title_th }])
  );

  const submissions = toSubmissions({
    publicDocs, inhouseDocs, careerDocs, masterclassDocs,
    supersededIds: supersededIds.map(String), masterclassCourses, courseNames,
  });
  return { submissions, firstAnswerDay: first };
}

/**
 * The whole report for a range and filters: the reads for the range AND the
 * previous period of the same length, then the pure build. The page and the
 * export both call this, so they cannot disagree.
 */
export async function loadReferralReport({ from, to, form = 'all', status = 'all' }) {
  const prev = previousPeriod({ from, to });
  const { submissions, firstAnswerDay: first } = await loadReferralSubmissions({ from: prev.from, to });
  return buildReport(submissions, { from, to, form, status, firstAnswerDay: first });
}
