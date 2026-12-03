import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSource } from '../sourceScan.mjs';

/**
 * Security round 1 (2026-12-03): the wiring of each guard, read from source.
 * The pure halves are in test/pure/{paymentTestGate,omiseWebhookGuard,
 * totpAttemptLimit}. `code` has comments stripped and strings intact.
 */

/** The body of `export async function <name>(…) {`, up to the next export. */
function fnBody(code, name) {
  const start = code.search(new RegExp(`export async function ${name}\\(`));
  assert.notEqual(start, -1, `${name} not found`);
  const open = code.indexOf('{', code.indexOf(')', code.indexOf('(', start)));
  const nextExport = code.indexOf('\nexport ', open);
  return code.slice(open + 1, nextExport === -1 ? undefined : nextExport);
}
const firstStatement = (body) => body.trim().split('\n')[0].trim();

// ── F3 — payment-test "mark paid" routes ────────────────────────────────────
const MARK_PAID = [
  'src/app/api/registration/public/dev-mark-paid/route.js',
  'src/app/api/masterclass/dev-mark-paid/route.js',
];

test('F3: both mark-paid routes go through the shared gate and answer 404 when it is closed', () => {
  for (const rel of MARK_PAID) {
    const { code, withImports } = readSource(rel);
    assert.match(withImports, /from '@\/lib\/registration\/paymentTestGate'/, `${rel}: gate not imported`);
    const body = fnBody(code, 'POST');
    const gate = body.indexOf('if (!canUsePaymentTestRoute({ env: process.env, session }))');
    assert.notEqual(gate, -1, `${rel}: the gate call is gone`);
    assert.match(body.slice(gate, gate + 160), /status:\s*404/, `${rel}: a closed gate is not a 404`);
    assert.ok(gate < body.indexOf('req.json('), `${rel}: the body is read before the gate`);
    assert.ok(gate < body.indexOf('dbConnect('), `${rel}: the DB is touched before the gate`);
    assert.match(body, /const session = isPaymentTestEnv\(process\.env\) \? await getActiveSession\(\) : null;/, `${rel}: session not read through getActiveSession`);
    assert.doesNotMatch(code, /PAYMENT_TEST_MODE\s*!==/, `${rel}: an inline env check is back (the rule lives in paymentTestGate.js)`);
  }
});

// ── F4 — career-path registration reads ─────────────────────────────────────
test('F4: both career-path read actions call requireAdmin as their FIRST statement', () => {
  const { code } = readSource('src/lib/actions/career-path-registrations.js');
  for (const name of ['getCareerPathRegistrations', 'getCareerPathRegistrationById', 'updateRegistrationStatus', 'deleteCareerPathRegistration']) {
    const first = firstStatement(fnBody(code, name));
    assert.match(first, /^(const session = )?await requireAdmin\('career_path_registrations'\);$/, `${name}: first statement is "${first}"`);
  }
});

test('F4: the only unguarded export is the public form submit', () => {
  const { code } = readSource('src/lib/actions/career-path-registrations.js');
  const names = [...code.matchAll(/export async function (\w+)\(/g)].map((m) => m[1]);
  const unguarded = names.filter((n) => !/^(const session = )?await requireAdmin\(/.test(firstStatement(fnBody(code, n))));
  assert.deepEqual(unguarded, ['createCareerPathRegistration']);
});

// ── F7 — Omise webhook ──────────────────────────────────────────────────────
test('F7: the webhook fails closed without a secret, compares in constant time, validates the charge id', () => {
  const { code } = readSource('src/app/api/webhooks/omise/route.js');
  const body = fnBody(code, 'POST');
  const unset = body.indexOf('if (!expected) {');
  const key = body.indexOf('if (!isValidWebhookKey(url.searchParams.get(\'key\'), expected)) {');
  const read = body.indexOf('req.text()');
  const shape = body.indexOf('if (!isChargeId(chargeId))');
  const fetch = body.indexOf('retrieveCharge(chargeId)');
  assert.ok(unset !== -1 && key !== -1 && shape !== -1 && fetch !== -1, 'a guard is missing');
  assert.match(body.slice(unset, unset + 300), /status:\s*503/, 'unset secret is not refused with a non-2xx');
  assert.match(body.slice(unset, unset + 300), /console\.error\(/, 'unset secret is not logged');
  assert.ok(unset < key && key < read, 'the body is read before the key check');
  assert.ok(shape < fetch, 'the charge id reaches Omise before its shape is checked');
  assert.doesNotMatch(body, /expected &&/, 'the old fail-open check is back');
});

// ── F10 — buildBannerDocument ───────────────────────────────────────────────
test('F10: buildBannerDocument is module-private, its callers are admin-guarded', () => {
  const { code } = readSource('src/lib/actions/banners.js');
  assert.doesNotMatch(code, /export\s+(async\s+)?function\s+buildBannerDocument\b/, 'buildBannerDocument is exported again');
  assert.doesNotMatch(code, /export\s*\{[^}]*\bbuildBannerDocument\b/, 'buildBannerDocument is re-exported');
  for (const name of ['createBanner', 'updateBanner']) {
    assert.equal(firstStatement(fnBody(code, name)), "await requireAdmin('banners');", `${name} lost its guard`);
  }
  const callers = [...code.matchAll(/await buildBannerDocument\(/g)].length;
  assert.equal(callers, 2, 'buildBannerDocument has a caller other than createBanner/updateBanner');
});

// ── F11 — admin 2FA routes ──────────────────────────────────────────────────
test('F11: 2fa/verify requires a session, binds to its email, and reserves an attempt before checking the code', () => {
  const { code } = readSource('src/app/api/admin/2fa/verify/route.js');
  const body = fnBody(code, 'POST');
  assert.equal(firstStatement(body), 'const session = await getActiveSession();');
  assert.match(body, /Admin\.findOne\(\{ email \}\)/);
  assert.match(body, /const email = session\.user\.email;/, 'the account is not the session\'s own');
  assert.doesNotMatch(body, /const \{[^}]*\bemail\b[^}]*\} = body/, 'a caller-supplied email is read again');
  const reserve = body.indexOf('await reserveTotpAttempt(');
  const refuse = body.indexOf('status: 429');
  const verify = body.indexOf('verifyTotp(');
  assert.ok(reserve !== -1 && refuse !== -1 && verify !== -1);
  assert.ok(reserve < refuse && refuse < verify, 'the code is checked before the attempt limit');
  assert.match(body, /clearedTotpAttempts\(\)/, 'success does not clear the counter');
});

test('F11: 2fa/status requires a session and answers for that admin only', () => {
  const { code } = readSource('src/app/api/admin/2fa/status/route.js');
  const body = fnBody(code, 'POST');
  assert.equal(firstStatement(body), 'const session = await getActiveSession();');
  assert.match(body, /Admin\.findOne\(\{ email: session\.user\.email \}\)/);
  assert.doesNotMatch(body, /req\.json\(/, 'a caller-supplied email is read again');
});

// ── X4 — instructor admin APIs ──────────────────────────────────────────────
test('X4: both instructor GET routes require an active session first', () => {
  for (const rel of ['src/app/api/admin/instructors/route.js', 'src/app/api/admin/instructors/all/route.js']) {
    const body = fnBody(readSource(rel).code, 'GET');
    assert.equal(firstStatement(body), 'const session = await getActiveSession();', rel);
    assert.match(body.slice(0, 200), /if \(!session\) \{\s*return NextResponse\.json\(\{ error: 'Unauthorized' \}, \{ status: 401 \}\);/, rel);
  }
});

// ── X5 — /api/health/db ─────────────────────────────────────────────────────
test('X5: health returns only { status }, no-store, and logs the real error', () => {
  const { code } = readSource('src/app/api/health/db/route.js');
  const jsonBodies = [...code.matchAll(/Response\.json\((\{[^)]*?\})\s*,/g)].map((m) => m[1].replace(/\s+/g, ' '));
  assert.deepEqual(jsonBodies.sort(), ["{ status: 'error' }", "{ status: 'ok' }"]);
  assert.match(code, /status:\s*503, headers: NO_STORE/);
  assert.match(code, /const NO_STORE = \{ 'Cache-Control': 'no-store' \};/);
  assert.match(code, /console\.error\(/);
  assert.doesNotMatch(code, /message:|stack|pool|timestamp|mongoState/, 'internals are back in the body');
});
