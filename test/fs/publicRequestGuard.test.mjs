import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSource } from '../sourceScan.mjs';
import {
  GENERIC_REFUSAL,
  PRODUCTION_ORIGIN,
  allowedOriginsFor,
  isAllowedOrigin,
  isJsonContentType,
  publicRequestRefusal,
} from '@/lib/security/publicRequestGuard';

/**
 * Security round 2, section A (X2/F2, X3): the cross-site request guard on the
 * six registration routes and /api/chat.
 */

const H = (o) => new Headers(o);
const PROD = allowedOriginsFor({ NODE_ENV: 'production', VERCEL_ENV: 'production' });

test('a text/plain body shaped like JSON is refused with 415 — the cross-site form / no-cors case', () => {
  const body = '{"courseId":"x","coordinator":{"email":"a@b.c"}}';
  assert.ok(body.startsWith('{'));
  assert.equal(publicRequestRefusal(H({ 'content-type': 'text/plain;charset=UTF-8', origin: 'https://evil.example' }), { origins: PROD }), 415);
  assert.equal(publicRequestRefusal(H({ 'content-type': 'text/plain' }), { origins: PROD }), 415, 'no Origin still needs JSON');
});

test('form encodings and a missing content-type are refused with 415', () => {
  for (const ct of ['application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', '', null]) {
    const h = ct == null ? H({}) : H({ 'content-type': ct });
    assert.equal(publicRequestRefusal(h, { origins: PROD }), 415, String(ct));
  }
});

test('application/json passes, whatever the parameters or case', () => {
  for (const ct of ['application/json', 'application/json; charset=utf-8', 'Application/JSON ;charset=UTF-8']) {
    assert.equal(isJsonContentType(ct), true, ct);
    assert.equal(publicRequestRefusal(H({ 'content-type': ct, origin: PRODUCTION_ORIGIN }), { origins: PROD }), 0, ct);
  }
  assert.equal(isJsonContentType('application/jsonp'), false);
  assert.equal(isJsonContentType('text/json'), false);
});

test('a PRESENT Origin that is not allowed → 403; an ABSENT Origin is allowed', () => {
  const json = { 'content-type': 'application/json' };
  assert.equal(publicRequestRefusal(H({ ...json, origin: 'https://evil.example' }), { origins: PROD }), 403);
  assert.equal(publicRequestRefusal(H({ ...json, origin: 'null' }), { origins: PROD }), 403);
  assert.equal(publicRequestRefusal(H({ ...json, origin: 'https://www.9experttraining.com.evil.example' }), { origins: PROD }), 403);
  assert.equal(publicRequestRefusal(H({ ...json, origin: 'http://www.9experttraining.com' }), { origins: PROD }), 403, 'http is not https');
  assert.equal(publicRequestRefusal(H(json), { origins: PROD }), 0, 'in-app browsers may omit Origin');
  assert.equal(publicRequestRefusal(H({ ...json, origin: PRODUCTION_ORIGIN }), { origins: PROD }), 0);
});

test('Referer is never used for the allow decision', () => {
  const h = H({ 'content-type': 'application/json', origin: 'https://evil.example', referer: 'https://www.9experttraining.com/registration/public/step-2' });
  assert.equal(publicRequestRefusal(h, { origins: PROD }), 403);
});

test('allowed origins: production is the site only; preview adds its own URLs; local adds localhost', () => {
  assert.deepEqual(PROD, ['https://www.9experttraining.com']);
  const preview = allowedOriginsFor({
    NODE_ENV: 'production', VERCEL_ENV: 'preview',
    VERCEL_URL: 'genesis-lab-abc123-team.vercel.app', VERCEL_BRANCH_URL: 'genesis-lab-git-staging-team.vercel.app',
  });
  assert.deepEqual(preview, [
    'https://www.9experttraining.com',
    'https://genesis-lab-abc123-team.vercel.app',
    'https://genesis-lab-git-staging-team.vercel.app',
  ]);
  const local = allowedOriginsFor({ NODE_ENV: 'development' });
  assert.ok(isAllowedOrigin('http://localhost:3000', local));
  assert.ok(isAllowedOrigin('http://localhost:4321', local));
  assert.equal(isAllowedOrigin('http://localhost:3000', PROD), false, 'no localhost in production');
  assert.equal(isAllowedOrigin('http://localhost.evil.example:3000', local), false);
  assert.equal(isAllowedOrigin('https://genesis-lab-abc123-team.vercel.app', PROD), false, 'a preview URL is not allowed on production');
});

test('the refusal body is the existing generic code with NO message (clients show their own generic text)', () => {
  assert.deepEqual({ ...GENERIC_REFUSAL }, { error: 'server_error' });
  assert.equal('message' in GENERIC_REFUSAL, false);
});

// ── Wiring: every guarded route calls it BEFORE reading the body ────────────
const ROUTES = [
  'src/app/api/registration/public/route.js',
  'src/app/api/registration/public/charge/route.js',
  'src/app/api/registration/inhouse/route.js',
  'src/app/api/registration/bundle/route.js',
  'src/app/api/masterclass/register/route.js',
  'src/app/api/masterclass/register/charge/route.js',
  'src/app/api/chat/route.js',
];

test('all seven routes run publicRequestRefusal(req.headers) before req.json() and answer with GENERIC_REFUSAL', () => {
  for (const rel of ROUTES) {
    const { code, withImports } = readSource(rel);
    assert.match(withImports, /from '@\/lib\/security\/publicRequestGuard'/, `${rel}: guard not imported`);
    const post = code.indexOf('export async function POST(');
    const guard = code.indexOf('publicRequestRefusal(req.headers)', post);
    const json = code.indexOf('req.json()', post);
    assert.ok(post !== -1 && guard !== -1 && json !== -1, `${rel}: shape changed`);
    assert.ok(guard < json, `${rel}: the body is read before the guard`);
    assert.match(code.slice(guard, guard + 260), /NextResponse\.json\(GENERIC_REFUSAL, \{ status: (refusal|guardStatus)/, `${rel}: refusal does not use GENERIC_REFUSAL`);
  }
});
