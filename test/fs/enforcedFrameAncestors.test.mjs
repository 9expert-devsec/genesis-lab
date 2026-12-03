import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSource } from '../sourceScan.mjs';

/**
 * Security round 2, section F (X10): an ENFORCED `frame-ancestors 'self'`,
 * beside — not instead of — X-Frame-Options and the Report-Only CSP, on the
 * same `/:path*` rule.
 */

test('the security headers carry an enforced CSP with frame-ancestors ONLY', () => {
  const { code } = readSource('next.config.mjs');
  const block = code.slice(code.indexOf('const securityHeaders = ['), code.indexOf('];', code.indexOf('const securityHeaders = [')));
  assert.match(block, /\{ key: 'Content-Security-Policy',\s*value: "frame-ancestors 'self'" \}/);
  assert.match(block, /key: 'Content-Security-Policy-Report-Only'/, 'the Report-Only CSP is gone');
  assert.match(block, /\{ key: 'X-Frame-Options',\s*value: 'SAMEORIGIN' \}/, 'X-Frame-Options is gone');
  const enforced = [...code.matchAll(/key: 'Content-Security-Policy',/g)].length;
  assert.equal(enforced, 1, 'more than one enforced CSP');
});

test('securityHeaders is applied to /:path*', () => {
  const { code } = readSource('next.config.mjs');
  assert.match(code, /source: '\/:path\*',\s*headers: securityHeaders,/);
});

test('no second enforced CSP in middleware or vercel.json', () => {
  assert.doesNotMatch(readSource('src/middleware.js').raw, /'Content-Security-Policy'(?!-Report-Only)/);
  assert.doesNotMatch(readSource('vercel.json').raw, /"Content-Security-Policy"/);
});
