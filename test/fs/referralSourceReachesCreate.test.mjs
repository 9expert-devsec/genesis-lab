import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { publicRegistrationSchema, publicRegistrationDefaults } from '@/lib/schemas/register-public';
import { bundleRegistrationSchema, bundleRegistrationDefaults } from '@/lib/schemas/register-bundle';
import { inhouseRegistrationSchema, inhouseRegistrationDefaults } from '@/lib/schemas/register-inhouse';
import { buildQuoteRegistration, buildPaidRegistration, buildAttendees } from '@/lib/registration/build-public';
import { buildBundleLegs } from '@/lib/registration/bundleLegs';
import { careerPathCreatePayload } from '@/lib/registration/careerPathPayload';
import { MASTERCLASS_REGISTER_KEYS, masterclassRegisterSchema } from '@/lib/schemas/register-masterclass';
import { referralSourceField } from '@/lib/registration/referralSource';
import { POST as masterclassRegister } from '@/app/api/masterclass/register/route';

/**
 * "รู้จัก 9Expert จากช่องทางใด" REACHES THE WRITE — one proof per flow.
 *
 * The defect this repo has shipped before: zod strip mode and hand-written
 * allow-lists DROP a key nobody declared, and the save is green. So each flow
 * runs a payload shaped like its CLIENT's through the same steps the server
 * runs (schema → builder → the object handed to create), and asserts the
 * answer arrives cleaned — and that a missing one arrives as NO key, never
 * refused. Nothing here touches a database, and NO model is patched: see below.
 *
 * ── WHY NOTHING HERE PATCHES A MODEL ─────────────────────────────────────
 * attributionReachesCreate and requestMetaReachesCreate already patch
 * RegisterPublic.create and the Masterclass models, and `npm test` runs files
 * CONCURRENTLY in one process. A third file swapping the same model methods
 * races their patch/restore (measured: green alone, red in the full run). So
 * the save is proven the in-house way — the schema, the executed spread, and a
 * pin on the create literal — and only the REFUSAL, which returns before any
 * model is touched, runs the route whole.
 */

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..');
const src = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

/** What the form holds after a customer picks อื่น ๆ: both detail keys present, one blank. */
const ANSWER = { channel: 'other', otherText: '  งานสัมมนา HR  ', pastCustomerType: '' };
const STORED = { channel: 'other', otherText: 'งานสัมมนา HR' };

const COORD = { firstName: 'สมชาย', lastName: 'ใจดี', email: 'a@b.co', phone: '0812345678', isAttending: true };
const INVOICE = {
  type: 'individual', country: 'TH', firstName: 'สมชาย', lastName: 'ใจดี', companyName: '',
  branchType: 'head_office', branchCode: '', branchFree: '', taxId: '1234567890123',
  thaiAddress: { addressLine: '1 ถนน', subDistrict: 'ลุมพินี', district: 'ปทุมวัน', province: 'กรุงเทพมหานคร', postalCode: '10330' },
  internationalAddress: null,
};

/** RegisterWizard's step-1 values for a classroom round, as handleSubmit sees them. */
function publicFormValues(referralSource) {
  return {
    ...publicRegistrationDefaults,
    courseId: 'PBI-L1', courseCode: 'PBI-L1', courseName: 'Power BI', classId: 'c1', classDate: '1-2 ธ.ค. 69',
    scheduleType: 'classroom', attendanceMode: 'classroom',
    coordinator: COORD, attendeesCount: 1, attendeesListProvided: true, attendees: [],
    requestInvoice: true, invoice: INVOICE, notes: 'ขอใบเสนอราคา',
    ...(referralSource === undefined ? { referralSource: undefined } : { referralSource }),
  };
}

// ── 1. public quote ─────────────────────────────────────────────────────────

test('public quote: the form value survives the schema and reaches the document, cleaned', () => {
  const data = publicRegistrationSchema.parse(publicFormValues(ANSWER));
  const doc = buildQuoteRegistration({ data, attendees: buildAttendees(data) });
  assert.deepEqual(doc.referralSource, STORED);
});

test('public quote: an old tab with no answer is accepted and stores no key; a bad answer is refused', () => {
  const { referralSource: _drop, ...oldTab } = publicFormValues(ANSWER);
  const data = publicRegistrationSchema.parse(oldTab);
  const doc = buildQuoteRegistration({ data, attendees: [] });
  assert.equal('referralSource' in doc, false);

  const bad = publicRegistrationSchema.safeParse(publicFormValues({ channel: 'past_customer' }));
  assert.equal(bad.success, false);
  assert.ok(bad.error.issues.some((i) => i.path.join('.') === 'referralSource.pastCustomerType'));
});

// ── 2. public payment — create-public.js, run whole ─────────────────────────

test('public payment: the paid document carries the answer, and createPaidRegistration writes that document', () => {
  const consent = { dataChecked: true, noRefund: true, changePolicy: true, termsAccepted: true };
  const body = { ...publicFormValues(ANSWER), paymentMethod: 'promptpay', consent };
  const data = publicRegistrationSchema.parse(body);
  const doc = buildPaidRegistration({
    data,
    attendees: buildAttendees(data),
    pricing: { pricePerSeat: 100, seats: 1, subtotal: 100, vatAmount: 7, total: 107 },
    method: 'promptpay',
    consent,
  });
  assert.deepEqual(doc.referralSource, STORED);
  // The charge route's create is a spread of exactly that builder.
  assert.match(src('src/lib/registration/create-public.js'), /RegisterPublic\.create\(\{[\s\S]*?\.\.\.buildPaidRegistration\(\{\s*data,/);
});

test('public payment: both routes parse with the shared schema and build through baseRegistration', () => {
  assert.match(src('src/app/api/registration/public/charge/route.js'), /publicRegistrationSchema\.safeParse\(body\)/);
  assert.match(src('src/app/api/registration/public/route.js'), /publicRegistrationSchema\.safeParse\(body\)/);
  assert.match(src('src/lib/registration/build-public.js'), /\.\.\.referralSourceField\(data\.referralSource\)/);
});

// ── 3. bundle — every leg, the same answer ──────────────────────────────────

test('bundle: every leg of one request carries the same answer', () => {
  const body = {
    ...bundleRegistrationDefaults,
    pageId: 'p1', sectionId: 's1',
    coordinator: COORD, attendeesListProvided: false, invoice: INVOICE, requestInvoice: true,
    referralSource: { channel: 'past_customer', pastCustomerType: 'former_company', otherText: 'stale' },
    consent: { dataChecked: true, noRefund: true, changePolicy: true, termsAccepted: true },
  };
  const data = bundleRegistrationSchema.parse(body);
  const res = buildBundleLegs({
    items: [{ id: 'i1', courseId: 'MSE-L1', roundId: 'r1' }, { id: 'i2', courseId: 'PBI-L1', roundId: 'r2' }],
    resolved: [
      { id: 'i1', courseId: 'MSE-L1', course: { course_id: 'MSE-L1', course_name: 'Excel' }, rounds: [{ _id: 'r1', dates: ['2026-12-01'], type: 'classroom' }] },
      { id: 'i2', courseId: 'PBI-L1', course: { course_id: 'PBI-L1', course_name: 'PBI' }, rounds: [{ _id: 'r2', dates: ['2026-12-02'], type: 'online' }] },
    ],
    todayKey: '2026-11-03',
    data,
    attendees: [],
    bundle: { pageId: 'p1', sectionId: 's1', requestId: 'r', name: 'n' },
  });
  assert.equal(res.ok, true);
  assert.equal(res.legs.length, 2);
  for (const leg of res.legs) {
    assert.deepEqual(leg.referralSource, { channel: 'past_customer', pastCustomerType: 'former_company' });
  }
});

// ── 4. in-house — the schema's output is spread into the create ─────────────

test('in-house: the schema keeps the answer and the route spreads parsed data into the create', () => {
  const body = {
    ...inhouseRegistrationDefaults,
    coursesInterested: ['PBI-L1'], preferredMonth: '2027-01', trainingFormat: 'online',
    contactFirstName: 'ก', contactLastName: 'ข', contactEmail: 'a@b.co', contactPhone: '0812345678',
    quotationCompany: 'บริษัท ก', taxId: '1234567890123',
    thaiAddress: INVOICE.thaiAddress,
    referralSource: { channel: 'line', otherText: '', pastCustomerType: '' },
  };
  const data = inhouseRegistrationSchema.parse(body);
  assert.deepEqual(data.referralSource, { channel: 'line' });

  const code = src('src/app/api/registration/inhouse/route.js');
  const start = code.indexOf('RegisterInhouse.create({');
  assert.notEqual(start, -1);
  assert.match(code.slice(start, start + 80), /RegisterInhouse\.create\(\{\n\s+\.\.\.data,/);

  const { referralSource: _drop, ...oldTab } = body;
  assert.equal('referralSource' in inhouseRegistrationSchema.parse(oldTab), false);
});

// ── 5. career path — the allow-list builder ─────────────────────────────────

test('career path: careerPathCreatePayload stores the cleaned answer; missing or invalid → no key', () => {
  const doc = careerPathCreatePayload({ careerSlug: 'x', note: 'n', referralSource: ANSWER }, []);
  assert.deepEqual(doc.referralSource, STORED);
  assert.equal('referralSource' in careerPathCreatePayload({ careerSlug: 'x' }, []), false);
  assert.equal('referralSource' in careerPathCreatePayload({ referralSource: { channel: 'nope' } }, []), false);
});

test('career path: the client sends it, and the action refuses an invalid answer before writing', () => {
  assert.match(
    src('src/app/(public)/career-path-register/[slug]/_components/CareerPathRegisterClient.jsx'),
    /referralSource: formData\.referralSource,/,
  );
  const action = src('src/lib/actions/career-path-registrations.js');
  const check = action.indexOf('checkSubmittedReferralSource(data?.referralSource)');
  assert.notEqual(check, -1);
  assert.ok(check < action.indexOf('CareerPathRegistration.create(data)'), 'checked before the write');
});

// ── 6. masterclass — the route, run whole ───────────────────────────────────

const MC_BODY = {
  batchId: 'b1',
  coordinator: { firstName: 'ก', lastName: 'ข', email: 'a@b.co', phone: '0812345678' },
  attendeesCount: 1,
  method: 'credit_card',
};

test('masterclass: the allow-list keeps it and the create literal stores it cleaned', () => {
  assert.ok(MASTERCLASS_REGISTER_KEYS.includes('referralSource'));
  const body = masterclassRegisterSchema.parse({ ...MC_BODY, referralSource: ANSWER });
  assert.deepEqual(body.referralSource, ANSWER, 'the allow-list passes it through untouched');
  // The spread the route writes, executed on what the allow-list handed it.
  assert.deepEqual({ notes: null, ...referralSourceField(body.referralSource) }.referralSource, STORED);
  assert.equal('referralSource' in { ...referralSourceField(masterclassRegisterSchema.parse(MC_BODY).referralSource) }, false);

  const code = src('src/app/api/masterclass/register/route.js');
  assert.match(code.match(/const \{\s*([\s\S]*?)\} = body;/)?.[1] ?? '', /\breferralSource\b/, 'read from the parsed body');
  const start = code.indexOf('MasterclassRegistration.create({');
  const literal = code.slice(start, code.indexOf('\n    });', start));
  assert.equal(literal.split('...referralSourceField(referralSource)').length - 1, 1, 'spread once, inside the create');
});

test('masterclass: a present but invalid answer is refused (400) before anything is read or written', async () => {
  const res = await masterclassRegister({
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({ ...MC_BODY, referralSource: { channel: 'other', otherText: '' } }),
  });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'validation');
  const code = src('src/app/api/masterclass/register/route.js');
  assert.ok(
    code.indexOf('checkSubmittedReferralSource(referralSource)') < code.indexOf('registrationLimits('),
    'refused before the rate limiter and the database',
  );
});

// ── Admin edits cannot remove it ────────────────────────────────────────────

test('no admin write path names the field — editing other fields leaves the answer alone', () => {
  // A write would have to name the path as a key: `referralSource:` or 'referralSource'.
  const WRITE = /\breferralSource\s*:|['"`]referralSource/;
  for (const file of [
    'src/lib/actions/registrations.js',
    'src/lib/actions/masterclass-registrations.js',
    'src/lib/actions/career-path-registrations.js',
  ]) {
    assert.equal(WRITE.test(src(file)), false, `${file} names referralSource as a write key`);
  }
  // CONTROL: the pattern does find a write key where there is one.
  assert.ok(WRITE.test(src('src/lib/registration/careerPathPayload.js')));
});
