/**
 * The 404 boundary for the ISR detail routes, `/articles/[slug]` and
 * `/masterclass/[slug]`: a Redirect Panel rule, or record the miss and 404.
 *
 * Called at the point the route has nothing to serve, AFTER the live page and
 * the article route's own wrong-case 308 have had their turn. NEVER RETURNS:
 * every branch throws (a redirect signal or notFound's).
 *
 * ── WHY NOT notFoundOrRedirect ─────────────────────────────────────────────
 * That boundary reads `headers()` for the request host, and one `headers()`
 * turns an ISR route back into a function per request. The host here is the
 * canonical site host, as recordStaticNotFound uses — which is also the only
 * honest choice for a cached route: the ISR cache is keyed by PATH, so a
 * redirect chosen for one host would be served to every host that asks.
 * test/fs/staticNotFoundWiring guards both halves.
 *
 * ── ONE OF THE TWO, NEVER BOTH ─────────────────────────────────────────────
 * A match redirects and records nothing; a miss records exactly once (through
 * recordStaticNotFound, after the response) and 404s. A lookup that fails is a
 * miss: the visitor gets the 404 they were already getting, never a 500.
 *
 * The redirect is thrown OUTSIDE the try that guards the lookup, so Next's
 * control-flow signal is never caught and swallowed.
 *
 * ── CACHING ────────────────────────────────────────────────────────────────
 * Under ISR the outcome (redirect or 404) is cached with the page. The panel's
 * actions revalidate a rule's source path on every change, so the cached
 * answer does not outlive the rule (lib/actions/redirects.js).
 */

import { notFound, permanentRedirect, redirect } from 'next/navigation';
import { canonicalHost, recordStaticNotFound } from '@/lib/redirects/recordStaticNotFound';
import { findRedirect } from '@/lib/redirects/resolveNotFound';

/**
 * `path` is the request path as the router saw it, segments still
 * percent-encoded — the same string recordStaticNotFound logs.
 *
 * `deps` is a test seam only; production passes nothing.
 */
export async function staticNotFoundOrRedirect(path, deps = {}) {
  const {
    find = findRedirect,
    record = recordStaticNotFound,
    host = canonicalHost(),
    warn = (...args) => console.warn(...args),
    onPermanent = permanentRedirect,
    onTemporary = redirect,
    onMiss = notFound,
  } = deps;

  let hit = null;
  try {
    hit = await find({ host, path });
  } catch (err) {
    // findRedirect already swallows its own failures; this is the belt for a
    // throw from anywhere else on the way (a bad import, a bad argument).
    warn('[redirects] static rule lookup failed:', err?.message ?? err);
    hit = null;
  }

  if (hit?.destination) {
    // Already encoded for a Location header by matchRedirect.
    if (hit.permanent) onPermanent(hit.destination);
    onTemporary(hit.destination);
    return;
  }

  record(path);
  onMiss();
}
