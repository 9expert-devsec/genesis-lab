import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readSource } from '../sourceScan.mjs';
import { ReferralSourceField } from '@/components/registration/ReferralSourceField';
import { StepForm } from '@/components/registration/RegisterWizard';
import { InhouseStepForm } from '@/components/registration/InhouseForm';
import { isReferralSourceComplete } from '@/lib/registration/referralSource';

/**
 * The shared "รู้จัก 9Expert จากช่องทางใด" control, and what an OLD draft — one
 * saved before the question existed — does on the five forms.
 */

const render = (props) =>
  renderToStaticMarkup(createElement(ReferralSourceField, { value: undefined, onChange: () => {}, ...props }));

const count = (html, needle) => html.split(needle).length - 1;

test('a fieldset with the question as its legend, 8 native radios, none checked', () => {
  const html = render();
  assert.match(html, /^<fieldset[^>]*data-section="referral-source"/);
  assert.match(html, /<legend[^>]*>[\s\S]*รู้จัก 9Expert จากช่องทางใด[\s\S]*\*[\s\S]*<\/legend>/);
  assert.ok(html.includes('เลือกได้ 1 ข้อ'));
  assert.equal(count(html, 'type="radio"'), 8);
  assert.equal(count(html, 'checked=""'), 0, 'nothing preselected');
  assert.equal(html.includes('โปรดระบุช่องทาง'), false, 'no detail panel until asked for');
  // Every option is inside its own <label>, so the whole label is clickable.
  assert.equal(count(html, '<label'), 8);
});

test('อื่น ๆ reveals the labelled text box; the error is linked with aria-describedby', () => {
  const html = render({
    value: { channel: 'other', otherText: '' },
    errors: { otherText: 'กรุณาระบุช่องทางที่รู้จัก 9Expert' },
  });
  assert.ok(html.includes('โปรดระบุช่องทาง'));
  assert.ok(html.includes('placeholder="ระบุช่องทางเพิ่มเติม"'));
  assert.ok(html.includes('maxLength="100"'));
  const errorId = html.match(/<p id="([^"]+)"[^>]*>กรุณาระบุช่องทางที่รู้จัก 9Expert<\/p>/)?.[1];
  assert.ok(errorId, 'the error renders with an id');
  assert.match(html, new RegExp(`<input[^>]*aria-invalid="true"[^>]*aria-describedby="${errorId}"`));
});

test('past customer reveals its own three-option group, titled', () => {
  const html = render({ value: { channel: 'past_customer', pastCustomerType: 'self' } });
  assert.ok(html.includes('ท่านเคยใช้บริการกับ 9Expert ในลักษณะใด'));
  assert.equal(count(html, 'type="radio"'), 11);
  assert.equal(count(html, 'checked=""'), 2, 'the channel and the type');
});

test('a channel error marks the radios and is linked from the group', () => {
  const html = render({ errors: { channel: 'กรุณาเลือกช่องทางที่รู้จัก 9Expert' } });
  const errorId = html.match(/<p id="([^"]+)"[^>]*>กรุณาเลือกช่องทางที่รู้จัก 9Expert<\/p>/)?.[1];
  assert.ok(errorId);
  assert.match(html, new RegExp(`^<fieldset[^>]*aria-describedby="[^"]*${errorId}"`));
  assert.equal(count(html, 'aria-invalid="true"'), 8);
  assert.match(html, /^<fieldset[^>]*data-error="true"/, 'the forms\' scroll-to-first-error finds it');
});

// ── An old draft (no answer) ────────────────────────────────────────────────

const OLD_PUBLIC_DRAFT = {
  courseId: 'DA-PBI', courseCode: 'DA-PBI', courseName: 'Power BI', classId: 'sch-sep', classDate: 'x',
  scheduleType: 'classroom', attendanceMode: 'classroom',
  coordinator: { firstName: 'สมหญิง', lastName: 'ใจงาม', email: 'a@b.co', phone: '0812345678', isAttending: false },
  attendeesCount: 1, attendeesListProvided: false, attendees: [], requestInvoice: true, invoice: null,
  notes: 'ขอใบเสนอราคา',
};

test('an old draft is incomplete, so every review step refuses it', () => {
  assert.equal(isReferralSourceComplete(OLD_PUBLIC_DRAFT.referralSource), false);
});

test('public step 1 restored from an old draft: everything typed is back, the question is unanswered', () => {
  const html = renderToStaticMarkup(createElement(StepForm, {
    course: { course_id: 'DA-PBI', course_name: 'Power BI' },
    schedules: [{ _id: 'sch-sep', dates: ['2026-09-10'], status: 'open', type: 'classroom' }],
    initialClassId: null,
    initialValues: OLD_PUBLIC_DRAFT,
    askReferral: true,
    onSubmit: () => {},
    currentYear: 2026,
  }));
  // The draft's round reopens the whole form (typed fields are RHF-uncontrolled,
  // so their values land on mount — the defaults spread below is what carries them).
  const q = html.indexOf('data-section="referral-source"');
  assert.notEqual(q, -1, 'the form reopened, question included');
  const question = html.slice(q, html.indexOf('</fieldset>', q));
  assert.equal(count(question, 'type="radio"'), 8);
  assert.equal(count(question, 'checked=""'), 0, 'unanswered — the customer must answer it');
  // The question sits directly BEFORE the note section.
  assert.ok(q < html.indexOf('หมายเหตุเพิ่มเติม'));
  // Everything else comes back from the same draft: the restored values are
  // spread LAST over the defaults, so the missing answer is the only gap.
  assert.match(readSource('src/components/registration/RegisterWizard.jsx').code, /requestInvoice: true,\s*\.\.\.\(initialValues \?\? \{\}\),\s*\},/);
});

test('in-house step 1 renders the question before the note', () => {
  const html = renderToStaticMarkup(createElement(InhouseStepForm, {
    courses: [{ id: 'PBI-L1', name: 'Power BI' }], preselectedCourse: null, initialValues: null, onSubmit: () => {},
  }));
  const q = html.indexOf('data-section="referral-source"');
  assert.notEqual(q, -1);
  assert.ok(q < html.lastIndexOf('หมายเหตุเพิ่มเติม'));
});

test('each of the five forms gates its review step on a complete answer', () => {
  const gates = {
    'src/components/registration/RegisterWizard.jsx': /currentStep === 2 && !formDataReady/,
    'src/components/registration/InhouseForm.jsx': /currentStep === 2 && !formDataReady/,
    'src/components/registration/BundleWizard.jsx': /currentStep === 3 && !formDataReady\) router\.replace\(stepHref\(2\)\)/,
    'src/app/(public)/career-path-register/[slug]/_components/CareerPathRegisterClient.jsx':
      /urlStep === 3 && \(!restoredForm \|\| !isReferralSourceComplete\(restoredForm\.referralSource\)\)/,
    'src/app/(public)/masterclass/[slug]/register/_components/MasterclassRegisterClient.jsx':
      /if \(step === 2 && oldDraft\) \{\s*router\.replace\(stepHref\(1\)\)/,
  };
  for (const [file, gate] of Object.entries(gates)) {
    const { code } = readSource(file);
    assert.match(code, gate, `${file}: no referral gate on the review step`);
    assert.ok(code.includes('isReferralSourceComplete'), file);
  }
});
