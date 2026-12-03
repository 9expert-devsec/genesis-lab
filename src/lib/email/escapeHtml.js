/**
 * Minimal HTML escaping for customer-typed values placed in a text node of a
 * hard-coded fallback email (security round 2, F9). Moved here from
 * templates/registration-bundle-user.js so every fallback builder shares it.
 *
 * Text nodes only — never use it for an attribute value. Plain-text email
 * bodies must NOT go through it (the customer would see `&amp;`).
 */
export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
