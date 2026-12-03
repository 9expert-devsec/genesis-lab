/**
 * Recipients for a registration email (security round 2, honeypot).
 *
 * Normal: `{ to: customer, cc, bcc }` unchanged.
 * Honeypot-flagged (`suppressCustomer`): the CUSTOMER is dropped, and the
 * staff copy that normally rides along as CC/BCC is addressed to the staff
 * directly — same template, same model, only the recipients differ. With no
 * staff copy configured there is nobody to send to: returns null (skip).
 *
 * `cc` / `bcc` are the comma-joined strings lib/email/recipients.js returns
 * (or undefined).
 */
export function recipientsFor({ to, cc, bcc, suppressCustomer = false }) {
  if (!suppressCustomer) return { to, cc, bcc };
  const staff = [cc, bcc].filter((v) => typeof v === 'string' && v.trim() !== '').join(', ');
  if (!staff) return null;
  return { to: staff, cc: undefined, bcc: undefined };
}
