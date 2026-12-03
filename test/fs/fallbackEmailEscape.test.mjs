import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSource } from '../sourceScan.mjs';
import { esc } from '@/lib/email/escapeHtml';

/**
 * Security round 2, section E (F9): customer-typed values are escaped in the
 * HTML part of every hard-coded fallback email, and left raw in the plain-text
 * part (a customer must never see `&amp;`).
 */

test('esc escapes &, < and >', () => {
  assert.equal(esc('<b>A & B</b>'), '&lt;b&gt;A &amp; B&lt;/b&gt;');
  assert.equal(esc(null), '');
  assert.equal(esc('ไทย'), 'ไทย');
});

const CHECKS = {
  'src/lib/email/templates/registration-user.js': [
    '${esc(a.firstName)} ${esc(a.lastName)}', '${esc(orNotSpecified(a.email))}', '${esc(orNotSpecified(a.phone))}',
    'เรียนคุณ ${esc(firstName)}', '${esc(invoiceNameLine)}', '${esc(invoiceBranchLabel)}', '${esc(invoice.taxId)}', '${esc(invoiceAddress)}',
  ],
  'src/lib/email/templates/registration-paid.js': [
    '${esc(a.firstName)} ${esc(a.lastName)}', '${esc(orNotSpecified(a.email))}', '${esc(orNotSpecified(a.phone))}',
    'เรียนคุณ ${esc(firstName)}', '${esc(invoiceNameLine)}', '${esc(invoiceBranchLabel)}', '${esc(invoice.taxId)}', '${esc(invoiceAddress)}',
  ],
  'src/lib/email/templates/registration-inhouse-user.js': [
    'เรียนคุณ ${esc(contactFirstName)}', '<strong>${esc(companyName)}</strong>', '>${esc(companyName)}<', '>${esc(quotationAddress)}<',
  ],
};

for (const [rel, needles] of Object.entries(CHECKS)) {
  test(`${rel.split('/').pop()}: customer values escaped in HTML, raw in text`, () => {
    const raw = readSource(rel).raw;
    const cut = raw.indexOf('const text = `');
    assert.notEqual(cut, -1);
    const html = raw.slice(0, cut);
    const text = raw.slice(cut);
    assert.match(raw, /import \{ esc \} from '@\/lib\/email\/escapeHtml';/);
    for (const n of needles) assert.ok(html.includes(n), `HTML part lacks ${n}`);
    assert.doesNotMatch(text, /esc\(/, 'the plain-text part must not be escaped');
  });
}

test('the bundle template uses the shared esc, not its own copy', () => {
  const { code, withImports } = readSource('src/lib/email/templates/registration-bundle-user.js');
  assert.match(withImports, /import \{ esc \} from '@\/lib\/email\/escapeHtml';/);
  assert.doesNotMatch(code, /function esc\(/);
});
