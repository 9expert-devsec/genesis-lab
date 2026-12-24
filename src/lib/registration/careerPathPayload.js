/**
 * The document createCareerPathRegistration hands to
 * CareerPathRegistration.create — PURE, so the one step between the visitor's
 * payload and the write can be executed by a test with no database.
 *
 * Lives here, not in src/lib/actions/career-path-registrations.js, because that
 * file is `'use server'`: every export of it must be an async server action, and
 * a plain function exported from it fails the build.
 *
 * ── AN ALLOW-LIST, NOT A SPREAD (security round 2, F8) ─────────────────────
 * This used to be `{ ...data, … }`: any key the caller sent that the model
 * knows — `status` above all — was written as sent. Now ONLY the keys
 * CareerPathRegisterClient sends today are copied (CAREER_PATH_PAYLOAD_KEYS),
 * and `status` is FORCED to the model's initial value.
 *
 * Fields that are REPLACED, never passed through:
 *   · `selectedCourses` — the rows re-resolved from the live rounds by the
 *     action's refusePicks; the browser's own dates are never stored;
 *   · `attribution` — rebuilt by buildAttribution, the only thing allowed to
 *     decide what is stored. undefined when nothing usable was sent, which
 *     Mongoose skips, so a forged blob is removed rather than kept raw;
 *   · `requestMeta` — the request headers the ACTION read (requestMetaFor);
 *     whatever the payload carried under that name is discarded;
 *   · `status` — always CAREER_PATH_INITIAL_STATUS;
 *   · `abuseFlags` — from the honeypot only (lib/security/honeypot.js);
 *   · `referralSource` — the customer's รู้จัก 9Expert จากช่องทางใด answer,
 *     CLEANED (keys only, detail for the chosen channel only). Absent or
 *     invalid → no key; the action refuses an invalid one before this runs.
 */
import { buildAttribution } from '@/lib/attribution/attribution';
import { requestMetaField } from '@/lib/registration/requestMeta';
import { HONEYPOT_FIELD, abuseFlagsField } from '@/lib/security/honeypot';
import { referralSourceField } from '@/lib/registration/referralSource';

/** The model's initial status (CareerPathRegistration.status default). */
export const CAREER_PATH_INITIAL_STATUS = 'ลงทะเบียน';

/** Exactly what CareerPathRegisterClient's `payload` carries (besides the replaced fields). */
export const CAREER_PATH_PAYLOAD_KEYS = Object.freeze([
  'careerPathId',
  'careerName',
  'careerSlug',
  'contactFirstName',
  'contactLastName',
  'contactEmail',
  'contactPhone',
  'isCoordinator',
  'attendeeCount',
  'skipAttendee',
  'attendees',
  // Tax invoice (the client's taxPayload)
  'taxType',
  'taxFirstName',
  'taxLastName',
  'companyName',
  'branchType',
  'branchCode',
  'branchFree',
  'companyTaxId',
  'personalTaxId',
  'invoiceCountry',
  'countryName',
  'taxAddress',
  'province',
  'district',
  'subdistrict',
  'zipcode',
  'note',
  // Listed because the client sends it; REPLACED below by its cleaned form.
  'referralSource',
]);

export function careerPathCreatePayload(data, selectedCourses, requestMeta = undefined) {
  const picked = {};
  for (const key of CAREER_PATH_PAYLOAD_KEYS) {
    if (data && Object.prototype.hasOwnProperty.call(data, key)) picked[key] = data[key];
  }
  delete picked.referralSource;
  return {
    ...picked,
    selectedCourses,
    status: CAREER_PATH_INITIAL_STATUS,
    attribution: buildAttribution(data?.attribution),
    // ALWAYS set, so a `requestMeta` the browser put in the payload is
    // overwritten — by the server-read headers, or by undefined (not stored).
    requestMeta: requestMetaField(requestMeta).requestMeta,
    ...abuseFlagsField(data?.[HONEYPOT_FIELD]),
    ...referralSourceField(data?.referralSource),
  };
}
