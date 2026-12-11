import {
  DELIVERY_VARIANTS,
  VARIANT_PREFIX,
  UNTRANSFORMED_TRANSFORM,
  UNTRANSFORMED_EXTENSIONS,
  LEGACY_PREFIX,
  LEGACY_ROOTS,
  BRAND_ORIGINAL_PREFIXES,
  ATTACHMENT_TRANSFORM,
  RAW_EXTENSION_LIST,
  NO_STORE_DOCUMENT_EXTENSIONS,
  FILES_DIR,
  DERIVATIVE_SOURCE_PATTERN,
  DERIVATIVE_APPENDED_PATTERN,
} from './src/lib/legacyTransforms.mjs';
import { LEGACY_BLOB_FILES } from './src/lib/legacyBlobFiles.mjs';
import { webrootRewrites } from './src/lib/webrootDocuments.mjs';
import { pageCatalogRewrites } from './src/lib/pageCatalogPaths.mjs';
import { outlineRedirectEntries } from './src/lib/legacyOutlineRedirects.mjs';
import { outlineCanonicalHeaders, outlineCanonicalOrigin } from './src/lib/outlineCanonicals.mjs';
import { OUTLINE_CANONICALS } from './src/lib/outlineCanonicals.generated.mjs';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,

  // Default Server Action body limit is 1 MB. Banner / promotion-banner
  // / instructor-portrait uploads frequently exceed that and surface as
  // either `write ECONNRESET` or `Unexpected end of form` (the request
  // body gets truncated mid-stream and the multipart parser explodes).
  // 25 MB covers typical phone-camera JPEGs (8–15 MB) plus headroom.
  experimental: {
    serverActions: {
      bodySizeLimit: '25mb',
    },
  },

  // Remote images. Add new hostnames here when next/image throws
  // "hostname X is not configured" — Vercel will refuse to optimize
  // any host not in this list.
  images: {
    remotePatterns: [
      // Cloudinary — covers all cloud accounts (cloud_name is in the path)
      { protocol: 'https', hostname: 'res.cloudinary.com', pathname: '/**' },
      // Project-specific Cloudinary subdomain (defensive — the standard
      // res.cloudinary.com pattern above already covers /ddva7xvdt/...)
      { protocol: 'https', hostname: 'ddva7xvdt.res.cloudinary.com', pathname: '/**' },
      // Legacy CDN bucket
      { protocol: 'https', hostname: '9expert-cdn.s3.ap-southeast-1.amazonaws.com', pathname: '/**' },
      // Production site assets — program roadmaps, skill icons from upstream
      { protocol: 'https', hostname: 'www.9experttraining.com', pathname: '/**' },
      { protocol: 'https', hostname: '9experttraining.com', pathname: '/**' },
      // Upstream API host — in case any item URL points here directly
      { protocol: 'https', hostname: '9exp-sec.com', pathname: '/**' },
      // MSDB public host — serves outline `download_url` streaming routes.
      // Used in <a href> (not next/image), so this is defensive in case a
      // course asset URL ever points here directly.
      { protocol: 'https', hostname: 'msdb.9expert.app', pathname: '/**' },
      // YouTube thumbnails — used by the YouTubeFacade in HeroBannerCarousel
      { protocol: 'https', hostname: 'i.ytimg.com', pathname: '/vi/**' },
    ],
  },

  // Redirect "Online" menu to external academy subdomain.
  // Also redirect the legacy singular /promotion path to /promotions —
  // the placeholder used to live at /promotion, the real list is plural.
  //
  // ── SKILL CATALOG SLUGS RENAMED UPSTREAM ──────────────────────────────────
  // A skill renamed upstream leaves its OLD catalog URL behind with real SEO
  // history, and the catch-all does NOT 404 it. Measured 2026-08-04 for
  // /rpa-all-courses: upstream renamed the skill RPA → Automation and changed
  // `skill_id` RPA → AUT (the `_id` did not change), so
  // resolveSkillBySlug('rpa-all-courses') can no longer match the still-present
  // SkillPageConfig row to any upstream skill. loadSkill() returns null, the
  // request falls through to the generic `-all-courses` branch in
  // src/app/(public)/[...slug]/page.jsx, and that branch calls
  // listPublicCourses() with NO filter — so the URL returns 200 with the
  // ENTIRE catalog under an H1 of the raw slug. A soft-404: indexable, and
  // indistinguishable from a working page to anything that isn't reading it.
  //
  // The redirect is here rather than in the database because a permanent
  // redirect is a promise to search engines that outlives the row that
  // prompted it, and this file is where such a promise can be reviewed in a
  // diff. Renaming a skill again means adding a line here, deliberately.
  async redirects() {
    /**
     * ══ THE MASTERCLASS HOST MOVES ONTO www AT CUTOVER ═══════════════════════
     *
     * Every path on masterclass.9experttraining.com → the SAME path on www.
     * One rule instead of hundreds, and it is here rather than in the admin
     * redirect table for the reason this function's header already argues: a
     * permanent redirect is a promise to search engines, and re-pointing an
     * entire domain is a change that belongs in a diff somebody reviews — not
     * in a database row one click can create.
     *
     * ── MEASURED, NOT ASSUMED (Next 15.5.15, dev server, explicit Host) ─────
     *   Host: masterclass.9experttraining.com  /masterclass/some-slug
     *       → 308 https://www.9experttraining.com/masterclass/some-slug
     *   Host: masterclass.9experttraining.com  /
     *       → 308 https://www.9experttraining.com/
     *   Host: www.9experttraining.com          /masterclass/some-slug
     *       → 404, NOT redirected — it falls through to normal routing
     *   Host: localhost:3000                   /masterclass/some-slug
     *       → 404, NOT redirected
     *
     * The third line is the one that matters: www serves /masterclass/<slug>
     * itself, so a rule that also caught www would redirect the host that is
     * supposed to answer. It does not.
     *
     * ── ⚠ THE CUTOVER HAPPENED, AND NOT THROUGH THIS RULE ⚠ ─────────────────
     * UPDATED 2026-09-29. This block used to warn that `main` SERVED
     * masterclass.9experttraining.com and took real course payments, so an
     * unconditional rule here would 308 every payment URL away the moment the
     * branch merged. BOTH HALVES OF THAT WARNING ARE NOW STALE:
     *
     *   · the redirect was done on 2026-09-08 at the VERCEL DOMAIN LEVEL — the
     *     host was moved into the Production domain set and configured there as a
     *     308 to www preserving the path. Not by this rule, which never armed.
     *   · `main` was deleted on 2026-09-10, so the branch the warning was about
     *     does not exist.
     *
     * Verified 2026-09-29:
     *     curl -sI https://masterclass.9experttraining.com/masterclass/mas-ai-dmc
     *       → HTTP/1.1 308 Permanent Redirect
     *         Location: https://www.9experttraining.com/masterclass/mas-ai-dmc
     *         Server: Vercel
     *
     * WHY THE CODE IS LEFT EXACTLY AS IT IS. The rule stays env-gated and stays
     * inert: `MASTERCLASS_REDIRECT_HOST` is unset on every deployment and the
     * platform already does the job. Deleting it is a separate decision — it is
     * the documented fallback if the domain config is ever lost, and removing a
     * redirect is the kind of change that wants its own diff. Arming it would put
     * a second 308 in front of the platform's, which is a redirect chain.
     *
     * The dead `MASTERCLASS_DOMAIN` and `isMasterclassRoute` in src/middleware.js
     * were the other remnant of the same migration — declared, never called.
     * They were that separate clean-up and are GONE as of 2026-09-29. This rule
     * is the last piece of the migration still in the tree, and it stays for the
     * reason above: it is inert, and it is the documented fallback.
     *
     * TO ARM IT (only if the Vercel domain config is lost): set
     * MASTERCLASS_REDIRECT_HOST to the source host on the deployment that should
     * redirect. Unset everywhere else.
     */
    const masterclassRedirectHost = process.env.MASTERCLASS_REDIRECT_HOST;
    const masterclassHostRedirect = masterclassRedirectHost
      ? [{
        source: '/:path*',
        has: [{ type: 'host', value: masterclassRedirectHost }],
        destination: 'https://www.9experttraining.com/:path*',
        permanent: true,
      }]
      : [];

    return [
      ...masterclassHostRedirect,
      {
        source: '/online-course',
        destination: 'https://academy.9experttraining.com',
        permanent: true,
      },
      {
        source: '/online-course/:path*',
        destination: 'https://academy.9experttraining.com/:path*',
        permanent: true,
      },
      {
        source: '/promotion',
        destination: '/promotions',
        permanent: true,
      },
      {
        source: '/rpa-all-courses',
        destination: '/automation-all-courses',
        permanent: true,
      },
      // The legal centre's refund page is served at /refund-policy. The Figma
      // frame — and the wording throughout the policy itself — calls it the
      // Cancellation & Refund Policy, so the longer URL is the one a person
      // guesses and the one a future document is liable to link to. Reserve it
      // rather than let it fall through to [...slug] and answer with a course.
      {
        source: '/cancellation-refund-policy',
        destination: '/refund-policy',
        permanent: true,
      },
      // Writer profiles moved from /writer to /author (2026-11-09). Here, not in
      // the Redirect Panel, for the reason this function's header gives. A query
      // string such as ?page=2 is carried over by Next.
      {
        source: '/writer',
        destination: '/author',
        permanent: true,
      },
      {
        source: '/writer/:slug',
        destination: '/author/:slug',
        permanent: true,
      },

      // ── LEGACY COURSE-OUTLINE PDFs → THE CURRENT DOCUMENT ─────────────────
      //
      // 162 entries from 151 rows, generated from src/lib/legacyOutlineRedirects.mjs.
      // NOT written out here on purpose: 162 hand-maintained lines in this file
      // would bury the five rules above them, and the next batch is meant to be
      // a data edit rather than a config edit. That module's header carries the
      // provenance, the 8 held rows, and the both-spellings rule.
      //
      // ── WHY A REDIRECT WORKS HERE AT ALL, GIVEN THE REWRITES BELOW ────────
      // Every one of these sources ALREADY RESOLVES — /sites/default/files/*
      // and /images/* are served straight to Cloudinary by the delivery layer
      // in rewrites(), and all 151 return 200 today. They just serve a STALE
      // revision. Next evaluates redirects() BEFORE rewrites(), so a rule here
      // intercepts the path before the Cloudinary rewrite can claim it. That
      // ordering is the entire mechanism.
      //
      // It is also why the admin Redirect Panel cannot do this job: that table
      // is consulted at the 404 boundary, and a path returning 200 never
      // reaches it. See the model header in src/models/RedirectRule.js, which
      // excludes file paths by name.
      //
      // TEMPORARY (307). See PERMANENT in the data module.
      ...outlineRedirectEntries(),
    ];
  },

  // ── THE LEGACY DELIVERY LAYER ─────────────────────────────────────────────
  //
  // 1616 files migrated off the old Drupal site now live in Cloudinary. These
  // rules serve them at their ORIGINAL URLs, so a link somebody pasted into an
  // email in 2019 still resolves.
  //
  // Everything here is an EXTERNAL rewrite: Vercel's edge proxies straight to
  // Cloudinary, no function of ours runs, and the edge cache absorbs repeat
  // requests. That is what keeps a 25-credit Cloudinary plan — of which
  // bandwidth is 67.8% of spend, with 7.8 credits left — from becoming the
  // thing that takes the site down. Routing any of this through a route
  // handler is a bandwidth decision, not a tidy-up.
  //
  // ── NO TRANSFORMATION STRING APPEARS IN THIS FILE ──────────────────────────
  // They all come from src/lib/legacyTransforms.mjs, which is also what the
  // resolver route reads. Read that file's header before changing a width or a
  // format: the choice of a FIXED transformation over f_auto is the difference
  // between an edge cache HIT and re-billing Cloudinary on every request, and
  // it is measured, not preferred.
  //
  // ── HOW THE DESTINATION IS DERIVED ─────────────────────────────────────────
  // It must match src/lib/legacyPublicId.js exactly, and it does — because of a
  // convenience worth stating outright:
  //
  //   image: public_id is the path MINUS the extension, and Cloudinary appends
  //          the format back as a suffix. `<publicId>.<ext>` is therefore
  //          character-for-character the ORIGINAL PATH. Nothing needs splitting.
  //   raw:   public_id KEEPS the extension, and raw delivery has no format
  //          suffix. Also the original path.
  //
  // So both cases are a straight passthrough of the legacy path onto a prefix,
  // and the ONLY thing the rule has to decide is `image/upload` vs `raw/upload`
  // — which is why the raw rules come first and are keyed on extension.
  //
  // ── WHAT THIS RULE CANNOT DO, BY CONSTRUCTION ──────────────────────────────
  // A static rewrite is a pattern, not a lookup. It cannot reach:
  //   · the 12 files whose public_id was substituted (`&`→`and`, trailing-space
  //     trim) — their id is NOT their path, and the transformation is lossy and
  //     not invertible by a rule;
  //   · the 1 superseded file, which was never uploaded under its own id.
  // Those 13 are exactly the case the fallback resolver would exist for. The
  // failure mode is measured and reported rather than designed around here.
  //
  // ── DRUPAL DERIVATIVE PATHS ARE HANDLED, DELIBERATELY REDUNDANTLY ─────────
  // A stored reference may point at a Drupal image-style derivative
  // (`styles/large_cover/public/foo.png.webp?itok=…`) rather than the source.
  // Only sources were migrated, so those 404 — measured: 7 of the 12 covers on
  // /articles page 1. The rules below recover the source by pattern.
  //
  // Phase 2 will rewrite those references away, which makes this redundant on
  // purpose: it keeps the site working in the window between deploying delivery
  // and finishing the rewrite, and it keeps a derivative URL somebody copied
  // years ago resolving afterwards.
  async rewrites() {
    const cloud = process.env.CLOUDINARY_CLOUD_NAME ?? 'ddva7xvdt';
    const base = `https://res.cloudinary.com/${cloud}`;
    const prefix = LEGACY_PREFIX;
    const rawExt = RAW_EXTENSION_LIST.join('|');

    /**
     * THE CHARACTERS THAT FORCE A PATH OFF THE STATIC TIER.
     *
     * `&` and `#` are refused in a Cloudinary public_id, so the migration
     * substituted them (`&`→`and`, `#`→`sharp`). Those rules are lossy and
     * non-invertible, so no static pattern can express the mapping and the
     * request has to reach the resolver, which looks the file up by its stored
     * source path.
     *
     * BOTH SPELLINGS OF EACH, because Next matches on the RAW pathname: a
     * client that percent-encodes sends `%26`/`%23` and the literal character
     * never arrives. For `#` the encoded form is the ONLY one that can arrive.
     *
     * ── ONE DEFINITION, TWO CONSUMERS ──────────────────────────────────────
     * This was written out inline when the per-root fallback was the only rule
     * that needed it. The derivative-aware pair added below needs the IDENTICAL
     * class, and two copies that drifted would route a file to the resolver in
     * one shape and to Cloudinary in the other — which is the defect this whole
     * block exists to fix, reintroduced one level down.
     */
    const substitutedChars = '(?:&|%26|#|%23)';

    const image = (transform, id) =>
      `${base}/image/upload/${transform ? `${transform}/` : ''}${prefix}/${id}`;

    /**
     * Every rule for one delivery variant.
     *
     * `at` is the URL prefix the variant answers on — '' for the stored path
     * itself, '/_img/w800' for a component asking for a narrower render. The
     * SAME rules are generated for each, so a variant prefix is a transparent
     * alias: it changes the raster transformation and nothing else. Documents
     * and SVG are included so that prefixing any legacy URL is always safe,
     * even though neither has a width.
     */
    const rulesFor = (at, transform) => [
      // ── SUBSTITUTION-CARRYING DERIVATIVES FIRST OF ALL ──────────────────
      //
      // MEASURED DEFECT, 2026-09-07: three article covers returned HTTP 400.
      // A styles/ path whose filename contains `&` was claimed by the ordinary
      // derivative rules below — they are listed before the per-root fallback,
      // and first match wins — and forwarded to Cloudinary with a literal `&`
      // in the public_id, which Cloudinary refuses.
      //
      // The isolating evidence: the same three characters in a DIRECT
      // (non-derivative) reference returned 200 with `x-legacy-delivery:
      // resolver`. Same character, same substitution, different rule. So the
      // substitution side was never wrong — the precedence was.
      //
      // ── WHY ORDERING ALONE COULD NOT FIX IT ────────────────────────────
      // The obvious repair is to hoist the per-root fallback above the
      // derivative rules. It does not work, and the reason is worth writing
      // down so nobody tries it again: that fallback passes `:rest` through
      // verbatim, so the resolver would be handed
      // `styles/large_cover/public/articles/cover/foo & bar.png.webp` and it
      // looks up by EXACT stored sourcePath. No such row exists — the registry
      // holds the source, not the derivative — so every one of them would turn
      // a 400 into a 404 `resolver-miss`.
      //
      // The resolver cannot be taught to strip a derivative without putting
      // that vocabulary in a second place. So the strip stays here, in the
      // rewrite, where it already lives: these two rules are the existing
      // derivative pair with the substitution class added and the destination
      // pointed at the resolver instead of Cloudinary. They hand it the SOURCE
      // path, which is exactly what it indexes.
      //
      // NOT A WIDENING. `:rest` must contain a substitution character, so an
      // ordinary derivative matches neither rule and falls through to the
      // static pair below untouched. That is checkable rather than asserted:
      // a static hit carries NO `x-legacy-delivery` header, so its appearance
      // on an ordinary image would be this change overreaching.
      {
        source: `${at}${FILES_DIR}/styles/:style/public/:rest(.*${substitutedChars}${DERIVATIVE_SOURCE_PATTERN}).:appended(${DERIVATIVE_APPENDED_PATTERN})`,
        destination: `/legacy-file${FILES_DIR}/:rest`,
      },
      {
        source: `${at}${FILES_DIR}/styles/:style/public/:rest(.*${substitutedChars}.*)`,
        destination: `/legacy-file${FILES_DIR}/:rest`,
      },

      // ── DERIVATIVES FIRST ───────────────────────────────────────────────
      // These must precede the ampersand and catch-all rules for the same
      // root: a styles/ path IS a `sites/default/files` path, and whichever
      // rule is listed first wins.
      //
      // Case 1: Drupal appended a format extension. `foo.png.webp` → `foo.png`.
      // The pattern comes from src/lib/legacyTransforms.mjs so it shares its
      // vocabulary with resolveDerivative(); test/pure/legacyDerivativeRewrite
      // .test.mjs pins that the two actually agree.
      //
      // `:appended` is captured but unused, so Next forwards it to the
      // destination as a query param. Verified harmless: Cloudinary ignores
      // unknown query params and still answers `public` with identical bytes.
      // The `?itok=` HMAC rides along the same way — it cannot be validated
      // and does not need to be.
      {
        source: `${at}${FILES_DIR}/styles/:style/public/:rest(${DERIVATIVE_SOURCE_PATTERN}).:appended(${DERIVATIVE_APPENDED_PATTERN})`,
        destination: image(transform, `${FILES_DIR.slice(1)}/:rest`),
      },
      // Case 2: a style that did not convert format, so nothing was appended.
      // An ordinary source path wearing a styles/ prefix.
      {
        source: `${at}${FILES_DIR}/styles/:style/public/:rest*`,
        destination: image(transform, `${FILES_DIR.slice(1)}/:rest*`),
      },

      ...LEGACY_ROOTS.flatMap((root) => [
        // ── FALLBACK, and ONLY for what the pattern provably cannot say ────
        // A path containing `&` or `#` goes to the resolver, which looks the
        // file up by its stored source path. Measured: the derived Cloudinary
        // URL for these returns HTTP 400, because both characters are refused
        // in a public_id and the migration substituted them (`&`→`and`,
        // `#`→`sharp`) — lossy, non-invertible rules.
        //
        // THIS RULE HANDLES THE DIRECT SHAPE ONLY. A substitution-carrying
        // path wearing a `styles/` prefix is claimed earlier, by the
        // derivative-aware pair at the top of this array, because the resolver
        // needs the SOURCE path and this rule passes `:rest` through verbatim.
        // The two share `substitutedChars` so they cannot disagree about what
        // counts as substitution-carrying.
        //
        // Narrow ON PURPOSE. It matches 19 paths: the 6 ampersand files and the
        // 13 C# ones. Everything else stays on the static path below, where no
        // function of ours runs.
        //
        // OF THOSE 19, ONLY THE 6 ARE UPLOADED TODAY. The 13 C# files are found
        // but not yet migrated (see scripts/backfill-legacy-tree.mjs), so they
        // currently reach the resolver and get its explicit 404 `resolver-miss`.
        // That is deliberately the better failure: routing them here now means
        // the day they upload they resolve with no config change, and until then
        // the miss names the file instead of surfacing an opaque Cloudinary 400.
        //
        // BOTH SPELLINGS OF EACH. Next matches on the RAW pathname, so a client
        // that percent-encodes sends `%26`/`%23` and the literal character never
        // appears. Measured for `&`: matching only `&` let every encoded request
        // fall through to the Cloudinary rule and return HTTP 400 — 0 of 6
        // resolved, while the same URLs with a literal `&` worked.
        //
        // For `#` the encoded form is the ONLY one that can ever arrive: a
        // literal `#` is the URL fragment delimiter, so the client strips it and
        // everything after it before sending. `%23` is therefore load-bearing
        // here, not defensive — the literal alternative is kept only so the
        // pattern reads the same as the ampersand case and so a server-side
        // caller passing an unencoded path still matches.
        //
        // The resolver serves the DEFAULT variant regardless of `at`. Nineteen
        // files is not worth threading a variant through a database lookup.
        {
          source: `${at}/${root}/:rest(.*${substitutedChars}.*)`,
          destination: `/legacy-file/${root}/:rest`,
        },
        // RAW: the extension decides, so this has to win over the image
        // catch-all below. The custom regex spans slashes deliberately — the
        // remainder can be several segments deep.
        {
          source: `${at}/${root}/:rest(.*\\.(?:${rawExt}))`,
          destination: `${base}/raw/upload/${prefix}/${root}/:rest`,
        },
        // UNTRANSFORMED EXTENSIONS — svg and gif. See UNTRANSFORMED_EXTENSIONS
        // in legacyTransforms.mjs for both measurements: transforming an SVG
        // RASTERISES it, and a large animated GIF cannot be transformed at all
        // (Cloudinary caps a transform at 50 Mpx summed over frames and returns
        // 400 past it — two real files were 400ing on the deployed site).
        //
        // These MUST precede the image catch-all below, which would otherwise
        // claim them and re-apply the transformation.
        {
          source: `${at}/${root}/:rest(.*\\.(?:${UNTRANSFORMED_EXTENSIONS.join('|')}))`,
          destination: image(UNTRANSFORMED_TRANSFORM, `${root}/:rest`),
        },
        // IMAGE catch-all. `:rest*` carries the extension through untouched,
        // which is exactly what Cloudinary wants as the format suffix.
        {
          source: `${at}/${root}/:rest*`,
          destination: image(transform, `${root}/:rest*`),
        },
      ]),
    ];

    // ── THE THREE WEBROOT DOCUMENTS ───────────────────────────────────────
    //
    // Not part of the Cloudinary migration: they are not in the database, were
    // never migrated, and two of them exceed Cloudinary's per-asset ceiling on
    // any plan we would consider (raw limit 10 MB; the catalog is 42.6 MiB).
    // They live on Vercel Blob instead — see scripts/upload-webroot-documents.mjs.
    //
    // ⚠ THREE EXPLICIT RULES. NEVER A CATCH-ALL. ⚠
    //
    // These URLs sit at the SITE ROOT, which is where every application page
    // also lives. A rule like `/:file(.*\.pdf)` reads as equivalent and is one
    // bad regex away from swallowing `/promotions`, `/schedule` or the whole
    // `[...slug]` route. Each filename is named literally. A fourth document
    // means a fourth line here, written deliberately, in a diff someone reads.
    //
    // Inert until BLOB_PUBLIC_BASE is set: with no store provisioned there is
    // nothing to point at, and emitting rules to an undefined origin would
    // turn three working legacy URLs into three broken ones.
    // The list and the destination shape both come from src/lib/webrootDocuments
    // .mjs, so the delivery harness cannot drift from what is actually served.
    // Still THREE EXPLICIT RULES: webrootRewrites() maps a frozen literal list
    // and emits nothing when there is no store — it is not a pattern.
    const blobBase = process.env.BLOB_PUBLIC_BASE;
    const webrootDocuments = webrootRewrites(blobBase);

    // ── FILES SERVED FROM VERCEL BLOB, NOT CLOUDINARY ─────────────────────
    //
    // 16 files Cloudinary cannot hold — 11 over its 10 MB raw ceiling, and 5
    // MP3s that are both over it and unroutable by any Cloudinary rule, since
    // `mp3` is in neither extension set.
    //
    // ONE RULE PER FILE, and unavoidably so: Cloudinary delivery is derived by
    // PATTERN (public_id IS the path), which is why a handful of rules serve
    // ~2,900 files. A blob pathname carries no such guarantee, so there is
    // nothing to pattern-match on.
    //
    // The list is GENERATED from the upload run — src/lib/legacyBlobFiles.mjs,
    // written by scripts/backfill-upload-blob.mjs — because a hand-kept list of
    // 16 paths and a store holding 16 objects drift, and the drift is a 404 for
    // a file that uploaded perfectly well.
    //
    // ⚠ ORDER IS LOAD-BEARING. These MUST precede the /files/ and /images/
    // rules below. Those roots are in LEGACY_ROOTS, so their catch-all matches
    // every one of these paths and would send them to Cloudinary — where the
    // large files do not exist and the MP3s never could. First match wins, so
    // being listed first is the entire mechanism.
    //
    // Inert until BLOB_PUBLIC_BASE is set, for the same reason as the webroot
    // documents: pointing a rewrite at an undefined origin would turn a 404
    // into a broken destination, which is harder to diagnose and no better.
    const blobFiles = blobBase
      ? LEGACY_BLOB_FILES.map(({ publicPath, blobPathname }) => ({
        source: publicPath,
        destination: `${blobBase}/${blobPathname}`,
      }))
      : [];

    // ── DISTRIBUTABLE BRAND ORIGINALS ─────────────────────────────────────
    //
    // Everything under a BRAND_ORIGINAL_PREFIXES path is a file a visitor
    // downloads and keeps — logo masters on /logo-page — not an image a page
    // paints. It goes out as the stored original with `Content-Disposition:
    // attachment` instead of through DELIVERY_VARIANTS.default, which was
    // handing out a w_1600 q_80 WEBP under a `.png` URL: lossy, resized, and
    // mislabelled, from a master intended for print. The reasoning and the
    // measurements are with the constants in src/lib/legacyTransforms.mjs.
    //
    // ⚠ THIS IS THE SAME THREE-RULE CHAIN `rulesFor` EMITS PER ROOT, IN THE
    // SAME ORDER, WITH ONE TRANSFORM SWAPPED. That is the whole change, and
    // the shape is copied deliberately rather than reduced to just the
    // catch-all: the substitution rule and the RAW rule normally precede the
    // image catch-all for every root, so omitting them here would not "leave
    // those cases alone" — being listed FIRST, the catch-all would claim them
    // and send a `&`-bearing name or a PDF to image/upload, which answers 400.
    // Their behaviour is therefore IDENTICAL to today; only the last rule
    // differs. The derivative pair is not copied because it is scoped to
    // `${FILES_DIR}/styles/`, which no brand-original prefix is under.
    //
    // ⚠ AND IT IS SCOPED TO THE CANONICAL PATH BY ORDER, NOT BY PATTERN.
    // These sources have no `at` prefix, so `/_img/w800/files/ci/…` cannot
    // match them — and they are listed AFTER the variant rules, which claim
    // that form first. /logo-page depends on exactly this: it previews the
    // 8000x4500 wallpaper through `/_img/w800/` at 14,286 B while its download
    // button points at the canonical path and must get all 4,846,891 B. Moving
    // this block above the variant rules would silently turn that preview into
    // a 4.6 MB attachment.
    const brandOriginalRules = BRAND_ORIGINAL_PREFIXES.flatMap((root) => [
      {
        source: `/${root}/:rest(.*${substitutedChars}.*)`,
        destination: `/legacy-file/${root}/:rest`,
      },
      {
        source: `/${root}/:rest(.*\\.(?:${rawExt}))`,
        destination: `${base}/raw/upload/${prefix}/${root}/:rest`,
      },
      {
        source: `/${root}/:rest*`,
        destination: image(ATTACHMENT_TRANSFORM, `${root}/:rest*`),
      },
    ]);

    // ── PAGE CATALOGS: ONE NARROW RULE, SERVED FROM BLOB ──────────────────
    //
    // Program/skill catalogs (catalogPdf) live on Blob at
    // `page-catalogs/<kind>-<key>-catalog.pdf`, every size. Their PUBLIC URL
    // is unchanged — `/files/catalog/<kind>-<key>-catalog.pdf`, stored on every
    // config row — and this rule maps it onto Blob.
    //
    // ⚠ ORDER IS LOAD-BEARING: FIRST, before every /files/ Cloudinary rule,
    // which would otherwise claim the path (first match wins) and serve the
    // stale Cloudinary copy. ⚠ AND IT IS NARROW ON PURPOSE: /files/catalog/
    // is also an ordinary /admin/media category, and a file there that is not
    // `<program|skill>-…-catalog.pdf` must keep reaching Cloudinary. The
    // pattern is built from CATALOG_KINDS in src/lib/pageCatalogPaths.mjs,
    // the same module catalogTarget() names files with. Inert without
    // BLOB_PUBLIC_BASE, like the rules below.
    const pageCatalogs = pageCatalogRewrites(blobBase);

    return [
      ...pageCatalogs,
      ...webrootDocuments,
      ...blobFiles,
      // Named variants first: `/_img/w800/sites/…` must not be eaten by the
      // default rules, which would treat `_img` as an unknown root and miss.
      ...Object.entries(DELIVERY_VARIANTS)
        .filter(([name]) => name !== 'default')
        .flatMap(([name, transform]) => rulesFor(`${VARIANT_PREFIX}/${name}`, transform)),
      // After the variants, before the default rules. Both halves of that are
      // load-bearing — see the block note above.
      ...brandOriginalRules,
      ...rulesFor('', DELIVERY_VARIANTS.default),
    ];
  },

  async headers() {
    const securityHeaders = [
      // Start CSP in Report-Only mode first — switch to enforcing after
      // verifying no violations in Vercel logs (change key to
      // 'Content-Security-Policy' when ready to enforce).
      {
        key: 'Content-Security-Policy-Report-Only',
        value: [
          "default-src 'self'",
          "img-src 'self' https://res.cloudinary.com https://ddva7xvdt.res.cloudinary.com https://9expert-cdn.s3.ap-southeast-1.amazonaws.com https://www.9experttraining.com https://9experttraining.com https://9exp-sec.com https://msdb.9expert.app https://i.ytimg.com https://cdn.jsdelivr.net https://www.googletagmanager.com https://www.google-analytics.com https://www.google.com https://www.google.co.th https://googleads.g.doubleclick.net https://www.googleadservices.com https://www.facebook.com data: blob:",
          "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.omise.co https://www.youtube.com https://www.googletagmanager.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://connect.facebook.net https://bzrcdn.openai.com",
          "style-src 'self' 'unsafe-inline'",
          "font-src 'self' data:",
          "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
          // https://vercel.com — the Blob CLIENT upload (admin page catalogs,
          // webroot documents) PUTs to `https://vercel.com/api/blob`: read off
          // @vercel/blob's `defaultVercelBlobApiUrl`, not guessed.
          "connect-src 'self' https://vercel.com https://api.omise.co https://9exp-sec.com https://msdb.9expert.app https://res.cloudinary.com https://www.google-analytics.com https://analytics.google.com https://www.googletagmanager.com https://googleads.g.doubleclick.net https://www.google.com https://www.google.co.th https://region1.google-analytics.com https://stats.g.doubleclick.net https://connect.facebook.net https://www.facebook.com https://bzrcdn.openai.com https://bzr.openai.com",
          "media-src 'self' blob:",
          "frame-ancestors 'self'",
          "base-uri 'self'",
          "form-action 'self'",
        ].join('; '),
      },
      { key: 'X-Frame-Options',          value: 'SAMEORIGIN' },
      // ENFORCED, and ONLY this directive (security round 2, X10). The full CSP
      // above stays Report-Only; this separate header makes the framing rule
      // binding in browsers that prefer frame-ancestors over X-Frame-Options.
      // No other enforced Content-Security-Policy exists (checked: this file,
      // middleware, vercel.json), so nothing combines with it restrictively.
      { key: 'Content-Security-Policy',  value: "frame-ancestors 'self'" },
      { key: 'X-Content-Type-Options',   value: 'nosniff' },
      { key: 'Referrer-Policy',          value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy',       value: 'camera=(), microphone=(), geolocation=()' },
      {
        key: 'Strict-Transport-Security',
        value: 'max-age=63072000; includeSubDomains; preload',
      },
    ];

    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
      // ── DOCUMENTS ARE HELD OUT OF THE EDGE CACHE. THIS IS LOAD-BEARING. ───
      //
      // Vercel returns HTTP 200 — not 206 — for a Range request served from a
      // cache HIT, with a correct Content-Range and a correct partial body. A
      // client that checks the status code then treats a 1.2 MB PDF as
      // complete and renders a truncated document. On a cache MISS the 206
      // passes through correctly.
      //
      // Holding documents out of the cache is therefore the fix, and it is
      // MEASURED to work: a ranged request on a migrated PDF returns 206 four
      // times running with this rule in place. Deleting it silently corrupts
      // large-PDF delivery for any client that streams — which is every
      // browser's built-in PDF viewer, because they read the header, seek to
      // the xref table at the tail, and pull page 1 before downloading the
      // rest.
      //
      // The cost is that documents re-fetch Cloudinary on every request. That
      // is accepted: they are a small fraction of requests, and a truncated
      // contract PDF is not a bandwidth problem.
      {
        source: `/:rest(.*\\.(?:${NO_STORE_DOCUMENT_EXTENSIONS.join('|')}))`,
        headers: [
          { key: 'Cache-Control', value: 'private, no-store, max-age=0, must-revalidate' },
          { key: 'CDN-Cache-Control', value: 'no-store' },
          { key: 'Vercel-CDN-Cache-Control', value: 'no-store' },
        ],
      },
      /* ── A RANGED REQUEST IS NEVER CACHED ON THE LEGACY PATHS ─────────────
       *
       * ══ INCIDENT 2026-09-08. DELETING THIS RE-OPENS IT SILENTLY. ═════════
       *
       * Every article image on the site rendered as an empty grey box.
       * MEASURED on one derivative URL:
       *
       *   …/styles/max_850/public/articles/images/search-cowork-frontier.png
       *     (no query)        200, Content-Length 18004,  x-vercel-cache MISS
       *     ?itok=Nkjcaoh6    206, Content-Length   500,  x-vercel-cache HIT
       *                       Content-Range: bytes 0-499/18004  [5/5, deterministic]
       *     ?itok=…&cb=RAND   200, Content-Length 18004,  MISS
       *
       * The origin was correct every time it was actually reached. At some
       * earlier point a request carrying `Range` hit that URL, the edge stored
       * the 206 under that cache key, and Cloudinary's own
       * `Cache-Control: public, no-transform, max-age=2592000` — 30 days, set
       * upstream, not by us — kept serving 500 bytes of a PNG to everyone.
       *
       * Two properties made it site-wide rather than a curiosity:
       *   · Drupal derivatives carry a FIXED `?itok=<hmac>` per file, and the
       *     edge keys on the full URL, so every visitor shares ONE cache key.
       *     One poisoned entry takes down one image for the whole world.
       *   · Sending `Cache-Control: no-cache` / `Pragma: no-cache` on the
       *     request still returned the poisoned 206 — the edge ignores request
       *     cache headers, so NO END USER COULD CLEAR THIS THEMSELVES. It took
       *     a full CDN purge on the Vercel project.
       *
       * ── WHY THIS SHAPE, AND NOT THE OBVIOUS ONES ────────────────────────
       * `no-store` unconditionally on these paths would work and is rejected
       * on cost: it pushes every article image to Cloudinary on every request,
       * on a plan where bandwidth is 67.8% of spend. Gating on `has: range`
       * keeps the cache for the traffic that matters — a real visitor sends no
       * Range header and is untouched by this rule — and withholds it only
       * from the requests that can poison it. On these paths a Range request
       * is a crawler, a scanner, a link-preview bot or a download manager;
       * the file types where ranging is legitimate (pdf, xlsx, zip, mp3 …)
       * are already held out of the cache by the rule above.
       *
       * ── SCOPED BY PATH, DELIBERATELY, NOT BY EXTENSION ──────────────────
       * The rule above is keyed on an extension LIST, which only protects what
       * someone remembered to add to it. Matching the legacy roots as whole
       * paths closes every class in one move — the transformed images, `svg`
       * and `gif`, and the `txt`/`csv`/`rtf` raw documents that are
       * deliberately absent from NO_STORE_DOCUMENT_EXTENSIONS — and keeps
       * closing them for file types nobody has thought of yet.
       *
       * ── IT COVERS THE RESOLVER ROUTE TOO, AND THAT IS NOT INCIDENTAL ────
       * `headers()` matches the INCOMING request path, so a substitution-
       * carrying path rewritten to /legacy-file/… is matched here by the URL
       * the client asked for. That route needs it: proxyUpstream propagates a
       * 206 verbatim, by design, and its default `s-maxage=86400` invites the
       * shared cache to keep it for 24 hours. Same defect, shorter window.
       * `export const dynamic = 'force-dynamic'` does NOT prevent it — that
       * governs Next's route cache, not the CDN.
       *
       * ⚠ WHAT BREAKS IF THIS IS DELETED: nothing, visibly, for as long as no
       * bot happens to send a Range request. Then one image — or every image
       * sharing a poisoned derivative — serves a truncated body to every
       * visitor for up to 30 days, and no user-side action can clear it.
       */
      ...LEGACY_ROOTS.flatMap((root) => [`/${root}/:path*`, `${VARIANT_PREFIX}/:variant/${root}/:path*`])
        .map((source) => ({
          source,
          has: [{ type: 'header', key: 'range' }],
          headers: [
            // BOTH, deliberately: they are read by different layers and this is
            // not the place to find out which one the platform honoured.
            { key: 'CDN-Cache-Control', value: 'no-store' },
            { key: 'Vercel-CDN-Cache-Control', value: 'no-store' },
          ],
        })),

      // ── llms.txt / llms-full.txt: PLAIN TEXT, DECLARED UTF-8 ───────────────
      //
      // Static files in public/, supplied as-is. Both are Thai, and a browser
      // that is not told the charset renders them as mojibake, so it is stated
      // here rather than left to the server's guess. Two literal sources, no
      // pattern: the site root is where every page lives.
      //
      // ADDITIVE: the `/:path*` entry above still matches these paths, and Next
      // applies every matching entry, so the security headers are kept. This
      // entry sets no key that one sets. No X-Robots-Tag: indexing is left alone.
      ...['/llms.txt', '/llms-full.txt'].map((source) => ({
        source,
        headers: [{ key: 'Content-Type', value: 'text/plain; charset=utf-8' }],
      })),

      // ── REMOVED: the `public` Cache-Control override on legacy image paths ─
      //
      // It attempted to recover the edge cache for f_auto by overriding
      // Cloudinary's `private` from our side. Measured on a preview: it does
      // not work. x-vercel-cache stayed MISS on all four fetches while the
      // response the BROWSER saw said `public, max-age=2592000` — so the only
      // thing the override changed was that browsers were told to cache a
      // content-negotiated response for 30 days with no `Vary`, which is a
      // correctness hazard and not a saving.
      //
      // Vercel decides from the UPSTREAM header, which we cannot override. The
      // actual fix was to stop asking for a negotiated response at all: see
      // src/lib/legacyTransforms.mjs. Fixed transformations come back `public`
      // with no `Vary` and cache normally, so nothing needs to be overridden.

      // ── Link: rel="canonical" on every current outline PDF (D33) ──────────
      // Google ranked outline PDFs above the course pages they describe. The
      // header names the page the PDF belongs to. One exact-path rule per file,
      // from the GENERATED manifest (npm run outline-canonicals) — the /files/
      // rewrite has no handler that could set a header. The origin is
      // siteConfig.url's expression (src/config/site.js cannot be imported
      // here); test/pure/outlineCanonicals pins that the two agree.
      ...outlineCanonicalHeaders(OUTLINE_CANONICALS, outlineCanonicalOrigin()),
    ];
  },
};

export default nextConfig;
