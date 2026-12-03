import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSource } from '../sourceScan.mjs';
import { HONEYPOT_FIELD, HONEYPOT_FLAG, abuseFlagsField, isHoneypotFilled } from '@/lib/security/honeypot';
import { recipientsFor } from '@/lib/email/staffOnlyRecipients';

/**
 * Security round 2, section C (F5 invisible part, F6): the honeypot. THREE
 * places per flow — the client renders the field AND sends it, the schema
 * accepts it, the server reads it. Two out of three is a silent no-op, so each
 * flow is checked in all three.
 */

test('the field name is meaningless to autofill and password managers', () => {
  assert.equal(HONEYPOT_FIELD, 'qz_tag');
  assert.doesNotMatch(HONEYPOT_FIELD, /mail|name|phone|tel|url|web|site|addr|street|city|zip|post|company|org|user|pass|card|cc/i);
});

test('the input is invisible AND unreachable: off-screen, aria-hidden, tabIndex -1, autoComplete off', () => {
  const { code } = readSource('src/components/forms/HoneypotField.jsx');
  assert.match(code, /aria-hidden="true"/);
  assert.match(code, /left: '-10000px'/);
  assert.match(code, /tabIndex=\{-1\}/);
  assert.match(code, /autoComplete="off"/);
  assert.match(code, /name=\{HONEYPOT_FIELD\}/);
  assert.doesNotMatch(code, /display:\s*'none'|<label/, 'no visible label, not display:none');
});

test('filled → flagged; empty/whitespace → nothing written', () => {
  assert.equal(isHoneypotFilled('x'), true);
  assert.equal(isHoneypotFilled('  '), false);
  assert.equal(isHoneypotFilled(''), false);
  assert.equal(isHoneypotFilled(undefined), false);
  assert.deepEqual(abuseFlagsField('bot text'), { abuseFlags: [HONEYPOT_FLAG] });
  assert.deepEqual(abuseFlagsField(''), {});
});

test('flagged email: customer dropped, staff CC/BCC addressed directly; no staff copy → skip', () => {
  assert.deepEqual(recipientsFor({ to: 'c@x.th', cc: 'a@9e.th', bcc: 'b@9e.th' }), { to: 'c@x.th', cc: 'a@9e.th', bcc: 'b@9e.th' });
  assert.deepEqual(recipientsFor({ to: 'c@x.th', cc: 'a@9e.th', bcc: 'b@9e.th', suppressCustomer: true }), { to: 'a@9e.th, b@9e.th', cc: undefined, bcc: undefined });
  assert.deepEqual(recipientsFor({ to: 'c@x.th', cc: undefined, bcc: 'b@9e.th', suppressCustomer: true }), { to: 'b@9e.th', cc: undefined, bcc: undefined });
  assert.equal(recipientsFor({ to: 'c@x.th', suppressCustomer: true }), null);
});

// ── The three places, per flow ──────────────────────────────────────────────
const FLOWS = [
  {
    name: 'public quote',
    client: 'src/components/registration/RegisterWizard.jsx',
    schema: 'src/lib/schemas/register-public.js',
    server: 'src/app/api/registration/public/route.js',
    read: 'const honeypot = data[HONEYPOT_FIELD];',
    flag: '...abuseFlagsField(honeypot)',
    suppress: 'suppressCustomer: isHoneypotFilled(honeypot)',
  },
  {
    name: 'public charge',
    client: 'src/components/registration/ReviewAndPayStep.jsx',
    rendersField: 'src/components/registration/RegisterWizard.jsx',
    schema: 'src/lib/schemas/register-public.js',
    server: 'src/app/api/registration/public/charge/route.js',
    read: 'abuseFlags: abuseFlagsField(data[HONEYPOT_FIELD])',
    flag: 'abuseFlags: abuseFlagsField(',
  },
  {
    name: 'in-house',
    client: 'src/components/registration/InhouseForm.jsx',
    schema: 'src/lib/schemas/register-inhouse.js',
    server: 'src/app/api/registration/inhouse/route.js',
    read: 'const { [HONEYPOT_FIELD]: honeypot, ...data } = parsed.data;',
    flag: '...abuseFlagsField(honeypot)',
    suppress: 'suppressCustomer: isHoneypotFilled(honeypot)',
  },
  {
    name: 'bundle',
    client: 'src/components/registration/BundleWizard.jsx',
    schema: 'src/lib/schemas/register-bundle.js',
    server: 'src/app/api/registration/bundle/route.js',
    read: 'const honeypot = data[HONEYPOT_FIELD];',
    flag: 'const flags = abuseFlagsField(honeypot);',
    suppress: 'suppressCustomer: isHoneypotFilled(honeypot)',
  },
  {
    name: 'masterclass',
    client: 'src/app/(public)/masterclass/[slug]/register/_components/MasterclassRegisterClient.jsx',
    schema: 'src/lib/schemas/register-masterclass.js',
    server: 'src/app/api/masterclass/register/route.js',
    read: '[HONEYPOT_FIELD]: honeypot,',
    flag: '...abuseFlagsField(honeypot)',
  },
  {
    name: 'career path',
    client: 'src/app/(public)/career-path-register/[slug]/_components/CareerPathRegisterClient.jsx',
    schema: 'src/lib/registration/careerPathPayload.js',
    server: 'src/lib/registration/careerPathPayload.js',
    read: '...abuseFlagsField(data?.[HONEYPOT_FIELD])',
    flag: '...abuseFlagsField(data?.[HONEYPOT_FIELD])',
  },
];

for (const f of FLOWS) {
  test(`${f.name}: client renders + sends the field, schema accepts it, server reads it`, () => {
    const client = readSource(f.client).code;
    assert.match(client, /\.\.\.readHoneypot\(\)/, `${f.name}: the payload does not carry the honeypot`);
    const renders = readSource(f.rendersField ?? f.client).code;
    assert.match(renders, /<HoneypotField \/>/, `${f.name}: the field is not rendered`);
    const schema = readSource(f.schema).code;
    assert.match(schema, /HONEYPOT_FIELD/, `${f.name}: the schema / allow-list drops the field`);
    const server = readSource(f.server).code;
    assert.ok(server.includes(f.read), `${f.name}: the server no longer reads the honeypot`);
    assert.ok(server.includes(f.flag), `${f.name}: the flag is not written`);
    if (f.suppress) assert.ok(server.includes(f.suppress), `${f.name}: the customer email is not suppressed`);
  });
}

test('the career-path and masterclass senders read the flag off the stored record', () => {
  for (const rel of ['src/lib/email/template-senders/careerpath-registration.js', 'src/lib/email/template-senders/masterclass.js']) {
    assert.match(readSource(rel).code, /abuseFlags\.includes\(HONEYPOT_FLAG\)/, rel);
  }
  for (const rel of ['public-registration', 'inhouse-registration', 'bundle-registration']) {
    const code = readSource(`src/lib/email/template-senders/${rel}.js`).code;
    assert.match(code, /suppressCustomer = false,/, rel);
    assert.match(code, /recipientsFor\(\{/, rel);
  }
});

test('all four registration models carry abuseFlags with no default', () => {
  for (const m of ['RegisterPublic', 'RegisterInhouse', 'MasterclassRegistration', 'CareerPathRegistration']) {
    assert.match(readSource(`src/models/${m}.js`).code, /abuseFlags: \{ type: \[String\], default: undefined \},/, m);
  }
});
