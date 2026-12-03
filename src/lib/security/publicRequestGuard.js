/**
 * The request guard for the PUBLIC write routes (security round 2, X2/F2, X3):
 *   /api/registration/public, /api/registration/public/charge,
 *   /api/registration/inhouse, /api/registration/bundle,
 *   /api/masterclass/register, /api/masterclass/register/charge, /api/chat.
 *
 * Every one of those parses its body with `req.json()`, which reads the bytes as
 * JSON whatever the Content-Type. So another website could POST a JSON-shaped
 * body as `text/plain` (an HTML form or a `no-cors` fetch — neither needs a
 * CORS preflight) and the route would act on it. Two checks close that, both
 * BEFORE the body is read, any DB work, or any email:
 *
 *   1. Content-Type must be `application/json` (parameters such as
 *      `; charset=utf-8` ignored) → otherwise 415. A browser can only send that
 *      type cross-site after a preflight, which our routes never grant.
 *   2. An Origin header that is PRESENT must be one of ALLOWED_ORIGINS
 *      → otherwise 403. An ABSENT Origin is allowed (some in-app browsers omit
 *      it); the Content-Type rule still applies. Referer is never trusted.
 *
 * Our own pages already send both (every client sets Content-Type
 * application/json, and a same-origin fetch POST carries our Origin), so a
 * customer sees no change.
 *
 * Pure: takes the request headers and the env, returns the status to refuse
 * with, or 0 to proceed. The route builds the response with its OWN existing
 * generic error shape.
 */

export const PRODUCTION_ORIGIN = 'https://www.9experttraining.com';

/**
 * The body every registration route answers a refusal (415/403/429) with. It
 * is the generic code the masterclass routes already use, and it carries NO
 * `message`, so each client shows the generic Thai error it already shows for
 * any failed submit — a customer never sees new wording.
 */
export const GENERIC_REFUSAL = Object.freeze({ error: 'server_error' });

/**
 * THE allow-list, from one place. Production: the site origin only.
 * Non-production Vercel (preview/staging): also that deployment's own URLs,
 * so the preview's forms work. Local (NODE_ENV !== 'production'): also
 * http://localhost on any port.
 */
export function allowedOriginsFor(env = {}) {
  const list = [PRODUCTION_ORIGIN];
  if (env.VERCEL_ENV && env.VERCEL_ENV !== 'production') {
    for (const host of [env.VERCEL_URL, env.VERCEL_BRANCH_URL]) {
      const h = String(host ?? '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
      if (h) list.push(`https://${h}`);
    }
  }
  if (env.NODE_ENV !== 'production') list.push('http://localhost:*');
  return list;
}

export const ALLOWED_ORIGINS = Object.freeze(allowedOriginsFor(process.env));

export function isAllowedOrigin(origin, list = ALLOWED_ORIGINS) {
  const o = String(origin ?? '').trim().toLowerCase();
  if (!o) return false;
  return list.some((entry) => {
    const e = entry.toLowerCase();
    if (e.endsWith(':*')) {
      // `scheme://host:*` — the same host on any numeric port. Plain string
      // comparison (no pattern built from a value): the prefix must match
      // exactly and what follows the colon must be a port number.
      const base = e.slice(0, -2);
      if (o === base) return true;
      return o.startsWith(`${base}:`) && /^\d{1,5}$/.test(o.slice(base.length + 1));
    }
    return o === e;
  });
}

/** `application/json`, ignoring parameters and case. */
export function isJsonContentType(value) {
  return String(value ?? '').split(';')[0].trim().toLowerCase() === 'application/json';
}

/**
 * @param {Headers|{get(name:string):string|null}} headers  the request headers
 * @param {{ origins?: string[] }} [opts]
 * @returns {0|403|415} 0 = proceed
 */
export function publicRequestRefusal(headers, { origins = ALLOWED_ORIGINS } = {}) {
  const get = (name) => (typeof headers?.get === 'function' ? headers.get(name) : null);
  if (!isJsonContentType(get('content-type'))) return 415;
  const origin = get('origin');
  if (origin != null && origin !== '' && !isAllowedOrigin(origin, origins)) return 403;
  return 0;
}
