import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSource } from '../sourceScan.mjs';
import {
  CAREER_PATH_INITIAL_STATUS,
  CAREER_PATH_PAYLOAD_KEYS,
  careerPathCreatePayload,
} from '@/lib/registration/careerPathPayload';
import { MASTERCLASS_REGISTER_KEYS, masterclassRegisterSchema } from '@/lib/schemas/register-masterclass';

/**
 * Security round 2, section D (F8): explicit payload allow-lists.
 * The key lists are checked against the CLIENT SOURCE, so a key the form
 * starts sending cannot be silently dropped on a paying flow.
 */

/** Top-level keys of the object literal that starts at `anchor` in `code`. */
function objectKeys(code, anchor) {
  const start = code.indexOf(anchor);
  assert.notEqual(start, -1, `anchor not found: ${anchor}`);
  let i = code.indexOf('{', start) + 1;
  let depth = 1;
  let line = '';
  const keys = [];
  for (; i < code.length && depth > 0; i += 1) {
    const ch = code[i];
    if (depth === 1 && ch === '\n') {
      const m = line.match(/^\s*([A-Za-z_$][\w$]*)\s*:/) || line.match(/^\s*\.\.\.([A-Za-z_$][\w$]*)\s*,?\s*$/);
      if (m) keys.push(line.trim().startsWith('...') ? `...${m[1]}` : m[1]);
      line = '';
      continue;
    }
    if (ch === '{' || ch === '[' || ch === '(') depth += 1;
    if (ch === '}' || ch === ']' || ch === ')') depth -= 1;
    if (depth >= 1) line += ch;
  }
  return keys;
}

const MC_CLIENT = 'src/app/(public)/masterclass/[slug]/register/_components/MasterclassRegisterClient.jsx';
const CP_CLIENT = 'src/app/(public)/career-path-register/[slug]/_components/CareerPathRegisterClient.jsx';

// ── Masterclass register ────────────────────────────────────────────────────
test('masterclass: the schema lists EXACTLY the keys the client payload sends (+ attribution, honeypot)', () => {
  const clientKeys = objectKeys(readSource(MC_CLIENT).code, 'const payload = {');
  assert.ok(clientKeys.length >= 15, `parsed only ${clientKeys.length} keys: ${clientKeys}`);
  assert.deepEqual(
    [...clientKeys].sort(),
    MASTERCLASS_REGISTER_KEYS.filter((k) => k !== 'attribution' && k !== 'qz_tag').sort(),
  );
});

test('masterclass: the real payload shape passes through with NOTHING dropped; unknown keys are stripped', () => {
  const payload = {
    batchId: '6a0000000000000000000001',
    coordinator: { firstName: 'ก', lastName: 'ข', email: 'a@b.co', phone: '0812345678', isAttending: true },
    attendee: { firstName: 'ก', lastName: 'ข', email: 'a@b.co', phone: '0812345678' },
    attendees: [{ firstName: 'ก', lastName: 'ข', email: 'a@b.co', phone: '0812345678' }],
    attendeesCount: 1,
    attendeesListProvided: true,
    license_scope: 'per_attendee',
    license_choice: null,
    license_level: null,
    license_detail: null,
    license_per_attendee: [{ choice: 'Own', level: null, detail: null }],
    request_invoice: true,
    invoice: { type: 'corporate', companyName: 'X', taxId: '1', country: 'TH', thaiAddress: { addressLine: 'a' } },
    notes: 'note',
    method: 'quote',
    consent: { accepted: true, acceptedAt: '2026-12-03T00:00:00.000Z', dataChecked: true, noRefund: true, changePolicy: true, termsAccepted: true },
    attribution: { first: { utm_source: 'google' } },
    qz_tag: '',
  };
  const out = masterclassRegisterSchema.parse({ ...payload, status: 'paid', pricing: { total: 1 }, payment: { method: 'x' } });
  assert.deepEqual(out, payload, 'a key the client sends was dropped or altered');
  for (const k of ['status', 'pricing', 'payment']) assert.equal(k in out, false, `${k} was not stripped`);
});

test('masterclass: every body field the route stores is in the allow-list', () => {
  const { code } = readSource('src/app/api/masterclass/register/route.js');
  const m = code.match(/const \{\s*([\s\S]*?)\} = body;/);
  assert.ok(m, 'destructuring changed');
  const read = m[1].split(',').map((s) => s.trim().split(':')[0].trim()).filter((s) => s && !s.startsWith('['));
  for (const k of read) assert.ok(MASTERCLASS_REGISTER_KEYS.includes(k), `route reads ${k}, which the schema strips`);
  assert.match(code, /masterclassRegisterSchema\.safeParse\(raw \?\? \{\}\)/);
  assert.match(code, /attributionField\(body\?\.attribution\)/, 'attribution must come from the parsed body');
});

// ── Career path ─────────────────────────────────────────────────────────────
test('career path: the allow-list equals the client payload keys (its taxPayload expanded)', () => {
  const code = readSource(CP_CLIENT).code;
  const top = objectKeys(code, 'const payload = {');
  const tax = objectKeys(code, 'const taxPayload = {');
  const expected = [...top.filter((k) => k !== '...taxPayload' && k !== 'selectedCourses' && k !== 'careerSlug'), 'careerSlug', ...tax];
  assert.ok(top.includes('...taxPayload'), 'the client no longer spreads taxPayload');
  assert.deepEqual([...new Set(expected)].sort(), [...CAREER_PATH_PAYLOAD_KEYS].sort());
});

test('career path: unknown keys are dropped, status is forced, server-owned fields replaced', () => {
  const data = Object.fromEntries(CAREER_PATH_PAYLOAD_KEYS.map((k) => [k, `v-${k}`]));
  const out = careerPathCreatePayload(
    { ...data, status: 'สำเร็จ', adminNotes: ['x'], requestMeta: { forged: true }, _id: 'x', abuseFlags: ['forged'], qz_tag: '' },
    [{ courseName: 'C' }],
    { host: 'www.9experttraining.com' },
  );
  // `referralSource` is listed (the client sends it) but REPLACED by its
  // cleaned form — a string is not a valid answer, so it stores no key.
  for (const k of CAREER_PATH_PAYLOAD_KEYS) {
    if (k === 'referralSource') continue;
    assert.equal(out[k], `v-${k}`, `${k} was dropped`);
  }
  assert.equal('referralSource' in out, false, 'an invalid referral answer passed through raw');
  assert.equal(out.status, CAREER_PATH_INITIAL_STATUS);
  for (const k of ['adminNotes', '_id', 'qz_tag', 'abuseFlags']) assert.equal(k in out, false, `${k} passed through`);
  assert.deepEqual(out.selectedCourses, [{ courseName: 'C' }]);
  assert.notDeepEqual(out.requestMeta, { forged: true });
  assert.deepEqual(careerPathCreatePayload({ qz_tag: 'bot' }, []).abuseFlags, ['honeypot']);
});

test('career path: the forced status is the model default', () => {
  const { code } = readSource('src/models/CareerPathRegistration.js');
  assert.ok(code.includes(`default: '${CAREER_PATH_INITIAL_STATUS}'`), 'model default changed');
});
