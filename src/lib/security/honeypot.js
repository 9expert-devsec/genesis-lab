/**
 * Honeypot (security round 2, F5/F6) — shared by every public form, its server
 * route/action, and the models. Client-safe: no server imports.
 *
 * The field is invisible and unreachable for people (see
 * src/components/forms/HoneypotField.jsx). A bot that fills every input fills
 * it too. A FILLED honeypot is NOT refused — a customer's autofill could, in
 * theory, fill it — instead the record is saved as normal with
 * `abuseFlags: ['honeypot']` and the customer confirmation email is NOT sent
 * (the staff copy still is). See lib/email/staffOnlyRecipients.js.
 *
 * The name is deliberately meaningless: nothing in it (no name/email/phone/
 * address/url/website wording) invites a password manager or autofill.
 */
export const HONEYPOT_FIELD = 'qz_tag';

export const HONEYPOT_FLAG = 'honeypot';

/** True when the honeypot carries anything but whitespace. */
export function isHoneypotFilled(value) {
  return typeof value === 'string' ? value.trim() !== '' : value != null && value !== false && value !== '';
}

/** `{ abuseFlags: ['honeypot'] }` for a filled honeypot, else `{}` — spread into a create. */
export function abuseFlagsField(value) {
  return isHoneypotFilled(value) ? { abuseFlags: [HONEYPOT_FLAG] } : {};
}
