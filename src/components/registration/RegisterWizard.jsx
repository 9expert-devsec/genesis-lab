"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  MapPin,
  Monitor,
} from "lucide-react";
import { SuccessPulseIcon } from "@/components/ui/SuccessPulseIcon";
import {
  publicRegistrationSchema,
  publicRegistrationDefaults,
} from "@/lib/schemas/register-public";
import { computePricing, formatTHB } from "@/lib/pricing";
import { ScheduleCarousel } from "@/components/registration/ScheduleCarousel";
import { normalizeScheduleStatus } from "@/lib/scheduleStatus";
// The round's four coupled fields, shared with the admin detail screen. See the
// note where formatClassDates used to live.
import { formatClassDates } from "@/lib/registrations/roundSelection";
import { trainingTypeLabel } from "@/lib/schedule/trainingTypeLabel";
// ADDED beside the statement above rather than folded into it — the standing
// rule in this repo. The zone-pinned Thai date, so the Early Bird notice names
// the Bangkok day the offer ends on rather than a UTC one.
import { formatThaiDate } from "@/lib/promotions/promotionDateLabel";
import { CoordinatorFields } from "@/components/registration/CoordinatorFields";
import { AttendeesList } from "@/components/registration/AttendeesList";
import { InvoiceFields } from "@/components/registration/InvoiceFields";
import { ReviewAndPayStep } from "@/components/registration/ReviewAndPayStep";
import { RegistrationStepper } from "@/components/registration/RegistrationStepper";
import {
  AttendeeListView,
  InvoiceView,
  ReadOnlyRow,
  Section,
} from "@/components/registration/PreviewRows";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { withAttribution } from "@/lib/attribution/attributionStore";
import { trackPublicPurchase, trackRegisterPublic } from "@/lib/analytics/conversions";
// ADDED beside the statements above rather than folded into any — the
// standing rule in this repo. One cap and one placeholder for every flow's note.
import { CUSTOMER_NOTE_MAX_LENGTH, CUSTOMER_NOTE_PLACEHOLDER, customerNoteCounterLabel } from "@/lib/registration/noteField";
import { HoneypotField, readHoneypot } from '@/components/forms/HoneypotField';
// ADDED beside the statements above — the standing rule in this repo.
// รู้จัก 9Expert จากช่องทางใด: one control, one rule, one display text.
import {
  ReferralSourceFormField,
  withReferralSourceRequired,
} from "@/components/registration/ReferralSourceField";
import {
  REFERRAL_MESSAGES,
  REFERRAL_SOURCE_QUESTION,
  formatReferralSource,
  isReferralSourceComplete,
} from "@/lib/registration/referralSource";

const STORAGE_KEY = "registration-public-v3";
const RESULT_KEY = "registration-public-result-v3";
const FORMDATA_KEY = "registration-public-formdata-v1";

// The server schema accepts a missing referral answer (old tabs); the form
// does not. Built once — see withReferralSourceRequired.
const publicFormResolver = withReferralSourceRequired(zodResolver(publicRegistrationSchema));

/*
 * `THAI_MONTHS` and `formatClassDates` MOVED to
 * lib/registrations/roundSelection.js and are imported at the top of this file.
 *
 * They moved because the ADMIN detail screen now has to produce the same
 * `classDate` label when it moves a registration between rounds, and a second
 * implementation would mean the label a re-saved round gets differs from the
 * label its neighbours got — invisibly, since nothing compares them.
 *
 * The function is byte-for-byte what it was. Every `classDate` in the
 * collection was written by it, so a "tidier" version would be a silent
 * reformatting of live data.
 */

export function RegisterWizard({
  course,
  schedules,
  /**
   * Ids of this course's rounds that have ALREADY BEGUN, and are therefore
   * absent from `schedules`.
   *
   * Ids only, never rounds: nothing here may render one. It exists so a
   * `?class=` link to a round that started this morning can be told apart from
   * a `?class=` link that is simply stale — see the notice in StepForm. The two
   * lists are disjoint by construction, partitioned once in RegisterPageContent
   * from a single clock read.
   *
   * Defaults to empty so a caller that omits it degrades to exactly the old
   * behaviour: fail closed, silently.
   */
  startedScheduleIds = [],
  initialClassId,
  earlyBirdScheduleId = null,
  earlyBirdDeadline = null,
  step = 1,
  basePath = "/registration/public",
  // Where "← กลับไปดูหลักสูตร" returns to. Resolved by RegisterPageContent,
  // which holds the course object. Defaults to the catalog so a caller that
  // omits it degrades to the old behaviour rather than rendering href={undefined}.
  courseDetailHref = "/training-course",
  omisePaymentEnabled = false,
  coursePrice = null,
  priceByScheduleId = {},
  // The Bangkok year, from the server page. NO DEFAULT — the round cards run
  // showYear:'auto', which throws rather than reading a clock this component
  // cannot read consistently across SSR and hydration.
  currentYear,
}) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [currentStep, setCurrentStep] = useState(step);
  const [formData, setFormData] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [result, setResult] = useState(null);
  const [restoredFromStorage, setRestoredFromStorage] = useState(null);
  const [hydrated, setHydrated] = useState(false);

  // Build a step URL that preserves the course/class query params so the
  // path stays shareable and survives a refresh.
  const stepHref = useCallback(
    (n) => {
      const params = new URLSearchParams(searchParams.toString());
      const q = params.toString();
      return `${basePath}/step-${n}${q ? `?${q}` : ""}`;
    },
    [basePath, searchParams],
  );

  // Display-only pricing for the selected round. The server recomputes
  // authoritatively on charge — this is purely for the summary screen.
  const pricing = useMemo(() => {
    if (!formData) return null;
    const raw = priceByScheduleId[formData.classId] ?? coursePrice ?? null;
    const perSeat = raw == null ? null : Number(raw);
    if (perSeat == null || !Number.isFinite(perSeat) || perSeat <= 0)
      return null;
    try {
      return computePricing(perSeat, formData.attendeesCount ?? 1);
    } catch {
      return null;
    }
  }, [formData, priceByScheduleId, coursePrice]);

  // Keep the rendered step in sync with the URL-derived prop. Each step is
  // its own route, so this normally just confirms the value on mount.
  useEffect(() => {
    setCurrentStep(step);
  }, [step]);

  // On mount, rehydrate from sessionStorage. Because each step is its own
  // route, navigating between steps remounts this component and clears
  // in-memory state — the draft (and the success result) live in storage.
  useEffect(() => {
    // Clear any stale drafts from previous schema versions
    try {
      sessionStorage.removeItem("registration-public-v1");
    } catch {}
    try {
      sessionStorage.removeItem("registration-public-v2");
    } catch {}

    let draft = null;
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.courseId === course.course_id) {
          draft = parsed;
        } else {
          sessionStorage.removeItem(STORAGE_KEY);
        }
      }
    } catch {
      // ignore corrupted storage
    }
    setRestoredFromStorage(draft);

    // Rehydrate the confirmed Step-1 payload. "แก้ไข" (back) and a refresh
    // both remount this component, wiping React state — restoring formData
    // from its own key is what keeps every field the user entered intact on
    // step 2 and on the way back to step 1.
    try {
      const rawForm = sessionStorage.getItem(FORMDATA_KEY);
      if (rawForm) {
        const parsed = JSON.parse(rawForm);
        if (parsed?.courseId === course.course_id) {
          setFormData(parsed);
        } else {
          sessionStorage.removeItem(FORMDATA_KEY);
        }
      }
    } catch {
      // ignore corrupted storage
    }

    if (step === 3) {
      // Thank-you screen needs the API result + the email it was sent to.
      try {
        const rawRes = sessionStorage.getItem(RESULT_KEY);
        if (rawRes) {
          const saved = JSON.parse(rawRes);
          if (saved?.result) {
            setResult(saved.result);
            if (saved.formData) setFormData(saved.formData);
          }
        }
      } catch {
        // ignore corrupted storage
      }
    } else if (step === 1) {
      // Fresh start on step 1 — drop any stale success result. The unified
      // step-2 page is stateless across remounts on purpose (a refresh
      // returns a fresh page and never auto-creates a charge).
      try {
        sessionStorage.removeItem(RESULT_KEY);
      } catch {}
    }

    setHydrated(true);
  }, [course.course_id, step]);

  // If the user refreshes or deep-links a later step without the data that
  // step needs (formData lost on remount, no draft in storage), silently
  // send them back to step 1 — keeping the query params.
  // A confirmed draft saved BEFORE the referral question existed has no
  // answer. Step 2 would then post one the form never collected, so it goes
  // back to step 1 — every other field restores from the same draft — and is
  // asked there (`askReferral` below). Never left to fail at submit.
  const formDataReady = Boolean(formData) && isReferralSourceComplete(formData.referralSource);

  useEffect(() => {
    if (!hydrated) return;
    if (currentStep === 2 && !formDataReady) {
      router.replace(stepHref(1));
    } else if (currentStep === 3 && !result) {
      router.replace(stepHref(1));
    }
  }, [hydrated, currentStep, formDataReady, result, router, stepHref]);

  const handleFormSubmit = (data) => {
    setFormData(data);
    // Persist the validated payload so the remounted step-2 route — and a
    // later "แก้ไข" back to step 1 — can restore every field the user entered.
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {}
    try {
      sessionStorage.setItem(FORMDATA_KEY, JSON.stringify(data));
    } catch {}
    setCurrentStep(2);
    router.push(stepHref(2));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleBack = () => {
    setSubmitError(null);
    setCurrentStep(1);
    router.push(stepHref(1));
  };

  /**
   * Quote submission. `consent` is the fanned-out object ReviewAndPayStep
   * passes up when its checkbox is ticked; StepPreview (toggle OFF) shows no
   * checkbox and calls this with nothing, so its request body is unchanged.
   */
  const handleConfirm = async (consent) => {
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch("/api/registration/public", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(withAttribution({ ...(consent ? { ...formData, consent } : formData), ...readHoneypot() })),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSubmitError(
          body?.message ||
            (body?.error === "validation"
              ? "ข้อมูลไม่ถูกต้อง กรุณากลับไปตรวจสอบ"
              : "ส่งข้อมูลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง"),
        );
        setSubmitting(false);
        return;
      }
      // The registration exists — the one moment register_public is true.
      // Not on step 3's mount, which a refresh repeats.
      trackRegisterPublic({
        formType: "public",
        registrationId: body.registrationId,
        courseCode: formData.courseCode || formData.courseId,
        attendeeCount: formData.attendeesCount,
        value: pricing?.total,
        leadChannel: body.leadChannel,
      });
      // Draft + confirmed payload are consumed; persist the result so the
      // step-3 route can render it.
      try {
        sessionStorage.removeItem(STORAGE_KEY);
      } catch {}
      try {
        sessionStorage.removeItem(FORMDATA_KEY);
      } catch {}
      const quoteResult = { ...body, kind: "quote" };
      try {
        sessionStorage.setItem(
          RESULT_KEY,
          JSON.stringify({ result: quoteResult, formData }),
        );
      } catch {}
      setResult(quoteResult);
      setCurrentStep(3);
      router.push(stepHref(3));
      // Keep the loading overlay up through the navigation — the fresh
      // step-3 mount resets `submitting`, so we don't clear it here.
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setSubmitError("เกิดข้อผิดพลาดในการเชื่อมต่อ กรุณาลองใหม่");
      setSubmitting(false);
    }
  };

  // Shared success path for card + PromptPay — persist a 'paid' result
  // and advance to the step-3 receipt screen.
  const handlePaid = useCallback(
    (paid) => {
      // Called only when a charge has actually settled (card, PromptPay poll),
      // never by step 3 itself. The transaction id is the เลขอ้างอิง — the
      // 3-D Secure return page derives the same one from the registration id,
      // so the two paths cannot count one sale under two ids.
      trackPublicPurchase({
        transactionId: paid?.referenceNumber,
        value: paid?.amount,
        method: paid?.method,
        items: [
          {
            item_id: formData?.courseCode || formData?.courseId,
            item_name: course?.course_name,
            price: pricing?.pricePerSeat,
            quantity: formData?.attendeesCount ?? 1,
          },
        ],
      });
      try {
        sessionStorage.removeItem(STORAGE_KEY);
      } catch {}
      try {
        sessionStorage.removeItem(FORMDATA_KEY);
      } catch {}
      const paidResult = { kind: "paid", ...paid };
      try {
        sessionStorage.setItem(
          RESULT_KEY,
          JSON.stringify({ result: paidResult, formData }),
        );
      } catch {}
      setResult(paidResult);
      setCurrentStep(3);
      router.push(stepHref(3));
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [formData, router, stepHref, course, pricing],
  );

  return (
    <div>
      {/* Honeypot (security round 2): invisible, unreachable, read on submit. */}
      <HoneypotField />
      {/*
        `takesPayment`, not `omisePaymentEnabled`: the shared stepper's prop is
        named for the RULE it decides — whether step 2 leads to a charge, and
        therefore whether its label may promise one — rather than for the vendor
        that happens to implement the charge here. This wizard's answer is the
        Omise toggle; the bundle quotation's answer is always no.
      */}
      <RegistrationStepper
        currentStep={currentStep}
        takesPayment={omisePaymentEnabled}
      />

      {currentStep === 1 && hydrated && (
        <StepForm
          course={course}
          schedules={schedules}
          startedScheduleIds={startedScheduleIds}
          initialClassId={initialClassId}
          initialValues={formData ?? restoredFromStorage}
          askReferral={Boolean(formData) && !formDataReady}
          onSubmit={handleFormSubmit}
          earlyBirdScheduleId={earlyBirdScheduleId}
          earlyBirdDeadline={earlyBirdDeadline}
          courseDetailHref={courseDetailHref}
          currentYear={currentYear}
        />
      )}

      {/* Toggle OFF — unchanged quote preview. */}
      {currentStep === 2 && formDataReady && !omisePaymentEnabled && (
        <StepPreview
          data={formData}
          onBack={handleBack}
          onConfirm={handleConfirm}
          submitting={submitting}
          error={submitError}
        />
      )}

      {/* Toggle ON — single review + payment page. */}
      {currentStep === 2 && formDataReady && omisePaymentEnabled && (
        <ReviewAndPayStep
          data={formData}
          pricing={pricing}
          onBack={handleBack}
          onQuoteConfirm={handleConfirm}
          onPaid={handlePaid}
          submitting={submitting}
          error={submitError}
        />
      )}

      {currentStep === 3 && result && (
        <StepComplete result={result} email={formData?.coordinator?.email} />
      )}
    </div>
  );
}

/*
 * `Stepper` MOVED to components/registration/RegistrationStepper.jsx and is
 * imported at the top of this file.
 *
 * It moved because the BUNDLE quotation needs the same three-step indicator,
 * and this repo already carries FOUR unexported step indicators — the shape
 * that cost it eleven classroom literals and five round-date formatters. A
 * fifth copy was the one outcome not worth having.
 *
 * The markup went across UNCHANGED and the rendered stepper is byte-identical
 * to what this file produced. The only difference at the call site is the
 * prop's NAME: it is `takesPayment` now, because a component shared with a
 * quotation flow should not be asking callers about Omise.
 *
 * The other three indicators — in-house, career-path, masterclass — are
 * deliberately NOT migrated. They are different DESIGNS, not different
 * spellings of this one, and that module's header names each and says why.
 */

// ── Step 1: Form ─────────────────────────────────────────────────

export function StepForm({
  course,
  schedules,
  startedScheduleIds = [],
  initialClassId,
  initialValues,
  onSubmit,
  earlyBirdScheduleId = null,
  earlyBirdDeadline = null,
  courseDetailHref = "/training-course",
  // The Bangkok year for the round cards. NO DEFAULT — see RegisterWizard.
  currentYear,
  // True when this mount came back from step 2 because the confirmed draft
  // predates the referral question: the question is flagged and shown.
  askReferral = false,
}) {
  const restoredClassId = initialValues?.classId;
  const router = useRouter();
  const searchParams = useSearchParams();

  // URL FIRST, draft second. `initialClassId` is the ?class= param — the round
  // the user just clicked — so it must win over whatever round the stored draft
  // remembers. The other way round, picking a new round on a course you already
  // started snapped the form back to the old one.
  //
  // The draft fallback is NOT dead code: the hero CTA on the course detail page
  // links to /registration/public?course=<id> with NO &class= (CourseHero.jsx),
  // so a returning user with a draft arrives here with initialClassId null and
  // the draft is the only record of the round they had chosen. Round-specific
  // entry points (ScheduleSection, EarlyBirdBanner, the schedule/search pages)
  // all append &class=, and those are exactly the ones that must override.
  //
  // Only the round follows the URL — every typed field still comes from the
  // draft via `initialValues`, so changing rounds never clears the form.
  const [selectedScheduleId, setSelectedScheduleId] = useState(
    initialClassId || restoredClassId || "",
  );

  // Sync URL when the user picks a different round so the link is shareable
  // and survives a refresh. `replace` (not `push`) keeps the back button
  // clean; `scroll: false` prevents the page from jumping to the top.
  const handleSelectSchedule = useCallback(
    (id) => {
      setSelectedScheduleId(id);
      // A pick always collapses the round-picker box — see `showPickerBox`
      // below — whether it got here as the very first pick or by way of
      // "เปลี่ยนรอบ" re-opening it.
      setPickerForcedOpen(false);
      const params = new URLSearchParams(searchParams.toString());
      params.set("class", id);
      router.replace(`?${params.toString()}`, { scroll: false });
    },
    [router, searchParams],
  );
  // Open the form immediately when the user has already committed to a round;
  // otherwise make them confirm one first.
  //
  //   initialValues  — a sessionStorage draft: they filled this in before, so
  //                    the form was already revealed once. Re-open it.
  //   initialClassId — the ?class= URL param. EVERY round-specific entry point
  //                    appends it (the detail-page "ลงทะเบียนรอบที่เลือก" button,
  //                    the /schedule rows, the catalog + search cards, the
  //                    early-bird banner, the page-builder schedule section), so
  //                    its presence means the user picked a round on the way in
  //                    and re-confirming it here is a dead click.
  //
  // The one entry point that omits it is CourseHero's "ขอใบเสนอราคา Public",
  // which links to /registration/public?course=<id> with no round at all — that
  // is the path the confirm step still exists for. handleReveal and the button
  // below stay for it; nothing here auto-selects a round.
  //
  // Both signals are checked for MEMBERSHIP in `schedules`, not mere presence.
  // A round can vanish between visits — unpublished, finished, or simply outside
  // the registration page's own limit-20 fetch window while still linked from
  // the detail page. Revealing on a round that does not resolve opens the whole
  // form with nothing selected and no explanation, and the user only learns at
  // submit that they never picked one. Failing closed puts them back on the
  // carousel, which is the screen that can actually fix it.
  //
  // NOTE, deliberately: this REPLACES a bare `Boolean(initialValues)`, so it
  // also narrows pre-existing behaviour — a draft whose round has vanished no
  // longer opens the form either. That is intended, not a regression to
  // "restore". The draft itself is untouched: every typed field still restores
  // the moment the user picks a live round.
  //
  // Inline rather than via `scheduleById` — that useMemo is declared below.
  const roundOf = (id) =>
    (id && (schedules ?? []).find((s) => s._id === id)) || null;

  /**
   * ── THE THIRD OUTCOME ───────────────────────────────────────────────────────
   * `roundExists` used to answer a yes/no question because only two answers
   * were reachable: upstream withheld `full` rounds from this page's fetch, so
   * a sold-out round was indistinguishable from a deleted one — both simply
   * were not in `schedules`. A deep link to either revealed nothing, said
   * nothing, and left the user staring at an empty carousel.
   *
   * The registration page now requests all three statuses, so there are three
   * outcomes and they must NOT be collapsed into one message:
   *
   *   not in `schedules`  → the id is bogus, finished, or outside the fetch
   *                         window. FAIL CLOSED, exactly as before: no reveal.
   *                         We genuinely do not know what to tell the user, and
   *                         the carousel is the screen that can fix it.
   *   in `schedules`, full → we know precisely what happened and can say so.
   *                         Still no reveal — the form must not open on a round
   *                         that cannot take a booking — but the round renders
   *                         as เต็ม in the carousel and FULL_ROUND_NOTICE below
   *                         explains why nothing opened.
   *   in `schedules`, open → reveal, as before.
   *
   * Reusing `normalizeScheduleStatus` keeps this in agreement with the card's
   * own disabling in ScheduleCarousel; if the two ever disagreed, the form
   * would open on a card the user could not have clicked.
   */
  const roundSelectable = (id) => {
    const round = roundOf(id);
    return Boolean(round) && normalizeScheduleStatus(round.status) !== "full";
  };

  const [formRevealed, setFormRevealed] = useState(
    roundSelectable(initialClassId) || roundSelectable(initialValues?.classId),
  );

  /**
   * ── THE ROUND-PICKER BOX — SHOWN ONLY WHILE NO ROUND IS CHOSEN ──────────────
   * `pickerForcedOpen` is the ONLY way to see the box once a selectable round
   * is chosen: a user-initiated "เปลี่ยนรอบ" click, and nothing else. It is pure
   * local UI state — no URL, no navigation, no remount — precisely so
   * "เปลี่ยนรอบ" can re-open the box in place without disturbing a single field
   * of the form the user may already have filled in below.
   *
   * `roundChosen` reuses `roundSelectable`, not mere presence of
   * `selectedScheduleId` — a FULL or STARTED round must still show the box
   * (and the carousel it contains), because the messages below it explicitly
   * point at "รายการด้านบน" (the list above): collapsing the box on an
   * unselectable round would make those sentences point at nothing.
   */
  /**
   * ── IS THE ROUND THE CUSTOMER HAS CHOSEN THE EARLY BIRD ONE? ────────────
   * The whole of the notice's gating. Changing round is pure client state
   * (`setSelectedScheduleId`; the `router.replace` beside it only syncs the URL
   * for shareability), and `earlyBirdScheduleId` is a stable server prop that
   * does not depend on `?class=` — so switching to a round without an Early
   * Bird removes the notice on the same render, with nothing built for it.
   */
  const isEarlyBirdRound =
    Boolean(earlyBirdScheduleId) && selectedScheduleId === earlyBirdScheduleId;
  const earlyBirdDeadlineLabel = earlyBirdDeadline
    ? formatThaiDate(earlyBirdDeadline)
    : null;

  const roundChosen = roundSelectable(selectedScheduleId);
  const [pickerForcedOpen, setPickerForcedOpen] = useState(false);
  const showPickerBox = !roundChosen || pickerForcedOpen;
  const handleChangeRound = () => setPickerForcedOpen(true);

  /**
   * ── CONFIRM DIALOG ON CHANGING ROUNDS ────────────────────────────────────
   * A click in the carousel only asks for confirmation when it could
   * actually SURPRISE the user: the box is open BECAUSE they clicked
   * "เปลี่ยนรอบ" (pickerForcedOpen) — meaning a round was already chosen and
   * something they may have already started filling in below assumes it —
   * AND the click names a round OTHER than the one already chosen.
   *
   *   pickerForcedOpen is false  → the very first pick (no round chosen yet,
   *                                the ขอใบเสนอราคา Public path). Nothing to
   *                                confirm — straight through.
   *   id === selectedScheduleId  → re-clicking the round already chosen.
   *                                Nothing changes; just collapse the box,
   *                                same as if they had clicked away.
   *   otherwise                  → stage it in pendingRoundId and ask.
   *
   * pendingRoundId is local state — like pickerForcedOpen, no URL, no
   * navigation — cancel is a pure no-op and confirm funnels through the
   * EXACT SAME handleSelectSchedule a first pick uses, so it is subject to
   * the exact same downstream effects (attendanceMode included — see the
   * schedule-sync effect above; S5 found it already correct on every
   * selectedScheduleId change, this path is no exception).
   */
  const [pendingRoundId, setPendingRoundId] = useState(null);

  const handleCarouselSelect = (id) => {
    if (!pickerForcedOpen) {
      handleSelectSchedule(id);
      return;
    }
    if (id === selectedScheduleId) {
      setPickerForcedOpen(false);
      return;
    }
    setPendingRoundId(id);
  };

  const handleConfirmChangeRound = () => {
    if (pendingRoundId == null) return;
    handleSelectSchedule(pendingRoundId);
    setPendingRoundId(null);
  };

  const handleCancelChangeRound = () => setPendingRoundId(null);

  // Escape cancels, same as the ยกเลิก button — the existing inline confirm
  // dialogs in this file (StepPreview's "ยืนยันการส่งข้อมูล") have no such
  // listener; this one adds it because the ticket requires it.
  useEffect(() => {
    if (pendingRoundId == null) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") handleCancelChangeRound();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pendingRoundId]);

  const coordinatorRef = useRef(null);
  // Tracks the very first run of the schedule-sync effect so we don't
  // overwrite a restored attendanceMode (e.g. after clicking "แก้ไข" back
  // from step 2 on a hybrid schedule) before the user ever sees it.
  const isFirstScheduleSync = useRef(true);

  const scheduleById = useMemo(() => {
    const map = new Map();
    (schedules ?? []).forEach((s) => map.set(s._id, s));
    return map;
  }, [schedules]);

  const activeSchedule = scheduleById.get(selectedScheduleId) ?? null;
  const activeDateLabel = activeSchedule
    ? formatClassDates(activeSchedule.dates)
    : "";

  /**
   * The round is here on screen, correctly badged เต็ม — and unbookable.
   *
   * Only reachable via `?class=<full round>`, because the carousel refuses to
   * select one: this is the deep-link case, arriving from a link that was live
   * when it was shared. Naming the state is the whole point of the change —
   * the previous behaviour was an empty step 1 with no explanation at all.
   */
  const activeRoundIsFull =
    normalizeScheduleStatus(activeSchedule?.status) === "full";

  /**
   * ── THE THIRD NAMED STATE: THE ROUND HAS ALREADY BEGUN ─────────────────────
   *
   * A round vanishes from every public surface the moment its first training
   * day arrives, so a `?class=` link to one resolves to nothing in `schedules`
   * — indistinguishable, from inside this component, from a stale or bogus id.
   * `startedScheduleIds` is what makes it distinguishable: RegisterPageContent
   * partitions the fetch once and hands down both halves.
   *
   * This matters because the link is very often OUR OWN and only minutes old.
   * /schedule is ISR-cached for 30 minutes, so just after midnight the public
   * table still renders a live link to a round that started at 00:00.
   *
   * ── IT OUTRANKS `activeRoundIsFull`, RATHER THAN RELYING ON DISJOINTNESS ──
   * `activeRoundIsFull` requires the round to BE in `schedules`; this one
   * requires it to be in `startedScheduleIds`, and RegisterPageContent builds
   * those as disjoint halves of one partition — so in practice at most one is
   * ever true.
   *
   * The notice below does NOT lean on that. "Disjoint by construction" is a
   * property of a different file, and if it ever stopped holding the visitor
   * would get two contradictory red sentences stacked on top of each other.
   * So the full-round notice is explicitly suppressed when the round has
   * started, and started wins because it is the stronger fact: a round that has
   * begun cannot be booked whatever its seat status says.
   *
   * ── AND IT DOES NOT SWALLOW THE BOGUS-ID CASE ────────────────────────────
   * An id in NEITHER list still falls through to the original behaviour: fail
   * closed, no reveal, no message. That silence is deliberate and is preserved
   * exactly — "this round started, pick another" and "this link points at
   * nothing we can identify" have different remedies, and one shared sentence
   * would be wrong for both. See the note at the notices below.
   */
  const startedIds = useMemo(
    () => new Set((startedScheduleIds ?? []).map(String)),
    [startedScheduleIds],
  );
  const activeRoundHasStarted =
    Boolean(selectedScheduleId) && startedIds.has(String(selectedScheduleId));

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    // ADDED: the LIVE attendee values, which AttendeesList needs to resize its
    // row array without losing what is already typed in it.
    getValues,
    control,
    setError,
    formState: { errors, isSubmitted },
  } = useForm({
    resolver: publicFormResolver,
    mode: "onChange",
    reValidateMode: "onChange",
    defaultValues: {
      ...publicRegistrationDefaults,
      courseId: course.course_id,
      courseCode: course.course_id,
      courseName: course.course_name,
      classId: selectedScheduleId || "",
      classDate: activeDateLabel,
      scheduleType: activeSchedule?.type || undefined,
      attendanceMode:
        activeSchedule?.type !== "hybrid" ? "classroom" : undefined,
      // Spread from publicRegistrationDefaults above, and repeated here only
      // because this override already existed and removing it silently would
      // hide that it USED to disagree. The checkbox renders as
      // `checked={!attendeesListProvided}`, so true = unchecked.
      attendeesListProvided: true,
      requestInvoice: true,
      ...(initialValues ?? {}),
    },
  });

  const watched = watch();

  // Sync hidden class fields when the user picks a different schedule
  useEffect(() => {
    const sch = scheduleById.get(selectedScheduleId);
    setValue("classId", sch?._id || "");
    setValue("classDate", sch ? formatClassDates(sch.dates) : "");
    // Track schedule type so the server + schema know if hybrid validation applies.
    setValue("scheduleType", sch?.type || undefined);
    // On the very first run (initial mount), keep any restored attendanceMode
    // intact — only reset it when the schedule actually changes afterwards.
    if (isFirstScheduleSync.current) {
      isFirstScheduleSync.current = false;
      return;
    }
    // Non-hybrid schedules default silently to classroom; hybrid requires a choice.
    if (sch?.type !== "hybrid") {
      setValue("attendanceMode", "classroom");
    } else {
      setValue("attendanceMode", undefined);
    }
  }, [selectedScheduleId, scheduleById, setValue]);

  // When the form is first revealed, scroll the user straight to the
  // first field they need to interact with: the attendance-mode picker
  // on hybrid schedules, or the coordinator section otherwise.
  useEffect(() => {
    if (!formRevealed) return;
    const timer = setTimeout(() => {
      const target =
        activeSchedule?.type === "hybrid"
          ? document.querySelector('[data-section="attendance-mode"]')
          : coordinatorRef.current;
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
    return () => clearTimeout(timer);
  }, [formRevealed, activeSchedule?.type]);

  // Always initialise the invoice skeleton on mount — invoice section is always visible.
  useEffect(() => {
    if (!watch("invoice")) {
      setValue("invoice", {
        type: "individual",
        country: "TH",
        firstName: "",
        lastName: "",
        companyName: "",
        // branchType/branchCode/branchFree, NOT `branch` — that path is legacy
        // read-only. Seeding the old key here would put the skeleton out of
        // step with BranchFields and with the admin action's allowlist, and
        // nothing would report the mismatch.
        branchType: "head_office",
        branchCode: "",
        branchFree: "",
        taxId: "",
        thaiAddress: {
          addressLine: "",
          subDistrict: "",
          district: "",
          province: "",
          postalCode: "",
        },
        internationalAddress: null,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist draft to sessionStorage on every change.
  // Guard: skip the very first render (when watched still equals defaultValues)
  // so we don't overwrite a restored draft with an empty skeleton.
  const isFirstDraftWrite = useRef(true);
  useEffect(() => {
    if (isFirstDraftWrite.current) {
      isFirstDraftWrite.current = false;
      return;
    }
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(watched));
    } catch {
      // storage full / disabled — ignore
    }
  }, [watched]);

  // Sent back from step 2 by an old draft: say so AT the question and bring
  // it into view, once — the same scroll the submit's error path uses.
  useEffect(() => {
    if (!askReferral || !formRevealed) return;
    setError("referralSource.channel", { type: "referralSource", message: REFERRAL_MESSAGES.channelRequired });
    const timer = setTimeout(() => {
      document
        .querySelector('[data-section="referral-source"]')
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 120);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleReveal = () => {
    if (!selectedScheduleId) return;
    // Second gate, not a redundant one. The confirm button is hidden for a full
    // round below, but `selectedScheduleId` is seeded from the URL before any
    // of that renders — so this is the guard that holds if the button is ever
    // re-shown, or reached by anything other than a click.
    if (!roundSelectable(selectedScheduleId)) return;
    setFormRevealed(true);
  };

  return (
    <form
      className="space-y-8"
      onSubmit={handleSubmit(onSubmit, () => {
        // Scroll to the first invalid field so the user can see what needs fixing
        setTimeout(() => {
          const firstError = document.querySelector(
            '[aria-invalid="true"], [data-error="true"]',
          );
          if (firstError) {
            firstError.scrollIntoView({ behavior: "smooth", block: "center" });
            firstError.focus?.();
          }
        }, 50);
      })}
      noValidate
    >
      <section className="rounded-9e-lg border border-[var(--surface-border)] bg-[var(--surface)] p-6">
        {showPickerBox && (
          <>
            <h2 className="mb-1 text-base font-bold text-[var(--text-primary)]">
              เลือกรอบการอบรม
            </h2>
            {/* <p className="mb-4 text-xs text-[var(--text-secondary)]">
              {course.course_name}
            </p> */}

            <ScheduleCarousel
              schedules={schedules}
              selectedId={selectedScheduleId}
              onSelect={handleCarouselSelect}
              earlyBirdScheduleId={earlyBirdScheduleId}
              currentYear={currentYear}
            />
          </>
        )}

        {activeSchedule && (
          <div className={cn(
            "flex items-center justify-between rounded-9e-md bg-9e-brand/5 p-3 text-sm",
            showPickerBox && "mt-4"
          )}>
            <div>
              <div className="font-semibold text-[var(--text-primary)]">
                {activeDateLabel}
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                {trainingTypeLabel(activeSchedule.type)}
              </div>
              {/**
                * ── THE EARLY BIRD NOTICE ────────────────────────────────────
                * A CONFIRMATION, NOT A SALES PITCH. The person reading it is
                * already mid-form on the round it names — they have chosen. So
                * it says what is true and stops: this round is in an Early Bird
                * period, until when.
                *
                * NO PRICE. This form shows no prices anywhere today and this
                * round does not change that. The discount reaches the customer
                * on the quotation an admin sends, which is the surface that
                * carries prices.
                *
                * NO COUNTDOWN, deliberately. A ticking clock on a form someone
                * is typing into raises a question nobody has answered — what
                * happens when it reaches zero mid-form — and the honest answer
                * is that the SUBMIT decides, which a countdown would imply
                * without ever saying. The date says the same thing and asks
                * nothing.
                *
                * NO LINK AWAY, for the plainest reason: the customer is inside
                * a form and every link out of it costs the registration.
                *
                * The deadline clause is conditional because the notice is still
                * true without it — the map knows WHICH round is Early Bird even
                * when the by-course read that carries the deadline failed, and
                * a half-sentence ending in "ถึง" would be worse than the
                * shorter true one.
                */}
              {isEarlyBirdRound && (
                <p
                  data-testid="early-bird-round-notice"
                  className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400"
                >
                  รอบนี้อยู่ในช่วง Early Bird
                  {earlyBirdDeadlineLabel ? ` ถึง ${earlyBirdDeadlineLabel}` : ''}
                </p>
              )}
              {!showPickerBox && (
                <button
                  type="button"
                  onClick={handleChangeRound}
                  className="mt-1 text-xs font-medium text-9e-action underline-offset-2 hover:underline"
                >
                  เปลี่ยนรอบ
                </button>
              )}
            </div>
            {!formRevealed && !activeRoundIsFull && (
              <Button
                type="button"
                variant="cta"
                size="sm"
                onClick={handleReveal}
              >
                ยืนยันรอบอบรม
                <ArrowRight className="h-4 w-4" />
              </Button>
            )}
          </div>
        )}

        {/* ── THREE OUTCOMES, TWO SENTENCES, AND THE SILENCE IS THE THIRD ───
            A `?class=` id that resolves to nothing we can NAME still fails
            closed silently. That is not an oversight and must not be "fixed"
            by widening either message below to cover it: the three states have
            genuinely different remedies —

              full     → pick another round; this one exists and is sold out
              started  → pick another round; this one exists and has begun
              unknown  → we cannot say. The id may be mistyped, the round may
                         have been deleted upstream, or it may sit outside this
                         page's limit-20 window. Guessing out loud would be
                         worse than the carousel, which can actually fix it.

            The first two are red, matching the เต็ม badge the carousel draws a
            few pixels above, so each sentence reads as that badge explained
            rather than as an unrelated form error. `role="status"` and not an
            alert on both: nothing has failed and nothing was submitted — the
            visitor has simply landed somewhere that cannot proceed.

            "started" outranks "full" — see `activeRoundHasStarted`. In practice
            the two lists are disjoint and only one can be true; the explicit
            suppression is here so that a change to how the page partitions them
            can never stack two contradictory red sentences on the visitor. */}
        {activeRoundIsFull && !activeRoundHasStarted && (
          <p role="status" className="mt-3 text-sm font-medium text-[#ff4b55]">
            รอบอบรมนี้เต็มแล้ว กรุณาเลือกรอบอื่นจากรายการด้านบน
          </p>
        )}

        {activeRoundHasStarted && (
          <p role="status" className="mt-3 text-sm font-medium text-[#ff4b55]">
            รอบนี้เริ่มอบรมแล้ว กรุณาเลือกรอบอื่น
          </p>
        )}

        {errors.classId && (
          <p className="mt-2 text-xs text-red-500">{errors.classId.message}</p>
        )}
      </section>

      {pendingRoundId != null && (() => {
        const pendingSchedule = scheduleById.get(pendingRoundId);
        // pendingRoundId only ever comes from a card the carousel itself
        // rendered, so this always resolves — the fallback is defensive, not
        // a reachable branch.
        const pendingDateLabel = pendingSchedule
          ? formatClassDates(pendingSchedule.dates)
          : "";
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
            onClick={handleCancelChangeRound}
          >
            <div
              className="w-full max-w-sm rounded-9e-lg border border-[var(--surface-border)] bg-[var(--surface)] p-6 shadow-9e-lg"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="text-base text-[var(--text-primary)]">
                ยืนยันการเปลี่ยนรอบอบรมเป็นวันที่ {pendingDateLabel} ใช่หรือไม่
              </p>
              <div className="mt-6 flex items-center justify-end gap-3">
                <Button type="button" variant="outline" onClick={handleCancelChangeRound}>
                  ยกเลิก
                </Button>
                <Button type="button" variant="cta" onClick={handleConfirmChangeRound}>
                  ยืนยัน
                </Button>
              </div>
            </div>
          </div>
        );
      })()}

      {formRevealed && (
        <>
          {activeSchedule?.type === "hybrid" && (
            <AttendanceModeSelector
              value={watch("attendanceMode")}
              onChange={(mode) =>
                setValue("attendanceMode", mode, { shouldValidate: true })
              }
              error={errors.attendanceMode?.message}
            />
          )}

          <div ref={coordinatorRef}>
            <CoordinatorFields register={register} errors={errors} isSubmitted={isSubmitted} />
          </div>

          <AttendeesList
            control={control}
            register={register}
            watch={watch}
            setValue={setValue}
            getValues={getValues}
            errors={errors}
            isSubmitted={isSubmitted}
          />

          <InvoiceFields
            register={register}
            watch={watch}
            setValue={setValue}
            errors={errors}
          />

          <section className="rounded-9e-lg border border-[var(--surface-border)] bg-[var(--surface)] p-6">
            <ReferralSourceFormField control={control} setValue={setValue} />
          </section>

          <section className="rounded-9e-lg border border-[var(--surface-border)] bg-[var(--surface)] p-6">
            <h2 className="mb-4 text-base font-bold text-[var(--text-primary)]">
              หมายเหตุเพิ่มเติม
            </h2>
            <Label className="sr-only" htmlFor="notes">
              หมายเหตุ
            </Label>
            <Textarea
              id="notes"
              rows={3}
              placeholder={CUSTOMER_NOTE_PLACEHOLDER}
              maxLength={CUSTOMER_NOTE_MAX_LENGTH}
              {...register("notes")}
            />
            {/* From the live value (watch), never separate state: a truncated
                paste shows as 200/200 the moment it lands. */}
            <p className="mt-1 text-right text-xs tabular-nums text-[var(--text-secondary)]" data-testid="notes-counter">
              {customerNoteCounterLabel(watched.notes)}
            </p>
            {errors.notes?.message && (
              <p className="mt-1 text-xs text-red-500">
                {errors.notes.message}
              </p>
            )}
          </section>

          {Object.keys(errors).length > 0 &&
            (() => {
              const msgs = [...collectMessages(errors)];
              return msgs.length > 0 ? (
                <div className="rounded-9e-md border border-red-300 bg-red-50 p-4 text-sm text-red-600 space-y-1">
                  <p className="font-semibold">กรุณาตรวจสอบข้อมูลต่อไปนี้:</p>
                  <ul className="list-disc list-inside space-y-0.5">
                    {msgs.map((m, i) => (
                      <li key={i}>{m}</li>
                    ))}
                  </ul>
                </div>
              ) : null;
            })()}

          <div className="flex items-center justify-between gap-4 pt-2">
            <Link
              href={courseDetailHref}
              className="text-sm font-medium text-[var(--text-secondary)] hover:text-9e-action"
            >
              ← กลับไปดูหลักสูตร
            </Link>
            <Button type="submit" variant="cta">
              ถัดไป
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </>
      )}
    </form>
  );
}

// ── Attendance Mode Selector (Hybrid only) ────────────────────────

function AttendanceModeSelector({ value, onChange, error }) {
  const modes = [
    {
      id: "classroom",
      title: "Classroom",
      description:
        "เรียนสดที่สถาบัน 9Expert Training เหมาะกับผู้ที่ต้องการบรรยากาศห้องเรียน",
      Icon: MapPin,
    },
    {
      id: "teams",
      title: "Online via Microsoft Teams",
      description:
        "เรียนสดออนไลน์ผ่าน Microsoft Teams เหมาะกับผู้เรียนต่างจังหวัดหรือต่างประเทศ",
      Icon: Monitor,
    },
  ];

  return (
    <section
      data-section="attendance-mode"
      data-error={!!error || undefined}
      className="rounded-9e-lg border border-[var(--surface-border)] bg-[var(--surface)] p-6"
    >
      <h2 className="mb-1 text-base font-bold text-[var(--text-primary)]">
        เลือกรูปแบบการอบรม
      </h2>
      <p className="mb-4 text-xs text-[var(--text-secondary)]">
        รอบนี้เป็น Hybrid — สามารถเลือกเรียนที่สถาบันหรือออนไลน์ได้
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        {modes.map(({ id, title, description, Icon: ModeIcon }) => {
          const active = value === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChange(id)}
              aria-pressed={active}
              className={cn(
                "flex min-h-[92px] w-full gap-3 rounded-9e-lg border p-4 text-left transition-all",
                active
                  ? "border-9e-brand bg-9e-brand/5 shadow-9e-sm ring-4 ring-9e-brand/10"
                  : "border-[var(--surface-border)] bg-[var(--surface)] hover:border-9e-brand/40 hover:bg-9e-brand/5",
              )}
            >
              <span
                className={cn(
                  "flex h-10 w-10 shrink-0 items-center justify-center rounded-9e-md transition-colors",
                  active
                    ? "bg-9e-brand text-9e-ice"
                    : "bg-[var(--surface-muted)] text-[var(--text-secondary)]",
                )}
              >
                <ModeIcon className="h-5 w-5" />
              </span>
              <span className="min-w-0">
                <span className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
                  {title}
                  {active && <CheckCircle2 className="h-4 w-4 text-9e-brand" />}
                </span>
                <span className="mt-1 block text-sm leading-5 text-[var(--text-secondary)]">
                  {description}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
    </section>
  );
}

// ── Step 2: Preview ──────────────────────────────────────────────

export function StepPreview({ data, onBack, onConfirm, submitting, error }) {
  const coord = data.coordinator ?? {};
  const [showConfirm, setShowConfirm] = useState(false);
  return (
    <>
      <div className="space-y-8">
        <Section title="ข้อมูลคอร์ส">
          <ReadOnlyRow label="หลักสูตร" value={data.courseName} />
          <ReadOnlyRow
            label="รหัสคอร์ส"
            value={data.courseCode || data.courseId}
          />
          <ReadOnlyRow label="รอบอบรม" value={data.classDate || "—"} />
          {data.scheduleType === "hybrid" && (
            <ReadOnlyRow
              label="รูปแบบการอบรม"
              value={
                data.attendanceMode === "teams"
                  ? "Online via Microsoft Teams"
                  : "Classroom"
              }
            />
          )}
        </Section>

        <Section title="ข้อมูลผู้ประสานงาน">
          <ReadOnlyRow
            label="ชื่อ-นามสกุล"
            value={`${coord.firstName ?? ""} ${coord.lastName ?? ""}`.trim()}
          />
          <ReadOnlyRow label="อีเมล" value={coord.email} />
          <ReadOnlyRow label="เบอร์โทร" value={coord.phone} />
          {coord.lineId && <ReadOnlyRow label="LINE ID" value={coord.lineId} />}
          {/*
            ── ผู้ประสานงานเข้าอบรม IS REMOVED FROM THIS PREVIEW ONLY ─────────
            DISPLAY ONLY, this surface only (StepPreview — the toggle-OFF
            step-2 screen). `coordinator.isAttending` stays on the zod schema
            and the Mongoose model exactly as before, is still submitted and
            stored, and still drives everything it drove already — the
            attendee-count math in AttendeesList.jsx, buildAttendees's
            coordinator-as-attendee-#1 copy, and the three email models.
            src/lib/email/** is untouched by this change.

            Matches the admin detail screen's own read view, which removed
            this exact row for the exact same reason in an earlier round —
            see the comment at RegistrationDetailClient.jsx's coordinator
            card. That round is the admin side; this one is the customer's
            two step-2 preview surfaces (StepPreview here, and
            ReviewAndPayStep.jsx, left untouched this round — see that
            file's own history for why).
          */}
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
          <p className="text-base text-[var(--text-primary)]">
            {formatReferralSource(data.referralSource)}
          </p>
        </Section>

        {data.notes && (
          <Section title="หมายเหตุ">
            <p className="whitespace-pre-wrap text-base text-[var(--text-primary)]">
              {data.notes}
            </p>
          </Section>
        )}

        {error && (
          <div className="rounded-9e-md border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-500">
            {error}
          </div>
        )}

        <div className="flex items-center justify-between gap-4 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={onBack}
            disabled={submitting}
          >
            แก้ไข
          </Button>
          <Button
            type="button"
            variant="cta"
            onClick={() => setShowConfirm(true)}
            disabled={submitting}
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                กำลังส่ง...
              </>
            ) : (
              "ยืนยันการสมัคร"
            )}
          </Button>
        </div>
      </div>

      {/* Phase A — confirm dialog before submitting */}
      {showConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-9e-lg border border-[var(--surface-border)] bg-[var(--surface)] p-6 shadow-9e-lg">
            <h3 className="text-lg font-bold text-[var(--text-primary)]">
              ยืนยันการส่งข้อมูล
            </h3>
            <p className="mt-2 text-base text-[var(--text-secondary)]">
              คุณต้องการส่งข้อมูลนี้ใช่หรือไม่?
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowConfirm(false)}
              >
                ยกเลิก
              </Button>
              <Button
                type="button"
                variant="cta"
                onClick={() => {
                  setShowConfirm(false);
                  onConfirm();
                }}
              >
                ยืนยัน
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Phase B — fullscreen loading overlay while submitting */}
      {submitting && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-white/80 backdrop-blur-md dark:bg-[var(--surface)]/80">
          <Loader2 className="h-12 w-12 animate-spin text-9e-brand" />
          <p className="mt-4 text-sm text-[var(--text-secondary)]">
            กำลังส่งข้อมูล...
          </p>
        </div>
      )}
    </>
  );
}

// ── Step 3: Thank-you ────────────────────────────────────────────

/**
 * ── THE TWO OPTIONAL PROPS, AND WHY THEY DEFAULT THE WAY THEY DO ───────────
 *
 * `title` and `closing` exist so the BUNDLE quotation can use this screen
 * instead of keeping a fourth success panel of its own. Both are optional and
 * both defaults reproduce exactly what this component rendered before they
 * existed, so the public wizard and anything else calling
 * `<StepComplete result={…} email={…} />` is byte-for-byte unchanged. That is
 * asserted, not intended: test/render/stepCompleteOptionalProps compares a
 * no-new-props render against markup captured from this file before the props
 * were added.
 *
 * THERE WAS A THIRD, `showReference`, AND IT IS GONE. It let a caller opt in to
 * the reference number; the bundle was its only user and stopped passing it, so
 * it became a prop with no caller — a field with no reader, which this codebase
 * keeps out whether the field is a Mongo key or a React prop.
 *
 * Deleting it took nothing with it. The reasoning it used to carry — why the
 * reference line stays commented out on the public and in-house flows — was
 * always a fact about THAT BLOCK rather than about a prop, and it now lives at
 * the block, in the quote branch below. Look there before restoring anything.
 *
 * `title` and `closing` affect the QUOTE branch only. The paid branch is
 * untouched — it is a card/PromptPay receipt, the bundle can never reach it (a
 * quotation carries no paymentMethod and no omiseToken at all), and widening it
 * would be scope nobody has asked for.
 */
export function StepComplete({
  result,
  email,
  title = null,
  closing = null,
}) {

  // ── Paid variant (card / PromptPay) ──────────────────────────────
  if (result?.kind === "paid") {
    const methodLabel =
      result.method === "promptpay" ? "QR PromptPay" : "บัตรเครดิต/เดบิต";
    return (
      <div className="rounded-9e-lg border border-[var(--surface-border)] bg-[var(--surface)] p-10 text-center shadow-9e-md">
        <SuccessPulseIcon className="mx-auto" />
        <h2 className="mt-6 text-2xl font-bold text-[var(--text-primary)]">
          ชำระเงินสำเร็จ
        </h2>
        {/* <p className="mt-3 text-sm text-[var(--text-secondary)]">
          เลขอ้างอิง:{" "}
          <span className="font-mono text-base font-bold text-9e-action">
            {referenceNumber}
          </span>
        </p> */}
        {/*
          Commented out deliberately, like its twin on the quote branch below,
          and for the same unknown reason — see the longer note there. It reads
          `referenceNumber`, a local that went when its last live reader did, so
          restoring this block means restoring that const too.
        */}
        {result.amount != null && (
          <p className="mt-4 text-sm text-[var(--text-secondary)]">
            ยอดชำระ:{" "}
            <span className="text-base font-bold text-[var(--text-primary)]">
              {formatTHB(result.amount)} บาท
            </span>
          </p>
        )}
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          ช่องทางชำระเงิน:{" "}
          <span className="font-semibold text-[var(--text-primary)]">
            {methodLabel}
          </span>
        </p>
        {email && (
          <p className="mt-4 text-sm text-[var(--text-secondary)]">
            เราได้ส่งใบเสร็จและอีเมลยืนยันไปที่{" "}
            <span className="font-semibold text-[var(--text-primary)]">
              {email}
            </span>{" "}
            แล้ว
          </p>
        )}
        <div className="mt-8">
          <Button asChild variant="outline">
            <Link href="/training-course">ดูคอร์สอื่นเพิ่มเติม</Link>
          </Button>
        </div>
      </div>
    );
  }

  // ── Quote variant (unchanged) ────────────────────────────────────
  return (
    <div className="rounded-9e-lg border border-[var(--surface-border)] bg-[var(--surface)] p-10 text-center shadow-9e-md">
      <SuccessPulseIcon className="mx-auto" />
      <h2 className="mt-6 text-2xl font-bold text-[var(--text-primary)]">
        {title ?? "ขอบคุณสำหรับการลงทะเบียน"}
      </h2>
      {/* <p className="mt-3 text-sm text-[var(--text-secondary)]">
        เลขอ้างอิง:{" "}
        <span className="font-mono text-base font-bold text-9e-action">
          {referenceNumber}
        </span>
      </p> */}
      {/*
        ── THE REFERENCE LINE ABOVE IS COMMENTED OUT ON PURPOSE ──────────────
        This note used to live on a prop and pointed here; it is written out
        HERE now, because it was always a fact about THIS BLOCK rather than
        about any prop, and the prop it hung on is gone.

        WHAT IS KNOWN: someone commented this line out deliberately, on the
        public and in-house quote flows, both of which are live. WHAT IS NOT
        KNOWN: why. Nobody working on this has found the reason.

        SO IT STAYS AS IT IS. Un-commenting it would put a reference number back
        in front of every public and in-house customer as a side effect of
        whatever change happened to be passing — and a change nobody can
        motivate, on two live paths, is the kind that gets discovered by a
        customer rather than in review. Restoring it is a decision about what a
        success screen owes a customer, taken deliberately and for all flows at
        once; it is not a tidy-up.

        A BUNDLE ONCE OPTED IN, VIA A `showReference` PROP, on the argument that
        a quotation is answered by a human days later and the number was the
        customer's only handle on it. That argument was WITHDRAWN: the
        confirmation email carries the number and is the copy a customer keeps.
        The prop had no callers left and was removed.

        IF YOU DO RESTORE THIS BLOCK: it reads `referenceNumber`, a local that
        went when its last live reader did. Bring back
        `const referenceNumber = result?.referenceNumber;` at the top of this
        component, or read `result.referenceNumber` here directly.
      */}
      {email && (
        <p className="mt-4 text-sm text-[var(--text-secondary)]">
          ทาง 9Expert ได้ส่งอีเมลยืนยันไปที่{" "}
          <span className="font-semibold text-[var(--text-primary)]">
            {email}
          </span>{" "}
          เรียบร้อย
        </p>
      )}
      {closing ?? (
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          ทั้งนี้ ทางบริษัทจะดำเนินการจัดส่งใบเสนอราคาเป็นเอกสาร PDF ให้ท่านทางอีเมลภายใน 3 วันทำการ <br />
หากไม่พบกรุณาตรวจสอบใน Junk Mail, Spam Mail อีกครั้ง
        </p>
      )}
      <div className="mt-8">
        <Button asChild variant="outline">
          <Link href="/training-course">ดูคอร์สอื่นเพิ่มเติม</Link>
        </Button>
      </div>
    </div>
  );
}

// ── Shared atoms ────────────────────────────────────────────────

/*
 * `Section` MOVED to components/registration/PreviewRows.jsx and is imported at
 * the top of this file, beside `ReadOnlyRow`, `AttendeeListView` and
 * `InvoiceView` — the three atoms that had already moved there, for the reason
 * that file's header gives.
 *
 * It moved because the BUNDLE quotation's review step renders the same titled
 * panel, and reaching back into this module for it would be the circular import
 * PreviewRows was created to avoid. The body went across unchanged, so every
 * `<Section>` on the step-2 preview renders exactly what it rendered before.
 */

/**
 * Walks the react-hook-form errors tree and collects only the user-facing
 * `.message` strings, deduplicated. Field paths (e.g.
 * `invoice.thaiAddress.addressLine`) are intentionally dropped so the summary
 * box shows friendly Thai messages instead of developer-facing paths.
 */
function collectMessages(errors, messages = new Set()) {
  for (const val of Object.values(errors)) {
    if (!val) continue;
    if (typeof val.message === "string" && val.message) {
      messages.add(val.message);
    } else if (typeof val === "object") {
      collectMessages(val, messages);
    }
  }
  return messages;
}

