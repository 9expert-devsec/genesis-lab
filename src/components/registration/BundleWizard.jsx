'use client';

import { useState, useEffect, useCallback } from 'react';
// ADDED beside the statement above rather than folded into it — the standing
// rule in this repo. The per-course pick control and its preselection rule.
import { BundleRoundPicks, initialBundlePicks } from './BundleRoundPicks';
// Submit is gated on the SAME function the server runs, never on a local
// 'every item has something' count — see picksOk.
import { validateBundlePicks } from '@/lib/pageBuilder/bundleRoundChoice';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, Loader2 } from 'lucide-react';

import {
  bundleRegistrationSchema,
  bundleRegistrationDefaults,
} from '@/lib/schemas/register-bundle';
import { CoordinatorFields } from '@/components/registration/CoordinatorFields';
import { AttendeesList } from '@/components/registration/AttendeesList';
import { InvoiceFields } from '@/components/registration/InvoiceFields';
import {
  AttendeeListView,
  InvoiceView,
  ReadOnlyRow,
  Section,
} from '@/components/registration/PreviewRows';
import { RegistrationStepper } from '@/components/registration/RegistrationStepper';
// ADDED beside the statement above rather than folded into it — the standing
// rule in this repo. The package summary is rendered HERE now, not handed in
// as a server node: its round lines follow the applicant's picks, which are
// this component's state. See `summaryLines`.
import { BundleSummary } from '@/components/registration/BundleSummary';
import { StepComplete } from '@/components/registration/RegisterWizard';
import { consentFanOut } from '@/components/payment/consent';
// ADDED beside the statement above rather than folded into it — the standing
// rule in this repo. PREVIEW MODE: the flag this wizard forwards on its POST,
// and the two places it must say so out loud.
import {
  PREVIEW_PARAM,
  BUNDLE_PREVIEW_SUBMIT,
  BUNDLE_PREVIEW_SUCCESS_TITLE,
  BUNDLE_PREVIEW_SUCCESS_BODY,
} from '@/lib/registration/bundlePreview';
import {
  BUNDLE_CLOSED_MESSAGE,
  BUNDLE_NO_ROUNDS_MESSAGE,
  BUNDLE_UNAVAILABLE_MESSAGE,
} from '@/lib/pageBuilder/bundleRegistration';
import { isSilentRefusal } from '@/lib/registration/bundleRequest';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { BundleTermsModal } from '@/components/registration/BundleTermsModal';
import { withAttribution } from '@/lib/attribution/attributionStore';
import { trackRegisterBundle } from '@/lib/analytics/conversions';
import { BUNDLE_TERMS_TITLE } from '@/lib/registration/bundleTerms';
import { HoneypotField, readHoneypot } from '@/components/forms/HoneypotField';
// รู้จัก 9Expert จากช่องทางใด: one control, one rule, one display text. The
// Bundle Promotion column of the marketing report reads it from every leg.
import { ReferralSourceFormField, withReferralSourceRequired } from '@/components/registration/ReferralSourceField';
import {
  REFERRAL_MESSAGES,
  REFERRAL_SOURCE_QUESTION,
  formatReferralSource,
  isReferralSourceComplete,
} from '@/lib/registration/referralSource';

/**
 * Keyed to THIS form and version. The pair is stored inside the payload and
 * checked on rehydrate — see `matchesPair` — so a draft left over from a
 * different bundle cannot be poured into this one's fields.
 */
const STORAGE_KEY = 'registration-bundle-v1';

// The server schema accepts a missing referral answer (old tabs); the form
// does not. Built once — see withReferralSourceRequired.
const bundleFormResolver = withReferralSourceRequired(zodResolver(bundleRegistrationSchema));
const FORMDATA_KEY = 'registration-bundle-formdata-v1';
const RESULT_KEY = 'registration-bundle-result-v1';
/**
 * THE PICKS, AND THEY HAVE TO BE STORED FOR THE SAME REASON THE FORM IS.
 *
 * Round picking is its own ROUTE now, so moving from it to the form unmounts
 * this component and clears its state — and `initialBundlePicks` would then
 * re-seed only the single-pickable-round courses, silently throwing away every
 * choice an applicant made on a multi-round one. Pressing back would show them
 * an empty picker.
 */
const PICKS_KEY = 'registration-bundle-picks-v1';

/**
 * ── FOUR STEPS, AND THE FIRST ONE IS THE DECISION ─────────────────────────
 * Round picking used to be a block at the top of the form. It is a separate
 * question from "who is coming and where do we send the quotation" — it decides
 * WHAT is being quoted — and it was asked in the same breath, above a long
 * form, with the summary beside it already naming rounds nobody had chosen.
 *
 * So it is step 1, the form is step 2, and the two screens that followed keep
 * their order and their names. The labels are passed to the shared stepper
 * rather than taught to it: see the note there.
 */
const BUNDLE_STEPS = ['เลือกรอบ', 'กรอกข้อมูล', 'ตรวจสอบ', 'สำเร็จ'];
const LAST_STEP = BUNDLE_STEPS.length;

/**
 * THE BUNDLE QUOTATION WIZARD.
 *
 * ══ IT IS FOUR ROUTES NOW, AND THIS REPLACES THE NOTE THAT SAID OTHERWISE ═
 *
 * `BundleRegisterForm` used to say, at length, that this flow was deliberately
 * ONE page with a confirm state — "one entry point and one submission, so it is
 * one page … fewer moving parts, and nothing to rehydrate because nothing
 * navigates". That reasoning was sound for the form it described and it is now
 * FALSE, so it is replaced rather than amended: a stale rationale is worse than
 * none, because the next reader trusts it.
 *
 * WHAT CHANGED THE PREMISE. The round asked for the three-step shell the
 * ordinary public registration has — กรอกข้อมูล / ตรวจสอบ / สำเร็จ — with a
 * real review step between filling the form and sending it. A stepper whose
 * steps are not URLs is a stepper in appearance only: the back button is not
 * decoration on a form someone fills in from a phone, and "ตรวจสอบ" that cannot
 * be arrived at, left, and returned to is a label rather than a step.
 *
 * AND THEN A FOURTH WENT IN FRONT: เลือกรอบ. Picking a round per course was a
 * block at the top of the form, which put the decision about WHAT is being
 * quoted in the same breath as the contact, attendee and invoice fields. It is
 * step 1 now; see BUNDLE_STEPS.
 *
 * WHAT THAT COSTS, STATED RATHER THAN DISCOVERED. Each step is its own route,
 * so the server re-resolves the bundle on every step — four times across a
 * completed flow instead of once. That is accepted deliberately: the resolve is
 * two awaited calls (`getPublishedPageBuilderPageById`, then
 * `resolveSectionData`), it is the same work the landing page already did, and
 * the alternative — trusting the client to carry the package across steps — is
 * exactly what the route's own header refuses to do, on the grounds that the
 * pair in the URL is a lookup key and nothing else. A round that rolls off
 * between step 1 and step 3 SHOULD change what the customer is shown.
 *
 * ══ THE MACHINERY IS THE WIZARD'S, NOT NEW ═════════════════════════════════
 *
 * Three pieces, all of them the shapes RegisterWizard and InhouseWizard already
 * use, and deliberately nothing beyond them:
 *
 *   1. sessionStorage rehydration — each step is a route, so navigating
 *      remounts this component and clears React state. The draft, the confirmed
 *      payload and the result live in storage.
 *   2. a remount guard — landing on a step without the data it needs returns
 *      to the step that produces it, with the query string intact. The picks
 *      are part of that data now and are stored for exactly that reason, so a
 *      back-button return to the picker is not an empty screen.
 *   3. `?page=&section=` preserved across every step, by building step hrefs
 *      from `searchParams` rather than from a remembered pair.
 *
 * ══ WHAT IS STILL ABSENT ═══════════════════════════════════════════════════
 *
 * NO ยืนยันรอบอบรม reveal, no `AttendanceModeSelector`, and none of the
 * wizard's `?class=` notices.
 *
 * THERE IS A ROUND PICKER, and the sentence that used to stand here said
 * otherwise — "a bundle's rounds are chosen by the author and there is no
 * single round for the customer to pick". That was true of the bundle this
 * component was written for and is now FALSE: an author offers SEVERAL rounds
 * per course and the customer picks one, under a sequence rule when the
 * package is ordered. It is replaced rather than amended, because the next
 * reader trusts it.
 *
 * One person still attends every course in the package, so there is no
 * per-course attendee UI — and the summary block says "N หลักสูตร", counting
 * COURSES, for that reason.
 *
 * NO PAYMENT. `bundleRegistrationSchema` carries no `paymentMethod` and no
 * `omiseToken`, so there is nothing to render and nothing a client could send.
 * That is also why the stepper is not told `takesPayment`: its step 3 says
 * plainly `ตรวจสอบ`, never `ตรวจสอบและดำเนินการ`, because there is no payment
 * to proceed to and promising one is a promise this screen cannot keep. The
 * label is spelled in BUNDLE_STEPS now rather than derived from the flag,
 * which cannot change what it means.
 *
 * ══ THE CONSENT IS ON THE REVIEW STEP, WHERE THE REVIEW IS ════════════════
 *
 * It moved off the form and onto the review screen, which is where both of the
 * public wizard's step-2 surfaces put it: a customer confirms after checking,
 * not before. Still one checkbox on screen and four flags on the wire through
 * `consentFanOut`, so a bundle's audit record is the same shape as every other
 * registration's. It keeps the QUOTATION wording and does not adopt
 * ReviewAndPayStep's, which points at payment terms a quotation does not have.
 *
 * @param {object} o
 */
export function BundleWizard({
  pageId,
  sectionId,
  /*
    `bundleName` and `courseCount` USED TO BE HERE. Their only reader was the
    bundle-specific `closing` on the success screen, and that closing is gone —
    so they are gone with it rather than left as props nobody reads. An unused
    prop is a field with no reader, which is the thing this project keeps out;
    and a prop that is still threaded from the server page reads, to the next
    person, as a fact this component needs.
  */
  step = 1,
  basePath = '/registration/bundle',
  /**
   * ── A DRY RUN, NOT A REGISTRATION ────────────────────────────────────
   * Decided by the SERVER half, which authorised it against the preview
   * cookie; this component is told, never asks. It changes three things and
   * deliberately nothing else: the POST carries the flag, the submit button
   * says what it will do, and the success screen says what did not happen.
   *
   * The step LINKS need no change — `stepHref` rebuilds the query from
   * `searchParams`, so the flag rides along with the pair for free. Were it
   * rebuilt from props instead, step 2 would silently drop back to the
   * published bundle, which is the bug that shape already prevents.
   */
  preview = false,
  /**
   * ── THE SUMMARY IS DATA NOW, NOT A SERVER-RENDERED NODE ──────────────
   * It used to arrive as `summary`, a `<BundleSummary>` element the route
   * built. That worked while the block showed a round per course decided by
   * the AUTHOR — and it was the mechanism of the defect this round removes:
   * the server picked a default round with `chooseItemRound` and the card
   * printed it as `รอบอบรม 12-13 พ.ย.` while both pickers still read
   * "— เลือกรอบ —". The customer was shown a round they had not chosen,
   * beside the control for choosing it.
   *
   * A round line that follows the PICK cannot be rendered on the server,
   * because the pick is this component's state. So the route hands over the
   * lines as plain data — one entry per course, with every offered round's
   * label keyed by its id — and this component chooses which to show.
   *
   * THE CLOCK STILL DOES NOT CROSS. Every label in `roundsById` was written
   * by `formatRoundDays` on the server from the single threaded
   * `todayKey`/`currentYear` pair. Nothing here formats a date; this picks a
   * string out of a map. That is the invariant BundleSummary's own header
   * states, and it is why the data is labels rather than raw rounds.
   */
  summaryLines = null,
  listPrice = null,
  netPrice = null,
  /**
   * ── THE PICK INPUTS, FROM THE SERVER ──────────────────────────────────
   * The stored items, the live status map and today's Bangkok date. The pure
   * core runs over them IN THE BROWSER so the option list re-decides itself
   * as the applicant chooses — see BundleRoundPicks for why a precomputed
   * list could not work under the sequence rules.
   *
   * 'today' comes from the server's siteTodayKey() rather than the device
   * clock: a visitor whose laptop is a day out must not be shown a different
   * set of deadlines from the one the server will enforce.
   */
  pickItems = null,
  sequential = false,
  liveStatusById = null,
  today = '',
  courseTitleByItemId = null,
  /**
   * Where step 1's footer link goes, or NULL meaning render no link.
   *
   * Resolved on the server by `publicPageHref` from the page document this
   * route already fetched — no extra read — and null whenever that document's
   * own public URL would not resolve, which is reachable: a page can be
   * `status: 'published'` and still past its publish window, in which case the
   * quotation form renders and the promotion page it came from 404s. A link
   * that 404s is worse than no link, so the footer draws none.
   */
  backHref = null,
}) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [currentStep, setCurrentStep] = useState(step);
  const [formData, setFormData] = useState(null);
  const [restoredFromStorage, setRestoredFromStorage] = useState(null);
  const [hydrated, setHydrated] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  /**
   * A REFUSAL THAT ARRIVED AT SUBMIT TIME, which is a real and ordinary state:
   * the page resolved the bundle when it rendered, and a round can roll off, an
   * author can close the bundle, or the page can be unpublished while the form
   * sits open in a tab. The server re-resolves on the way in and says so, and
   * this is where that answer is shown.
   *
   * Kept apart from `error` because the two mean different things: `error` is
   * "the request failed, try again", and this is "the thing you were asking for
   * is not available any more", which retrying cannot fix.
   */
  const [refused, setRefused] = useState(null);

  /**
   * itemId → roundId. Seeded with the single-pickable-round preselections,
   * and only once hydrated: initialBundlePicks runs the same rules the
   * options do, so seeding during SSR and again on mount would be two
   * renders that disagree.
   */
  const [picks, setPicks] = useState({});
  const [clearedPicks, setClearedPicks] = useState([]);
  /** Per-item reasons from a 409, keyed by itemId. */
  const [pickErrors, setPickErrors] = useState(null);
  const [picksSeeded, setPicksSeeded] = useState(false);
  const [consented, setConsented] = useState(false);

  /**
   * Seed the preselections once, on the client, after hydration.
   *
   * A bundle with nothing to pick (no items threaded, i.e. a legacy render)
   * seeds nothing and picksOk stays true — the server derives the picks for
   * a single-round bundle, so an older open tab keeps working.
   */
  useEffect(() => {
    /*
      `hydrated` IS THE NEW GUARD AND IT IS LOAD-BEARING. The storage effect
      below restores the picks an applicant already made and sets both
      `picksSeeded` and `hydrated`; effects run in declaration order within one
      commit, so without this condition THIS effect would run first — with
      `picksSeeded` still false — and overwrite the restored picks with the
      preselections before anything had a chance to load them.
    */
    if (!hydrated || picksSeeded || !Array.isArray(pickItems) || !pickItems.length) return;
    setPicks(initialBundlePicks({ items: pickItems, sequential, liveStatusById, today }));
    setPicksSeeded(true);
  }, [hydrated, picksSeeded, pickItems, sequential, liveStatusById, today]);

  /**
   * ── SUBMIT IS GATED ON THE SAME FUNCTION THE SERVER RUNS ───────────────
   * validateBundlePicks, not a local 'every item has something' check. A
   * count would pass a complete set that breaks the sequence, and the
   * applicant would meet a 409 the form could have prevented.
   *
   * No items threaded → true. That is the legacy path, and it is the
   * server's job to derive and check those picks, not this component's to
   * block them.
   */
  const picksOk =
    !Array.isArray(pickItems) || !pickItems.length
      ? true
      : validateBundlePicks({ items: pickItems, sequential, liveStatusById, picks, today }).ok;

  /**
   * ── A COURSE SHOWS ITS ROUND ONLY ONCE THE ROUND IS PICKED ──────────────
   * `dates` and `type` are null until then, and BundleSummary draws
   * ยังไม่ได้เลือกรอบ in place of the date line and nothing at all in place of
   * the delivery line. There is no default round to fall back to and there
   * must not be one: a card that names a round the customer did not choose is
   * the defect this replaces, and the honest state of an unpicked course is
   * that it has no round.
   *
   * A LEGACY RENDER — no `summaryLines` threaded — shows nothing, which is
   * what it showed before this prop existed.
   */
  const visibleSummaryLines = (Array.isArray(summaryLines) ? summaryLines : []).map((line) => {
    const roundId = String(picks?.[line.itemId] ?? '');
    const round = roundId ? (line.roundsById?.[roundId] ?? null) : null;
    return { ...line, dates: round?.dates ?? null, type: round?.type ?? null };
  });

  const summary = (
    <BundleSummary lines={visibleSummaryLines} listPrice={listPrice} netPrice={netPrice} />
  );

  const handlePicksChange = (next, cleared) => {
    setPicks(next);
    setClearedPicks(Array.isArray(cleared) ? cleared : []);
    // A fresh choice supersedes whatever the server last refused.
    setPickErrors(null);
  };

  /**
   * A stored payload belongs to THIS bundle or it is discarded. The wizard
   * checks `courseId`; a bundle's identity is the PAIR, and half of it matching
   * is not a match — two sections on one page are two different packages.
   */
  const matchesPair = useCallback(
    (saved) => saved?.pageId === pageId && saved?.sectionId === sectionId,
    [pageId, sectionId],
  );

  const stepHref = useCallback(
    (n) => {
      // From `searchParams`, never from the props: the pair reaches every step
      // through the URL, and rebuilding it from remembered values is how a
      // step-2 link ends up naming a different package than step 1.
      const params = new URLSearchParams(searchParams.toString());
      const q = params.toString();
      return `${basePath}/step-${n}${q ? `?${q}` : ''}`;
    },
    [basePath, searchParams],
  );

  useEffect(() => {
    setCurrentStep(step);
  }, [step]);

  useEffect(() => {
    let draft = null;
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (matchesPair(parsed)) draft = parsed;
        else sessionStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // ignore corrupted storage
    }
    setRestoredFromStorage(draft);

    try {
      const rawForm = sessionStorage.getItem(FORMDATA_KEY);
      if (rawForm) {
        const parsed = JSON.parse(rawForm);
        if (matchesPair(parsed)) setFormData(parsed);
        else sessionStorage.removeItem(FORMDATA_KEY);
      }
    } catch {
      // ignore corrupted storage
    }

    /*
      THE PICKS, RESTORED BEFORE THE PRESELECTIONS GET A CHANCE TO RUN. Same
      pair check as the draft: a set of picks belongs to THIS package or it is
      discarded, because a roundId from another bundle names a round this one
      does not offer and the server would refuse it with no way for the
      applicant to see why.
    */
    try {
      const rawPicks = sessionStorage.getItem(PICKS_KEY);
      if (rawPicks) {
        const parsed = JSON.parse(rawPicks);
        if (matchesPair(parsed) && parsed.picks && typeof parsed.picks === 'object') {
          setPicks(parsed.picks);
          setPicksSeeded(true);
        } else sessionStorage.removeItem(PICKS_KEY);
      }
    } catch {
      // ignore corrupted storage
    }

    if (step === LAST_STEP) {
      try {
        const rawRes = sessionStorage.getItem(RESULT_KEY);
        if (rawRes) {
          const saved = JSON.parse(rawRes);
          if (saved?.result && matchesPair(saved)) {
            setResult(saved.result);
            if (saved.formData) setFormData(saved.formData);
          }
        }
      } catch {
        // ignore corrupted storage
      }
    } else if (step === 1) {
      // Fresh start on step 1 — drop any stale success result, so a customer
      // who begins a second request does not carry the first one's reference
      // number to the end of it.
      try {
        sessionStorage.removeItem(RESULT_KEY);
      } catch {}
    }

    setHydrated(true);
  }, [step, matchesPair]);

  /**
   * The picks follow the applicant across the step routes. Written on every
   * change rather than on navigation, because a change is the only moment the
   * value is known to be theirs — a write on the way out of step 1 would miss
   * a back-button exit, which is exactly the navigation this exists for.
   */
  useEffect(() => {
    if (!hydrated) return;
    try {
      sessionStorage.setItem(PICKS_KEY, JSON.stringify({ picks, pageId, sectionId }));
    } catch {}
  }, [hydrated, picks, pageId, sectionId]);

  /**
   * THE REMOUNT GUARD. A refresh or a deep link to a later step without the
   * data that step needs goes back to the step that produces it, keeping the
   * query params so the bundle is still the one they came for.
   *
   * THE PICKS GATE STOPS AT STEP 3, DELIBERATELY. Step 4 is the success
   * screen, and the picks are cleared from storage the moment the request is
   * accepted — so including it would seed the preselections, find them
   * incomplete, and bounce a customer off their own confirmation back to a
   * picker for a package they have already requested.
   */
  // A confirmed draft saved BEFORE the referral question existed has no answer.
  // The review step sends it back to the FORM — every typed field restores from
  // the same draft, the picks are untouched — where the question is flagged.
  const formDataReady = Boolean(formData) && isReferralSourceComplete(formData.referralSource);

  useEffect(() => {
    if (!hydrated) return;
    if ((currentStep === 2 || currentStep === 3) && !picksOk) router.replace(stepHref(1));
    else if (currentStep === 3 && !formDataReady) router.replace(stepHref(2));
    else if (currentStep === LAST_STEP && !result) router.replace(stepHref(1));
  }, [hydrated, currentStep, picksOk, formDataReady, result, router, stepHref]);

  /**
   * Step 1 → step 2. `picksOk` is the SAME gate the submit button runs, so a
   * set of picks that would be refused cannot leave this step.
   */
  const handlePicksNext = () => {
    setCurrentStep(2);
    router.push(stepHref(2));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleFormSubmit = (values) => {
    // The pair goes from the PROPS, not from the form state: they are the
    // page's own answer and nothing on screen may edit them.
    const data = { ...values, pageId, sectionId };
    setFormData(data);
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {}
    try {
      sessionStorage.setItem(FORMDATA_KEY, JSON.stringify(data));
    } catch {}
    setCurrentStep(3);
    router.push(stepHref(3));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  /** The review step's way back — to the FORM, which is what it reviews. */
  const handleBack = () => {
    setError(null);
    setCurrentStep(2);
    router.push(stepHref(2));
  };

  async function handleConfirm() {
    setSubmitting(true);
    setError(null);
    setRefused(null);
    try {
      /*
        THE FLAG RIDES ON THE URL, not in the body: the body is validated
        against the shared `bundleRegistrationSchema`, which every real
        submission goes through, and it should not grow a field one mode
        uses. The route reads it from its own request URL and then
        AUTHORISES it against the preview cookie — sending it here grants
        nothing by itself.
      */
      const endpoint = preview
        ? `/api/registration/bundle?${PREVIEW_PARAM}=1`
        : '/api/registration/bundle';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(withAttribution({
          ...formData,
          ...readHoneypot(),
          pageId,
          sectionId,
          /**
           * Sent only when this render actually has pick inputs. An older
           * open tab posts WITHOUT the key, and the route derives the picks
           * for a bundle whose every course offers one round — so omitting
           * it is a supported shape rather than a malformed one.
           */
          ...(Array.isArray(pickItems) && pickItems.length
            ? { picks: Object.entries(picks).map(([itemId, roundId]) => ({ itemId, roundId })) }
            : {}),
          consent: consentFanOut(consented),
        })),
      });
      const json = await res.json().catch(() => null);

      if (res.ok && json?.ok) {
        /*
          ONE event for the request, not one per leg. A preview run wrote
          nothing (`json.preview`), so it reports nothing.
        */
        if (!json.preview) {
          trackRegisterBundle({
            registrationId: json.requestId,
            bundleId: `${pageId}:${sectionId}`,
            courseCodes: json.courseCodes,
            attendeeCount: formData?.attendeesCount,
            value: typeof netPrice === 'number' ? netPrice : undefined,
            leadChannel: json.leadChannel,
          });
        }
        try {
          sessionStorage.removeItem(STORAGE_KEY);
        } catch {}
        try {
          sessionStorage.removeItem(FORMDATA_KEY);
        } catch {}
        // The picks go with them: a customer starting a second request must not
        // inherit the rounds of the one already sent.
        try {
          sessionStorage.removeItem(PICKS_KEY);
        } catch {}
        try {
          sessionStorage.setItem(
            RESULT_KEY,
            JSON.stringify({ result: json, formData, pageId, sectionId }),
          );
        } catch {}
        setResult(json);
        setCurrentStep(LAST_STEP);
        router.push(stepHref(LAST_STEP));
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      /**
       * ── A 409 ON THE PICKS GOES BACK TO STEP 1, NOT TO A DEAD END ───────
       * The world moved between opening the form and sending it: a round
       * filled, an admin closed one, or a deadline passed at midnight. That
       * is RECOVERABLE by choosing again, which makes it categorically
       * different from `bundle_refused` — the panel below, where the whole
       * promotion has gone and there is nothing to retry.
       *
       * So the applicant is returned to the pick step with the reason shown
       * on each affected course, and EVERYTHING ELSE THEY TYPED IS KEPT:
       * `formData` is untouched, so names, attendees, the invoice block and
       * the notes survive. Clearing the form to report a round change would
       * punish them for our staleness.
       *
       * The refused picks are also cleared from `picks`, so the applicant
       * cannot submit the same rejected round again by pressing confirm
       * twice — and the select shows the placeholder, which is the honest
       * state: they have no valid choice for that course yet.
       */
      if (json?.error === 'bundle_picks_invalid') {
        const errors = Array.isArray(json.errors) ? json.errors : [];
        const byItem = {};
        for (const e of errors) {
          const id = String(e?.itemId ?? '').trim();
          if (id) byItem[id] = String(e?.reason ?? '');
        }
        setPickErrors(byItem);
        setPicks((prev) => {
          const next = { ...prev };
          for (const id of Object.keys(byItem)) delete next[id];
          return next;
        });
        setClearedPicks([]);
        setCurrentStep(1);
        router.push(stepHref(1));
        return;
      }
      if (json?.error === 'bundle_refused') {
        setRefused(json.reason ?? 'unresolved_items');
        return;
      }
      setError(json?.message ?? 'ส่งคำขอไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    } catch {
      setError('เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setSubmitting(false);
    }
  }

  if (refused) return <BundleLateRefusal reason={refused} />;

  return (
    <div>
      {/* Honeypot (security round 2): invisible, unreachable, read on submit. */}
      <HoneypotField />
      {/*
        FOUR LABELS, PASSED IN. `takesPayment` is not passed and is ignored when
        `steps` is: a quotation never proceeds to a charge, so step 3 reads
        ตรวจสอบ, and the label is now spelled in BUNDLE_STEPS rather than
        derived from a flag this flow could never set true.
      */}
      <RegistrationStepper currentStep={currentStep} steps={BUNDLE_STEPS} />

      {/*
        ══ THE TWO-COLUMN SHELL, AND IT IS THE SAME ONE ON BOTH STEPS ═══════
        Taken from the masterclass registration, which is the only other
        Genesis flow that puts a summary card beside a form: the grid, the
        330px track, `lg:items-start`, and the sticky/hidden pair below are
        that page's, not a second arrangement invented here.

        STEPS 1, 2 AND 3 SHARE IT DELIBERATELY. They are adjacent screens in
        one wizard showing the SAME card, and a customer who moves from one to
        the next and finds the package has jumped from the right rail into the
        flow reads that as a bug rather than as a design. The masterclass makes
        the same call — both of its steps are two-column with a sticky right
        rail. There is no reason for them to differ that survives being said
        out loud, so they do not.

        AND ON STEP 1 IT IS DOING MORE THAN SHOWING. The card is where the
        picks LAND: every course reads ยังไม่ได้เลือกรอบ until one is chosen and
        then names the round. The decision and its consequence are on one
        screen, which is the whole reason the picker is a step of its own.

        The LAST step has no card: the request is sent, and re-showing what was
        requested beside a confirmation invites a second reading of a decision
        already made.

        WHAT WAS NOT COPIED: the masterclass's `pb-24 lg:pb-0`. That reserves
        room for its FIXED MOBILE BOTTOM BAR. This wizard has no such bar, so
        copying the padding would reserve 96px of empty space under every
        mobile screen for a thing that is not there.
      */}
      {currentStep !== LAST_STEP && (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_330px] lg:items-start">
          <div>
            {/*
              THE CARD ON NARROW WIDTHS: above the form, not below it. Below
              `lg` the grid collapses to one column and source order decides,
              so this copy is rendered first — and it should be. This is a
              QUOTATION: what the customer is asking for, and what it costs, is
              the thing they came to check, and burying it under a long form
              means the first screenful is a name field with no context. It is
              also where the masterclass puts its own card at this breakpoint.
            */}
            <div className="mb-6 lg:hidden">{summary}</div>

            {/*
              ── STEP 1: THE ROUNDS, AND NOTHING ELSE ON THE SCREEN ──────────
              This block used to sit above the form with `mb-6` under it. It is
              its own step now, so the margin goes with the neighbour it was
              separating this from, and the step owns a footer of its own.

              A BUNDLE WITH NOTHING TO PICK still renders this step, and that is
              a change: the old condition hid the block and left the form in
              place, which worked because they shared a screen. A legacy render
              — no `pickItems` threaded — would now show an empty first step, so
              `BundleStepPicks` draws the sentence that says so and its ถัดไป
              stays enabled, because `picksOk` is true for that case and the
              server derives those picks itself.
            */}
            {currentStep === 1 && hydrated && (
              <BundleStepPicks
                items={pickItems}
                sequential={sequential}
                liveStatusById={liveStatusById}
                today={today}
                picks={picks}
                onChange={handlePicksChange}
                cleared={clearedPicks}
                serverErrors={pickErrors}
                courseTitleByItemId={courseTitleByItemId}
                picksOk={picksOk}
                onNext={handlePicksNext}
                backHref={backHref}
              />
            )}

            {currentStep === 2 && hydrated && (
              <BundleStepForm
                pageId={pageId}
                sectionId={sectionId}
                initialValues={formData ?? restoredFromStorage}
                askReferral={Boolean(formData) && !formDataReady}
                onSubmit={handleFormSubmit}
                backHref={stepHref(1)}
                backLabel="กลับไปเลือกรอบ"
              />
            )}

            {currentStep === 3 && formDataReady && (
              <BundleStepReview
                data={formData}
                onBack={handleBack}
                onConfirm={handleConfirm}
                submitting={submitting}
                error={error}
                consented={consented}
                onConsentChange={setConsented}
                preview={preview}
              />
            )}
          </div>

          {/*
            The desktop rail. `lg:self-start` is what lets `lg:sticky` work at
            all inside a grid — a stretched item has nothing to stick within.
          */}
          <div className="hidden lg:block lg:sticky lg:top-24 lg:self-start">{summary}</div>
        </div>
      )}

      {currentStep === LAST_STEP && result && (
        /*
          ── NO REFERENCE NUMBER, AND NO BUNDLE-SPECIFIC CLOSING ─────────────
          This screen renders StepComplete's DEFAULTS: the
          PDF-within-3-working-days closing, and no reference line.

          THIS REVERSES AN EARLIER DECISION IN THIS SAME FILE'S HISTORY, on the
          product owner's ruling, and the old argument is written out here so it
          is not acted on again. That argument was: "a quotation is answered by
          a human days later, and the reference number is the customer's only
          handle on it". The premise is FALSE — the confirmation email carries
          the reference number, and the email is the copy a customer keeps. The
          screen was never the only source, so showing it here bought nothing
          that mattered and made this flow's success screen diverge from every
          other one for no reason that survives being stated.

          `showReference` NO LONGER EXISTS. This was its only caller, so once it
          stopped being passed it was a prop with no reader and was removed from
          StepComplete altogether. Putting the number back is therefore not a
          one-word edit here: it is a change to a shared component with two
          other live consumers, and it belongs to every flow at once rather than
          to this one alone. The reasoning about why the reference line stays
          commented out on those flows now lives at that block, in
          RegisterWizard's quote branch — read it there first.

          DO NOT RE-ADD `closing` HERE on the strength of the earlier reasoning
          either.

          `title` STAYS. The ruling named `closing` and `showReference`; the
          heading is not one of them, and ได้รับคำขอใบเสนอราคาแล้ว is a true
          sentence about a quotation request where the public flow's
          ขอบคุณสำหรับการลงทะเบียน would describe a registration.
        */
        /*
          IN PREVIEW THE EMAIL LINE IS WITHHELD, and that is not cosmetic.
          `StepComplete` renders "ทาง 9Expert ได้ส่งอีเมลยืนยันไปที่ …" when it
          is given an address, and in a dry run no mail was sent — the route
          returns before the send. Passing the address and only changing the
          heading would leave the one sentence on the screen that is false.
        */
        <StepComplete
          result={result}
          email={preview ? null : formData?.coordinator?.email}
          title={preview ? BUNDLE_PREVIEW_SUCCESS_TITLE : 'ได้รับคำขอใบเสนอราคาแล้ว'}
          closing={
            preview ? (
              <p
                data-testid="bundle-preview-success"
                className="mt-2 text-sm text-[var(--text-secondary)]"
              >
                {BUNDLE_PREVIEW_SUCCESS_BODY}
              </p>
            ) : null
          }
        />
      )}
    </div>
  );
}

/**
 * A refusal that arrives on SUBMIT, after the page already let the form open.
 *
 * The SAME sentences the page renders, from the same module. A silent reason
 * cannot reach here — the form only exists because the page resolved the bundle
 * — but if one ever did, it must not render as a blank panel, so it falls to the
 * unavailable wording rather than to nothing.
 *
 * Exported for the reason the steps are: `BundleWizard` itself cannot be
 * rendered in the test tier.
 */
export function BundleLateRefusal({ reason }) {
  let heading = BUNDLE_UNAVAILABLE_MESSAGE;
  if (reason === 'closed' && !isSilentRefusal(reason)) heading = BUNDLE_CLOSED_MESSAGE;
  if (reason === 'no_open_rounds') heading = BUNDLE_NO_ROUNDS_MESSAGE;
  return (
    <section
      data-testid="bundle-refused-late"
      data-reason={reason}
      className="rounded-9e-lg border border-dashed border-[var(--surface-border)] px-6 py-10 text-center"
    >
      <h2 className="text-lg font-bold text-[var(--text-primary)]">
        {heading}
      </h2>
      <p className="mt-3 text-sm text-[var(--text-secondary)]">
        แพ็กเกจนี้เปลี่ยนสถานะระหว่างที่คุณกรอกแบบฟอร์ม จึงยังไม่ได้บันทึกคำขอของคุณ
      </p>
      <Link
        href="/contact-us"
        className="mt-5 inline-block text-sm font-semibold text-9e-action underline underline-offset-2"
      >
        ติดต่อทีมขาย
      </Link>
    </section>
  );
}

// ── Step 1: the rounds ─────────────────────────────────────────────

/**
 * THE ROUND STEP: one card per course, its rounds as chips, and a ถัดไป that
 * will not move until the whole set is valid.
 *
 * ── IT IS THE CAREER-PATH PICKER, NOT A BUNDLE-SHAPED ONE ─────────────────
 * `BundleRoundPicks` draws `RoundPickCourseCard` / `RoundPickChip` from
 * components/registration/RoundPickCard — the career-path registration's own
 * card and chip. This repo had two controls for one decision (chips there, a
 * `<select>` per course here) and now has one.
 *
 * ── ถัดไป IS GATED ON `validateBundlePicks`, NOT ON A COUNT ───────────────
 * `picksOk` is computed by the wizard with the SAME function the server runs.
 * A local 'every course has something' count would let a complete set that
 * breaks the sequence through, and the applicant would meet a 409 two screens
 * later that this step could have prevented.
 *
 * EXPORTED for the render tier, which cannot reach it through the wizard: the
 * step is gated behind a `hydrated` flag set in an effect, and
 * renderToStaticMarkup never runs effects. Same reason BundleStepForm and
 * BundleStepReview are exported.
 */
export function BundleStepPicks({
  items,
  sequential = false,
  liveStatusById,
  today,
  picks,
  onChange,
  cleared = [],
  serverErrors = null,
  courseTitleByItemId = null,
  picksOk = false,
  onNext,
  backHref = null,
}) {
  const hasPicks = Array.isArray(items) && items.length > 0;

  return (
    <section data-testid="bundle-step-picks" className="space-y-6">
      {hasPicks ? (
        <BundleRoundPicks
          items={items}
          sequential={sequential}
          liveStatusById={liveStatusById}
          today={today}
          picks={picks}
          onChange={onChange}
          cleared={cleared}
          serverErrors={serverErrors}
          courseTitleByItemId={courseTitleByItemId}
        />
      ) : (
        /*
          THE LEGACY RENDER, SAID OUT LOUD. An open tab from before the pick
          inputs were threaded has nothing to choose here, and the server
          derives the picks for a bundle whose every course offers one round.
          An empty step with a live ถัดไป needs a sentence or it reads as a
          screen that failed to load.
        */
        <p
          data-testid="bundle-picks-none"
          className="rounded-9e-md border border-dashed border-[var(--surface-border)] px-4 py-8 text-center text-sm text-[var(--text-secondary)]"
        >
          แพ็กเกจนี้มีรอบอบรมกำหนดไว้แล้ว — ไม่ต้องเลือกรอบ
        </p>
      )}

      {hasPicks && !picksOk && (
        <p data-testid="bundle-picks-incomplete" className="text-xs font-bold text-amber-700">
          เลือกรอบให้ครบทุกหลักสูตรก่อนดำเนินการต่อ
        </p>
      )}

      {/* The step footer, in BundleStepForm's own shape — see the note there. */}
      <div
        className={cn(
          'flex items-center gap-4 pt-2',
          backHref ? 'justify-between' : 'justify-end',
        )}
        data-testid="bundle-step-nav"
      >
        {backHref && (
          <Link
            href={backHref}
            className="text-sm font-medium text-[var(--text-secondary)] hover:text-9e-action"
          >
            ← กลับไปดูโปรโมชัน
          </Link>
        )}
        <Button type="button" variant="cta" disabled={!picksOk} onClick={onNext}>
          ถัดไป
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    </section>
  );
}

// ── Step 2: the form ───────────────────────────────────────────────

/**
 * EXPORTED for the render tier only, which cannot reach it through the wizard:
 * step 1 is gated behind a `hydrated` flag set in an effect, and
 * renderToStaticMarkup never runs effects. Same reason RegisterWizard exports
 * StepForm and InhouseForm exports InhouseStepForm.
 *
 * ══ IT ASKS WHAT THE ORDINARY PUBLIC FORM ASKS ═════════════════════════════
 *
 * `CoordinatorFields`, `AttendeesList` and `InvoiceFields` are the SAME
 * components the public wizard renders, imported rather than copied, and
 * `bundleRegistrationSchema` reuses that form's zod parts. A bundle customer
 * and a course customer are asked the same questions and held to the same
 * rules, which is the only way the accumulated rulings inside those schemas
 * (the attendee/coordinator asymmetry, the English-only branch, the branch-code
 * handling) reach this form at all.
 */
export function BundleStepForm({
  pageId,
  sectionId,
  initialValues,
  onSubmit,
  backHref = null,
  /**
   * The words on the back link, because its DESTINATION changed and the words
   * were a fact about the old one. This step used to be the first screen and
   * `backHref` was the promotion page; the pick step is in front of it now, so
   * the wizard passes `stepHref(1)` and ← กลับไปเลือกรอบ. The default is kept
   * at the promotion wording so a render that still passes only a page link —
   * the render tier does — reads as it did.
   */
  backLabel = 'กลับไปดูโปรโมชัน',
  // True when the review step sent an old draft back: the question is flagged.
  askReferral = false,
}) {
  const {
    register,
    handleSubmit,
    control,
    watch,
    setValue,
    setError,
    // ADDED: the LIVE attendee values, which AttendeesList needs to resize its
    // row array without losing what is already typed in it.
    getValues,
    formState: { errors, isSubmitted },
  } = useForm({
    resolver: bundleFormResolver,
    defaultValues: { ...bundleRegistrationDefaults, ...(initialValues ?? {}), pageId, sectionId },
    mode: 'onSubmit',
  });

  // Sent back by a draft that predates the question: flag it AT the question
  // and bring it into view, once.
  useEffect(() => {
    if (!askReferral) return;
    setError('referralSource.channel', { type: 'referralSource', message: REFERRAL_MESSAGES.channelRequired });
    const timer = setTimeout(() => {
      document.querySelector('[data-section="referral-source"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <form className="space-y-8" onSubmit={handleSubmit(onSubmit)} noValidate>
      <CoordinatorFields register={register} errors={errors} isSubmitted={isSubmitted} />

      <AttendeesList
        control={control}
        register={register}
        watch={watch}
        setValue={setValue}
        getValues={getValues}
        errors={errors}
        isSubmitted={isSubmitted}
      />

      <InvoiceFields register={register} watch={watch} setValue={setValue} errors={errors} />

      <section className="rounded-9e-lg border border-[var(--surface-border)] bg-[var(--surface)] p-6">
        <ReferralSourceFormField control={control} setValue={setValue} />
      </section>

      <section className="rounded-9e-lg border border-[var(--surface-border)] bg-[var(--surface)] p-6">
        <h2 className="mb-4 text-base font-bold text-[var(--text-primary)]">หมายเหตุเพิ่มเติม</h2>
        <Label className="sr-only" htmlFor="bundle-notes">หมายเหตุ</Label>
        <Textarea
          id="bundle-notes"
          rows={3}
          placeholder="เช่น ต้องการใบเสนอราคาในนามบริษัท หรือวันที่ที่ต้องการให้ออกเอกสาร (ไม่เกิน 500 ตัวอักษร)"
          maxLength={500}
          {...register('notes')}
        />
        {errors.notes?.message && (
          <p className="mt-1 text-xs text-red-500">{errors.notes.message}</p>
        )}
      </section>

      {/*
        THE STEP FOOTER, in the public wizard's own shape: one row,
        `justify-between`, the way back on the LEFT as a quiet text link and the
        primary action on the RIGHT as a cta Button. Same container classes
        (`flex items-center gap-4 pt-2`) and the same link styling, so a
        customer moving between the two flows meets one convention.

        `justify-end` WHEN THERE IS NO LINK, rather than leaving the button to
        be pulled left by `justify-between` with a single child. The absent-link
        case is real — see `publicPageHref` — so its layout is chosen rather
        than inherited.

        The button says ตรวจสอบข้อมูล and not the wizard's ถัดไป. That is the
        one deliberate divergence: naming the step it leads to is this repo's
        settled house style for a primary action (see the registrations round
        that made exactly this change), and here it also distinguishes "go and
        check" from "send", which are two different buttons two screens apart.
      */}
      <div
        className={cn(
          'flex items-center gap-4 pt-2',
          backHref ? 'justify-between' : 'justify-end',
        )}
        data-testid="bundle-step-nav"
      >
        {backHref && (
          <Link
            href={backHref}
            className="text-sm font-medium text-[var(--text-secondary)] hover:text-9e-action"
          >
            ← {backLabel}
          </Link>
        )}
        <Button type="submit" variant="cta">
          ตรวจสอบข้อมูล
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    </form>
  );
}

// ── Step 3: the review ─────────────────────────────────────────────

/**
 * WHAT IS BEING REQUESTED, AND WHAT WAS TYPED — in that order.
 *
 * The courses, their rounds and the price are ABOVE this component, rendered by
 * the same `BundleSummary` the landing screen showed, because a review that
 * only echoes the form fields back is not a review of the request: it never
 * shows what is being bought. The sections below are the answers the customer
 * gave, read back through the same `ReadOnlyRow`, `AttendeeListView` and
 * `InvoiceView` the public wizard's step-2 screens use.
 *
 * ผู้ประสานงานเข้าอบรม is deliberately absent, matching `StepPreview`: the field
 * is still collected, still submitted and still drives the attendee-count maths
 * and the coordinator-as-attendee-#1 copy. It is this READ VIEW that omits it,
 * as the admin detail screen does.
 */
export function BundleStepReview({
  data,
  onBack,
  onConfirm,
  submitting,
  error,
  consented,
  onConsentChange,
  // A dry run. Only the button label changes here — the review itself shows
  // the same data a real submission would send, which is the point.
  preview = false,
}) {
  const coord = data.coordinator ?? {};

  /**
   * Purely presentational state — is the terms panel open — so it lives HERE
   * rather than in the wizard. Nothing above this component needs to know, and
   * nothing survives a step change: closing the panel is not a decision, and
   * `consented` (which IS one) stays where it was, owned by the wizard and
   * carried into the POST.
   */
  const [termsOpen, setTermsOpen] = useState(false);

  return (
    <div className="space-y-8">
      <Section title="ข้อมูลผู้ประสานงาน">
        <ReadOnlyRow
          label="ชื่อ-นามสกุล"
          value={`${coord.firstName ?? ''} ${coord.lastName ?? ''}`.trim()}
        />
        <ReadOnlyRow label="อีเมล" value={coord.email} />
        <ReadOnlyRow label="เบอร์โทร" value={coord.phone} />
        {coord.lineId && <ReadOnlyRow label="LINE ID" value={coord.lineId} />}
      </Section>

      <Section title={`ข้อมูลผู้เข้าอบรม (${data.attendeesCount} ท่าน)`}>
        <AttendeeListView data={data} />
      </Section>

      {data.invoice && (
        <Section title="ข้อมูลสำหรับออกใบเสนอราคา">
          <InvoiceView invoice={data.invoice} />
        </Section>
      )}

      <Section title={REFERRAL_SOURCE_QUESTION}>
        <p className="text-base text-[var(--text-primary)]">{formatReferralSource(data.referralSource)}</p>
      </Section>

      {data.notes && (
        <Section title="หมายเหตุ">
          <p className="whitespace-pre-wrap text-base text-[var(--text-primary)]">{data.notes}</p>
        </Section>
      )}

      <section className="rounded-9e-lg border border-[var(--surface-border)] bg-[var(--surface)] p-6">
        {/*
          ── THE TERMS TRIGGER SITS INSIDE THE <label>, AND THAT IS MEASURED ──
          The worry was that a <button> nested in a <label> would be activated by
          the LABEL as well as by itself, so that reading the terms would tick
          the consent box — agreement recorded from a customer who was still
          reading. That would be a defect, not a styling detail.

          IT DOES NOT HAPPEN. Measured on this page with a REAL mouse press
          through CDP, both probes scrolled into view first:

            <button> appended inside this label → checkbox NOT toggled
            <span>   appended inside this label → checkbox toggled

          The <span> is the positive control: it proves the probe can observe a
          toggle at all, so the button's `false` is a finding and not a dead
          instrument. This is the HTML label-activation algorithm behaving as
          specified — a label does not forward activation to its labelled control
          when the event target is INTERACTIVE CONTENT (button, a[href], input).

          So the arrangement is the public wizard's own, in ReviewAndPayStep:
          one <label> around checkbox and sentence, the trigger inline within the
          sentence. That keeps clicking the text toggling consent — a real
          affordance — and lets the line wrap as one sentence, which it cannot do
          if the link is a separate flex item.

          If a future browser changes this, the fix is the DOM shape (move the
          trigger out), never a stopPropagation over the top of it.
        */}
        <label className="flex cursor-pointer items-start gap-3 text-sm text-[var(--text-primary)]">
          <input
            type="checkbox"
            data-testid="bundle-consent"
            checked={consented}
            onChange={(e) => onConsentChange(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0"
          />
          <span className="leading-5">
            ข้าพเจ้าได้ตรวจสอบข้อมูลและยอมรับ{' '}
            <button
              type="button"
              data-testid="bundle-terms-open"
              onClick={() => setTermsOpen(true)}
              className="font-semibold text-9e-action underline underline-offset-2 hover:text-9e-brand"
            >
              {BUNDLE_TERMS_TITLE}
            </button>
          </span>
        </label>
      </section>

      <BundleTermsModal open={termsOpen} onClose={() => setTermsOpen(false)} />

      {error && (
        <div
          data-testid="bundle-error"
          className="rounded-9e-md border border-red-300 bg-red-50 p-4 text-sm text-red-600"
        >
          {error}
        </div>
      )}

      <div className="flex items-center justify-between gap-4 pt-2">
        <Button type="button" variant="outline" onClick={onBack} disabled={submitting}>
          แก้ไข
        </Button>
        <Button
          type="button"
          variant="cta"
          onClick={onConfirm}
          disabled={submitting || !consented}
        >
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {/*
            THE LAST THING READ BEFORE THE ACT. A dry run and a real
            submission look identical on this screen, so the button is where
            the difference has to be stated.
          */}
          {preview ? BUNDLE_PREVIEW_SUBMIT : 'ยืนยันการขอใบเสนอราคา'}
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
