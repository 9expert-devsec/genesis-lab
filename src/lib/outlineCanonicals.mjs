/**
 * `Link: <course page>; rel="canonical"` on the current outline PDFs — web audit
 * D33 (round D).
 *
 * Google was ranking outline PDFs above the course pages they describe. A PDF
 * cannot carry `<link rel="canonical">`, but the HTTP `Link` header can, and it
 * tells a search engine which HTML page the PDF is a copy of.
 *
 * ── WHY A HEADER RULE PER FILE, FROM A COMMITTED MANIFEST ───────────────────
 * /files/course-outline/* is served by the /files/ rewrite to Cloudinary
 * (next.config.mjs). There is no route handler to set a header in, so the only
 * place a header can be attached is `headers()`, and that is evaluated at BUILD
 * time from data in the repo. The filename → page mapping lives in Mongo (outline
 * rows) and upstream (course aliases), so it is snapshotted into
 * outlineCanonicals.generated.mjs by scripts/generate-outline-canonicals.mjs —
 * the same "generated, committed, regenerated on change" arrangement as
 * legacyBlobFiles.mjs. `--check` fails when the snapshot is stale.
 *
 * NO `@/` IMPORTS: next.config.mjs loads this file directly, and Node does not
 * know the `@/` alias.
 */

/** Where every current outline PDF is served. */
export const OUTLINE_FILES_PREFIX = '/files/course-outline/';

/**
 * outlineFileName() / careerOutlineFileName()'s convention:
 * `<id>-course-outline-<lang>.pdf`, ids lowercase [a-z0-9-], career ones prefixed
 * `career-`. Anything else is not emitted — it would need a `source` pattern
 * escape nobody has reviewed.
 */
export const OUTLINE_FILENAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*-course-outline-(?:th|en)\.pdf$/;

/** The site origin the header names, as siteConfig.url spells it. */
export function outlineCanonicalOrigin(env = process.env) {
  return String(env.NEXT_PUBLIC_SITE_URL ?? 'https://www.9experttraining.com').replace(/\/+$/, '');
}

/** The header VALUE, exactly: `<absolute-url>; rel="canonical"`. */
export function linkCanonicalValue(absoluteUrl) {
  return `<${absoluteUrl}>; rel="canonical"`;
}

/**
 * One `headers()` entry per manifest row.
 *
 * @param {Record<string, string>} manifest `{ '<file>.pdf': '/<canonical-path>' }`
 * @param {string} siteUrl origin, with or without a trailing slash
 * @returns {{ source: string, headers: { key: string, value: string }[] }[]}
 */
export function outlineCanonicalHeaders(manifest, siteUrl) {
  const base = String(siteUrl ?? '').replace(/\/+$/, '');
  return Object.keys(manifest ?? {})
    .sort()
    .filter((file) => OUTLINE_FILENAME_RE.test(file) && String(manifest[file]).startsWith('/'))
    .map((file) => ({
      source: `${OUTLINE_FILES_PREFIX}${file}`,
      headers: [{ key: 'Link', value: linkCanonicalValue(`${base}${manifest[file]}`) }],
    }));
}
