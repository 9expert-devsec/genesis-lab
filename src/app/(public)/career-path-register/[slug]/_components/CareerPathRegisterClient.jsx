'use client';

/**
 * CareerPathRegisterClient — 3-step registration wizard.
 *
 *   Step 1  Course selection — curriculum-driven, with prerequisite
 *           enforcement based on group ORDER + cross-group date gates.
 *   Step 2  Coordinator / attendees / tax / note (react-hook-form + zod)
 *   Step 3  Read-only preview + submit
 *   Done    Thank-you panel
 *
 * Curriculum drives the form: each group is rendered in order, and a
 * later group is locked until all its predecessors are "complete":
 *   - Fixed group → every item has a selected schedule
 *   - Choice group → ≥ chooseMin selections in that group
 *
 * On top of that, every schedule the user picks in a later group must
 * start AFTER the latest training day across all selections in earlier
 * groups (rounds violating this are individually disabled).
 *
 * The Phase-1 `localCourses` field is no longer read; live MSDB
 * schedules come in via `schedulesByCourse[courseCode]`.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, ChevronUp, Loader2, Lock,
} from 'lucide-react';
// ADDED beside the statement above, per the repo's rule: the Transfer panel's
// history icon and its selected-row check.
import { Check, History } from 'lucide-react';
import { InvoiceFields } from '@/components/registration/InvoiceFields';
import { ThaiDateField } from '@/components/registration/ThaiDateField';
// ADDED beside the statement above rather than folded into it — the standing
// rule in this repo. THE ROUND PICKER, now shared with the bundle quotation
// wizard: this file's own course card and round chip, lifted out unchanged.
// The two palette tables moved with them and are read below by `badgeForType`
// and `displayType`, which keep the resolved-hybrid label a round chip never
// has to draw.
import {
  RoundPickCourseCard,
  RoundPickChip,
  ROUND_TYPE_BADGE,
  ROUND_TYPE_LABEL,
} from '@/components/registration/RoundPickCard';
import { SuccessPulseIcon } from '@/components/ui/SuccessPulseIcon';
import { formatInvoiceBranchLabel } from '@/lib/registration/branchLabel';
import { typedAttendeeRows } from '@/lib/registration/careerPathRoster';
import { createCareerPathRegistration } from '@/lib/actions/career-path-registrations';
import { isValidThaiPhone } from '@/lib/registration/thaiPhone';
import { useRevealFieldError } from '@/lib/registration/useRevealFieldError';
import { cn } from '@/lib/utils';
import { withAttribution } from '@/lib/attribution/attributionStore';
import { trackRegisterCareerPath } from '@/lib/analytics/conversions';
import {
  itemCode,
  isChoiceGroup,
  groupItems,
  isPickResolved,
  isGroupSatisfied,
  sortedDates,
  minDateOf,
  maxDateOf,
  isAfter,
  pairViolations,
  roundBlocker,
  isTransfer,
  isManualTransfer,
  maxTransfers,
  transferLimitError,
  transferRoundAllowed,
  transferWindowStart,
  pruneTransferPicks,
  manualTransferRoundError,
  dayRangeKeys,
  shiftDaysKey,
  TRANSFER_LIMIT_HINT,
  TRANSFER_OUT_OF_WINDOW_MESSAGE,
  prerequisiteLock,
  prerequisiteLockMessage,
  prerequisiteLockViolations,
  prerequisiteClearedNotice,
  unsatisfiedPrerequisites,
  clearLockedPicks,
  thaiListParts,
  PREREQUISITE_LOCK_TEXT,
} from '@/lib/career-paths/prerequisiteOrder';
import { HoneypotField, readHoneypot } from '@/components/forms/HoneypotField';
// รู้จัก 9Expert จากช่องทางใด: one control, one rule, one display text.
import { ReferralSourceFormField, withReferralSourceRequired } from '@/components/registration/ReferralSourceField';
import { referralSourceSchema } from '@/lib/schemas/referralSource';
import {
  REFERRAL_MESSAGES,
  REFERRAL_SOURCE_QUESTION,
  emptyReferralSource,
  formatReferralSource,
  isReferralSourceComplete,
} from '@/lib/registration/referralSource';

// ── Constants ───────────────────────────────────────────────────

// Each step is its own route (`/career-path-register/[slug]/step-1..4`), so a
// step change remounts this component and clears React state. Picks + form live
// in a draft, the success screen in a result — both scoped by slug so two
// career paths open in one tab never share either.
/**
 * What the "!" beside a course's Transfer button explains. A constant so Sales
 * can reword it without anyone touching the popover; line breaks are kept.
 */
export const TRANSFER_EXPLAINER = `Transfer Module สิทธิ์สำหรับผู้ที่เคยอบรม Public Training ในหลักสูตรภายใต้ Career Path นี้
สามารถใช้สิทธิ์ยกเว้นการเรียนหลักสูตรเดิมและหักค่าลงทะเบียนหลักสูตรเดิมออกจากค่าใช้จ่าย โดยมีเงื่อนไขดังนี้
- หลักสูตรที่เคยเรียนต้องเรียนจบมาแล้วไม่เกิน 1 ปี นับจากวันที่สมัคร Career Path
- ต้องเป็นผู้เรียนท่านเดิมและมาจากบริษัทเดิม
- ทีมขายจะตรวจสอบประวัติการอบรมและแจ้งค่าใช้จ่ายอีกครั้ง`;

/** What the customer sees as a transfer's format — Sales confirms it later. */
const TRANSFER_CUSTOMER_LABEL = 'รอตรวจสอบสิทธิ์ Transfer';

const DRAFT_KEY_PREFIX = 'career-path-register-v1:';
const RESULT_KEY_PREFIX = 'career-path-register-result-v1:';

function readSession(key) {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeSession(key, value) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function removeSession(key) {
  try {
    sessionStorage.removeItem(key);
  } catch {}
}

/**
 * The two palette tables MOVED to components/registration/RoundPickCard, with
 * the chip that was their first reader, and are aliased back here under their
 * old names so the two helpers below read exactly as they did. Aliased rather
 * than renamed at their call sites: those helpers are about a RESOLVED pick's
 * compound type (`Hybrid (Classroom)`), which is a different subject from a
 * round chip, and renaming them would imply they moved too.
 */
const TYPE_BADGE = ROUND_TYPE_BADGE;
const TYPE_LABEL = ROUND_TYPE_LABEL;

const THAI_MONTHS = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
];

const inputClass =
  'w-full rounded-9e-md border border-[var(--surface-border)] bg-white px-3 py-2 text-sm text-9e-navy placeholder:text-9e-slate-dp-50 focus:outline-none focus:ring-2 focus:ring-9e-action/30 dark:bg-[#0D1B2A] dark:text-white';

// ── Date helpers ────────────────────────────────────────────────
// `sortedDates` / `minDateOf` / `maxDateOf` / `isAfter` MOVED to
// lib/career-paths/prerequisiteOrder (imported above) — the server re-check
// reads round spans through the same functions.

function formatThaiRange(dates) {
  const s = sortedDates(dates);
  if (s.length === 0) return '—';
  const start = new Date(s[0]);
  const end   = new Date(s[s.length - 1]);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return '—';
  const buddhistYear = start.getFullYear() + 543;
  if (s.length === 1) {
    return `${start.getDate()} ${THAI_MONTHS[start.getMonth()]} ${buddhistYear}`;
  }
  if (start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear()) {
    return `${start.getDate()}–${end.getDate()} ${THAI_MONTHS[start.getMonth()]} ${buddhistYear}`;
  }
  return `${start.getDate()} ${THAI_MONTHS[start.getMonth()]} – ${end.getDate()} ${THAI_MONTHS[end.getMonth()]} ${buddhistYear}`;
}

// Resolved hybrid picks have a type like "Hybrid (Classroom)" that
// isn't in TYPE_BADGE/TYPE_LABEL. These helpers fall back to the base
// hybrid styling while still rendering the full label string.
function badgeForType(type) {
  const lower = String(type ?? '').toLowerCase();
  if (TYPE_BADGE[lower]) return TYPE_BADGE[lower];
  if (lower.startsWith('hybrid')) return TYPE_BADGE.hybrid;
  return 'bg-gray-100 text-gray-700 border-gray-200';
}

function displayType(type) {
  const lower = String(type ?? '').toLowerCase();
  return TYPE_LABEL[lower] ?? type ?? '—';
}

// ── Validation helpers ─────────────────────────────────────────
//
// Phone validation is src/lib/registration/thaiPhone.js's isValidThaiPhone —
// imported above. This file used to carry its own copy (isValidContactPhone),
// which duplicated the domestic mobile/landline+extension rules but never
// handled a leading "+" at all (it stripped non-digits unconditionally, so a
// real +66 number's digits-only view starts with "66", matches neither the
// 06/08/09 nor 01-05/07 prefix set, and was rejected outright). Deleted
// rather than kept as a second implementation two flows could quietly drift
// apart on.

// Invoice shape mirrors what `InvoiceFields` reads/writes via RHF.
// Address sub-objects can be `null` (the inactive branch when country
// flips) — InvoiceFields' internal `handleCountryChange` does that to
// stop zod from validating the inactive side.
const thaiAddressShape = z.object({
  addressLine: z.string().default(''),
  subDistrict: z.string().default(''),
  district:    z.string().default(''),
  province:    z.string().default(''),
  postalCode:  z.string().default(''),
});

const intlAddressShape = z.object({
  line1:      z.string().default(''),
  line2:      z.string().default(''),
  city:       z.string().default(''),
  state:      z.string().default(''),
  postalCode: z.string().default(''),
  country:    z.string().default(''),
});

const invoiceShape = z.object({
  type:        z.enum(['individual', 'corporate']).default('individual'),
  country:     z.enum(['TH', 'OTHER']).default('TH'),
  firstName:   z.string().default(''),
  lastName:    z.string().default(''),
  companyName: z.string().default(''),
  /**
   * THE THREE FIELDS `InvoiceFields` ACTUALLY WRITES.
   *
   * This shape declared a single `branch` string, which `InvoiceFields` and
   * `BranchFields` stopped writing when the structured pair replaced it. zod is
   * in strip mode, so `branchType`, `branchCode` and `branchFree` were deleted
   * from the submission before `handleConfirm` ever saw them and the payload's
   * `companyBranch: inv.branch` was the empty string on every registration ever
   * filed. The customer picked สำนักงานใหญ่ or typed a branch number, saw it on
   * the review step, and it was gone by the time the document was created.
   *
   * Same names, same enum and same default as the public flow's schema — see
   * the note on the model, and src/lib/registration/branchLabel.js for the one
   * place any of the three becomes a label.
   */
  branchType:  z.enum(['head_office', 'branch']).default('head_office'),
  branchCode:  z.string().default(''),
  branchFree:  z.string().default(''),
  taxId:       z.string().default(''),
  thaiAddress:          thaiAddressShape.nullable().optional(),
  internationalAddress: intlAddressShape.nullable().optional(),
});

const baseSchema = z.object({
  contactFirstName: z.string().trim().min(1, 'กรุณากรอกชื่อ'),
  contactLastName:  z.string().trim().min(1, 'กรุณากรอกนามสกุล'),
  contactEmail:     z.string().trim().email('อีเมลไม่ถูกต้อง'),
  contactPhone:     z.string().refine(isValidThaiPhone, 'รูปแบบเบอร์โทรไม่ถูกต้อง'),
  isCoordinator:    z.boolean().default(false),
  attendeeCount:    z.coerce.number().int().min(1).default(1),
  skipAttendee:     z.boolean().default(false),
  attendees: z.array(
    z.object({
      firstName: z.string().default(''),
      lastName:  z.string().default(''),
      email:     z.string().default(''),
      phone:     z.string().default(''),
    })
  ).default([]),

  invoice: invoiceShape,

  note: z.string().default(''),

  // On the schema so zod's strip mode keeps it; the resolver below adds the
  // form's "required" half (the server action accepts a missing answer).
  referralSource: referralSourceSchema,
}).superRefine((val, ctx) => {
  const inv = val.invoice ?? {};
  if (inv.type === 'individual') {
    if (!inv.firstName?.trim()) {
      ctx.addIssue({ code: 'custom', path: ['invoice', 'firstName'], message: 'กรุณากรอกชื่อ' });
    }
    if (!inv.lastName?.trim()) {
      ctx.addIssue({ code: 'custom', path: ['invoice', 'lastName'], message: 'กรุณากรอกนามสกุล' });
    }
  } else if (inv.type === 'corporate') {
    if (!inv.companyName?.trim()) {
      ctx.addIssue({ code: 'custom', path: ['invoice', 'companyName'], message: 'กรุณากรอกชื่อบริษัท' });
    }
    // Thai 13-digit tax ID enforced only for TH; international is free-text + optional.
    if (inv.country === 'TH') {
      const digits = String(inv.taxId ?? '').replace(/\D/g, '');
      if (!/^\d{13}$/.test(digits)) {
        ctx.addIssue({
          code: 'custom',
          path: ['invoice', 'taxId'],
          message: 'เลขประจำตัวผู้เสียภาษี 13 หลัก',
        });
      }
    }
  }

  if (val.skipAttendee) return;
  const need = val.isCoordinator
    ? Math.max(0, val.attendeeCount - 1)
    : val.attendeeCount;
  for (let i = 0; i < need; i++) {
    const a = val.attendees[i] ?? {};
    if (!a.firstName?.trim()) {
      ctx.addIssue({ code: 'custom', path: ['attendees', i, 'firstName'], message: 'กรุณากรอกชื่อ' });
    }
    if (!a.lastName?.trim()) {
      ctx.addIssue({ code: 'custom', path: ['attendees', i, 'lastName'], message: 'กรุณากรอกนามสกุล' });
    }
  }
});

const step2Resolver = withReferralSourceRequired(zodResolver(baseSchema));

const EMPTY_THAI_ADDRESS = {
  addressLine: '', subDistrict: '', district: '', province: '', postalCode: '',
};

const EMPTY_INVOICE = {
  type: 'individual',
  country: 'TH',
  firstName: '',
  lastName: '',
  companyName: '',
  branchType: 'head_office',
  branchCode: '',
  branchFree: '',
  taxId: '',
  thaiAddress: EMPTY_THAI_ADDRESS,
  internationalAddress: null,
};

// ── Curriculum helpers ──────────────────────────────────────────
// `itemCode`, `isChoiceGroup`, `groupItems`, `isPickResolved` and
// `isGroupSatisfied` MOVED to lib/career-paths/prerequisiteOrder (imported
// above) — the server re-check applies the same group rules.

function itemName(item) {
  return String(item?.snap?.name ?? item?.externalName ?? itemCode(item) ?? '');
}

// Total required count across all groups — what the bottom counter
// divides by. Fixed = items.length; Choice = chooseMin (defaults to 1).
function totalRequired(curriculum) {
  let n = 0;
  for (const g of curriculum) {
    const items = groupItems(g);
    if (isChoiceGroup(g)) n += Math.max(1, Number(g?.chooseMin) || 1);
    else n += items.length;
  }
  return n;
}

// `eligible`        — prior groups all satisfied
// `latestPriorDate` — max(end-date) across all selections in prior groups,
//                     TRANSFERS EXCLUDED: a transferred course was attended in
//                     the past and imposes no date on later groups.
function computeGroupEligibility(curriculum, selected) {
  const out = [];
  let priorOk = true;
  let latestPriorDate = null;

  for (let i = 0; i < curriculum.length; i++) {
    out.push({ eligible: priorOk, latestPriorDate });

    // Update for the next iteration: collect this group's dates and
    // whether it's complete.
    const g = curriculum[i];
    for (const item of groupItems(g)) {
      const sel = selected[itemCode(item)];
      if (!sel || isTransfer(sel)) continue;
      const endStr = maxDateOf(sel.dates);
      if (endStr && (!latestPriorDate || endStr > latestPriorDate)) {
        latestPriorDate = endStr;
      }
    }
    priorOk = priorOk && isGroupSatisfied(g, selected);
  }
  return out;
}

// Build a `{ courseCode → name }` lookup once so item-level prereq
// messages can render readable course names instead of bare codes.
function buildCodeToName(curriculum) {
  const map = {};
  for (const g of curriculum) {
    for (const it of groupItems(g)) {
      const code = itemCode(it);
      if (code) map[code] = itemName(it);
    }
  }
  return map;
}

// Manual item-level prerequisites (admin-configured on each curriculum
// item). Independent of the group-order rule — a course in group 1 can
// require another course in group 1.
//
// They are an ORDER between two picks, not a "pick this first" gate: the
// rule lives in lib/career-paths/prerequisiteOrder (shared with the server
// re-check), and an unpicked prerequisite imposes nothing. This turns a
// `roundBlocker` result into the sentence a greyed round / locked card shows,
// naming the blocking pick and its round.
function pairBlockReason(block, selected, codeToName) {
  if (!block) return null;
  const name = codeToName[block.code] ?? block.code;
  const sel = selected[block.code];
  const round = sel?.round ?? formatThaiRange(sel?.dates);
  return block.needs === 'after'
    ? `ต้องเริ่มหลัง ${name} (${round})`
    : `ต้องจบก่อน ${name} (${round})`;
}

// ── Main component ─────────────────────────────────────────────

export function CareerPathRegisterClient({
  careerPath,
  // Transfer Module: past rounds per canonical course code (see
  // getCareerPathPastSchedules) and Bangkok's today, the day the window is
  // judged against — the server's, not the visitor's clock.
  pastSchedulesByCourse = {},
  todayKey = '',
  slug,
  step: urlStep = 1,
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const draftKey = `${DRAFT_KEY_PREFIX}${slug}`;
  const resultKey = `${RESULT_KEY_PREFIX}${slug}`;

  const curriculum = useMemo(
    () => (Array.isArray(careerPath?.curriculum) ? careerPath.curriculum : []),
    [careerPath]
  );
  const schedulesByCourse = careerPath?.schedulesByCourse ?? {};

  // selected: { [courseCode]: { courseName, courseCode, scheduleId,
  //                             dates, type, startDate, endDate, round } }
  // `type` starts as 'hybrid' for hybrid picks; once the user resolves
  // the sub-mode it flips to "Hybrid (Classroom)" or "Hybrid (MS Teams)".
  const [selected, setSelected] = useState({});
  // hybridChoice: { [scheduleId]: 'Classroom' | 'MS Teams' }
  // Drives the radio buttons under hybrid rounds. Lives separately from
  // `selected` so re-clicking a hybrid round preserves whichever sub-
  // mode the user already chose.
  const [hybridChoice, setHybridChoice] = useState({});
  // step values — derived from the route, `/step-N` is `N - 1` here so the
  // render below and the on-screen Stepper read exactly as they always did:
  //   0 — course selection (pre-step, no number)   /step-1
  //   1 — personal info                            /step-2
  //   2 — preview / confirm                        /step-3
  //   3 — thank-you (handled by `result` panel)    /step-4
  const step = urlStep - 1;
  const [formData, setFormData] = useState(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [result, setResult] = useState(null);
  const [hydrated, setHydrated] = useState(false);
  // A submit in flight or done — blocks a second createCareerPathRegistration
  // from a double click before `submitting` has re-rendered the button.
  const submitLockRef = useRef(false);

  const codeToName = useMemo(() => buildCodeToName(curriculum), [curriculum]);

  // Build a step URL that keeps every query param.
  const stepHref = useCallback(
    (n) => {
      const q = new URLSearchParams(searchParams.toString()).toString();
      return `/career-path-register/${slug}/step-${n}${q ? `?${q}` : ''}`;
    },
    [searchParams, slug],
  );

  // On mount, rehydrate from sessionStorage. A later step whose data is missing
  // or no longer valid is sent to the earliest step that still is, with the
  // query kept; `hydrated` stays false so nothing renders before the replace.
  useEffect(() => {
    if (urlStep === 4) {
      const done = readSession(resultKey);
      if (!done?.result) {
        router.replace(stepHref(1));
        return;
      }
      setResult(done.result);
      setFormData(done.formData ?? null);
      setHydrated(true);
      return;
    }

    if (urlStep === 1) {
      // A fresh start — the previous registration's receipt is done with.
      removeSession(resultKey);
    }

    const draft = readSession(draftKey);

    // A stored pick survives only while its course is still in the curriculum
    // and its round is still offered (schedulesByCourse is re-fetched live on
    // every render of this route — rounds close and fill between visits).
    const offered = new Set();
    for (const g of curriculum) {
      for (const it of groupItems(g)) {
        const code = itemCode(it);
        for (const s of schedulesByCourse[code] ?? []) {
          offered.add(`${code}|${String(s?._id ?? '')}`);
        }
      }
    }
    let restoredSelected = {};
    let droppedPick = false;
    for (const [code, sel] of Object.entries(draft?.selected ?? {})) {
      // Transfers are judged against the PAST rounds below, not this list.
      if (isTransfer(sel) || offered.has(`${code}|${sel?.scheduleId}`)) restoredSelected[code] = sel;
      else droppedPick = true;
    }
    // A stored transfer survives while its past round is still listed and
    // still inside the window (a manual one, while its typed days still pass);
    // past maxTransfers the first in course order are kept, and a complete
    // selection of transfers only loses its last.
    const prunedTransfers = pruneTransferPicks(
      curriculum,
      restoredSelected,
      pastSchedulesByCourse,
      todayKey
    );
    restoredSelected = prunedTransfers.picks;
    if (prunedTransfers.dropped) droppedPick = true;
    // A draft saved before the prerequisite-order rule (or against rounds
    // that have since moved) can hold a pair that breaks it. Drop the
    // DEPENDENT of each broken pair until none is left — the prerequisite
    // pick is the one the customer has to take first, so it is the one kept.
    for (let broken = pairViolations(curriculum, restoredSelected); broken.length; broken = pairViolations(curriculum, restoredSelected)) {
      delete restoredSelected[broken[0].dependent];
      droppedPick = true;
    }
    // …and a round on a course whose prerequisite is no longer picked or
    // transferred (the prerequisite lock), down the chain.
    const unlocked = clearLockedPicks(curriculum, restoredSelected);
    if (Object.keys(unlocked.cleared).length) {
      restoredSelected = unlocked.picks;
      droppedPick = true;
    }
    const keptIds =new Set(Object.values(restoredSelected).map((s) => s.scheduleId));
    const restoredHybrid = {};
    for (const [sid, val] of Object.entries(draft?.hybridChoice ?? {})) {
      if (keptIds.has(sid)) restoredHybrid[sid] = val;
    }
    const restoredForm = draft?.formData ?? null;

    if (droppedPick) {
      writeSession(draftKey, {
        selected: restoredSelected,
        hybridChoice: restoredHybrid,
        formData: restoredForm,
      });
    }

    // `droppedPick` already covers a broken prerequisite pair (dropped above).
    const picksOk =
      !droppedPick &&
      curriculum.length > 0 &&
      curriculum.every((g) => isGroupSatisfied(g, restoredSelected));
    if (urlStep >= 2 && !picksOk) {
      router.replace(stepHref(1));
      return;
    }
    // …and a step-2 form confirmed BEFORE the referral question existed has
    // no answer: back to step 2 (every other field restores from this draft),
    // where the question is flagged. Never left to fail at submit.
    if (urlStep === 3 && (!restoredForm || !isReferralSourceComplete(restoredForm.referralSource))) {
      router.replace(stepHref(2));
      return;
    }

    setSelected(restoredSelected);
    setHybridChoice(restoredHybrid);
    setFormData(restoredForm);
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the draft current while the user picks, so a refresh on step 1 keeps
  // every pick (step transitions save it too). Never once a result exists —
  // the draft is consumed on success.
  useEffect(() => {
    if (!hydrated || result) return;
    writeSession(draftKey, { selected, hybridChoice, formData });
  }, [hydrated, result, selected, hybridChoice, formData, draftKey]);

  // Prune hybridChoice when its schedule is no longer referenced by any
  // `selected` entry — covers toggle-off, switching rounds, and the
  // cascading drops the stale-dependent loop performs after any pick.
  useEffect(() => {
    const activeIds = new Set();
    for (const sel of Object.values(selected)) {
      if (sel?.scheduleId) activeIds.add(sel.scheduleId);
    }
    setHybridChoice((cur) => {
      let changed = false;
      const pruned = {};
      for (const [sid, val] of Object.entries(cur)) {
        if (activeIds.has(sid)) pruned[sid] = val;
        else changed = true;
      }
      return changed ? pruned : cur;
    });
  }, [selected]);

  // User clicked Classroom or MS Teams under a selected hybrid round.
  // Updates both:
  //   • hybridChoice[scheduleId] for the radio UI
  //   • selected[code].type → "Hybrid (Classroom)" / "Hybrid (MS Teams)"
  //     so isPickResolved() returns true and the group counts as
  //     satisfied.
  function handleHybridChoice(code, scheduleId, choice) {
    setHybridChoice((cur) => ({ ...cur, [scheduleId]: choice }));
    setSelected((cur) => {
      const sel = cur[code];
      if (!sel || sel.scheduleId !== scheduleId) return cur;
      return {
        ...cur,
        [code]: { ...sel, type: `Hybrid (${choice})` },
      };
    });
  }

  const eligibility = useMemo(
    () => computeGroupEligibility(curriculum, selected),
    [curriculum, selected]
  );

  // `{ [code]: prerequisiteCode }` — cards whose round settlePicks cleared
  // because that prerequisite stopped being picked / transferred. Derived by
  // diffing consecutive selections rather than inside the setSelected updater
  // (which must stay pure). A card's notice goes once it holds a pick again.
  const [clearedBecause, setClearedBecause] = useState({});
  const prevSelectedRef = useRef(null);
  useEffect(() => {
    const prev = prevSelectedRef.current;
    prevSelectedRef.current = selected;
    if (!prev) return;
    setClearedBecause((cur) => {
      const next = { ...cur };
      let changed = false;
      for (const code of Object.keys(cur)) {
        if (selected[code]) {
          delete next[code];
          changed = true;
        }
      }
      for (const [code, pick] of Object.entries(prev)) {
        if (!pick || isTransfer(pick) || selected[code]) continue;
        const cause = unsatisfiedPrerequisites(curriculum, selected, code).find((p) => prev[p]);
        if (cause) {
          next[code] = cause;
          changed = true;
        }
      }
      return changed ? next : cur;
    });
  }, [selected, curriculum]);

  // ── selection mutation ──────────────────────────────────────

  function pickSchedule(group, item, schedule) {
    const code = itemCode(item);
    const dates = schedule.dates ?? [];
    const startDate = minDateOf(dates);
    const endDate   = maxDateOf(dates);
    const type      = String(schedule.type ?? '').toLowerCase();

    const entry = {
      courseName: itemName(item),
      courseCode: code,
      scheduleId: String(schedule._id ?? ''),
      dates,
      type,
      startDate: startDate ?? '',
      endDate:   endDate   ?? '',
      round:     formatThaiRange(dates),
    };

    applyPick(group, code, entry);
  }

  // Transfer Module: pick a PAST round the learner attended. It REPLACES the
  // course's future pick (if any) and goes through the same group handling as
  // any pick. Refused at the limit unless this course is already one.
  function pickTransfer(group, item, past) {
    const code = itemCode(item);
    if (transferCount >= transferLimit && !isTransfer(selected[code])) return;
    if (!transferRoundAllowed(past?.dates, todayKey)) return;
    const dates = Array.isArray(past.dates) ? past.dates : [];
    applyPick(group, code, {
      courseName: itemName(item),
      courseCode: code,
      scheduleId: String(past.scheduleId ?? ''),
      dates,
      type: 'transfer',
      startDate: minDateOf(dates) ?? '',
      endDate:   maxDateOf(dates) ?? '',
      round:     formatThaiRange(dates),
    });
  }

  // A transfer of a round the learner typed (first / last day) because it was
  // not in the past-round list. Same limit and group handling as pickTransfer;
  // no round id — the server re-judges the two days alone.
  function pickManualTransfer(group, item, start, end) {
    const code = itemCode(item);
    if (transferCount >= transferLimit && !isTransfer(selected[code])) return;
    if (manualTransferRoundError(start, end, todayKey)) return;
    const dates = dayRangeKeys(start, end);
    applyPick(group, code, {
      courseName: itemName(item),
      courseCode: code,
      scheduleId: null,
      transferManual: true,
      dates,
      type: 'transfer',
      startDate: start,
      endDate:   end,
      round:     formatThaiRange(dates),
    });
  }

  // "ยกเลิก Transfer" — the course goes back to having no pick at all.
  function cancelTransfer(code) {
    setSelected((cur) => {
      if (!isTransfer(cur[code])) return cur;
      const next = { ...cur };
      delete next[code];
      return settlePicks(next, code);
    });
  }

  function applyPick(group, code, entry) {
    setSelected((cur) => {
      const next = { ...cur };

      // Toggle off if same round clicked again.
      if (next[code]?.scheduleId === entry.scheduleId) {
        delete next[code];
      } else {
        // Choice group with chooseMax=1 → exclusive: clear other items
        // in this group before adding.
        if (isChoiceGroup(group)) {
          const max = Math.max(1, Number(group?.chooseMax) || 1);
          if (max === 1) {
            for (const sibling of groupItems(group)) {
              const sCode = itemCode(sibling);
              if (sCode !== code) delete next[sCode];
            }
          } else {
            // chooseMax > 1: refuse if already at max and we're adding
            // a NEW course (re-picking a different round on an existing
            // course is fine — it's a swap, not an addition).
            const isReplacing = Boolean(next[code]);
            const cur = groupItems(group).filter((it) => next[itemCode(it)]).length;
            if (!isReplacing && cur >= max) {
              return cur; // no-op — caller already disables; defensive guard
            }
          }
        }
        next[code] = entry;
      }

      return settlePicks(next, code);
    });
  }

  // Drop downstream selections that are now invalid (their prior group is no
  // longer satisfied, OR their start date is now <= the new latest prior
  // date), then any pick that breaks a prerequisite pair with `code`'s. Loop
  // until stable. Mutates and returns `next`.
  //
  // A TRANSFER is exempt from the date rule — it was attended in the past —
  // but not from the group lock: a later group still needs its earlier groups
  // satisfied, transferred or not. Pairs already skip transfers.
  function settlePicks(next, code) {
    let changed = true;
    while (changed) {
      changed = false;
      const elig = computeGroupEligibility(curriculum, next);
      for (let gi = 0; gi < curriculum.length; gi++) {
        const { eligible, latestPriorDate } = elig[gi];
        for (const item2 of groupItems(curriculum[gi])) {
          const c2 = itemCode(item2);
          const sel = next[c2];
          if (!sel) continue;
          if (!eligible) {
            delete next[c2];
            changed = true;
            continue;
          }
          if (isTransfer(sel)) continue;
          if (latestPriorDate && !isAfter(sel.startDate, latestPriorDate)) {
            delete next[c2];
            changed = true;
            continue;
          }
        }
      }
      // Prerequisite pairs: a pick that now breaks a pair with another
      // pick loses that OTHER pick — the one just made is what the user
      // asked for. An unpicked prerequisite imposes nothing, so nothing
      // is dropped for being "picked before its prerequisite".
      for (const { dependent, prerequisite } of pairViolations(curriculum, next)) {
        const other = dependent === code ? prerequisite : dependent;
        if (next[other]) {
          delete next[other];
          changed = true;
        }
      }
      // Prerequisite lock: a round on a course whose prerequisite is no longer
      // picked or transferred is cleared, down the chain (A → B → C). Its card
      // relocks and says why — see `clearedBecause` below.
      for (const c of Object.keys(clearLockedPicks(curriculum, next).cleared)) {
        delete next[c];
        changed = true;
      }
    }

    return next;
  }

  // ── progress ───────────────────────────────────────────────

  const total = useMemo(() => totalRequired(curriculum), [curriculum]);
  const selectedCount = useMemo(() => {
    // For Choice groups with chooseMin, cap counted picks at chooseMin
    // so the X/Y counter measures "completeness" not raw selections.
    // Unresolved hybrid picks don't count.
    let n = 0;
    for (const g of curriculum) {
      const items = groupItems(g);
      const picks = items.filter((it) => isPickResolved(selected[itemCode(it)])).length;
      if (isChoiceGroup(g)) {
        n += Math.min(picks, Math.max(1, Number(g?.chooseMin) || 1));
      } else {
        n += picks;
      }
    }
    return n;
  }, [curriculum, selected]);

  const transferPicks = Object.values(selected).filter(isTransfer);
  const transferCount = transferPicks.length;
  // At least one course must be one the learner actually attends.
  const transferLimit = useMemo(() => maxTransfers(curriculum), [curriculum]);

  const canProceed =
    curriculum.length > 0 &&
    curriculum.every((g) => isGroupSatisfied(g, selected)) &&
    pairViolations(curriculum, selected).length === 0 &&
    prerequisiteLockViolations(curriculum, selected).length === 0 &&
    transferLimitError(curriculum, selected) === null &&
    transferPicks.every((p) =>
      isManualTransfer(p)
        ? manualTransferRoundError(p.startDate, p.endDate, todayKey) === null
        : transferRoundAllowed(p.dates, todayKey)
    );

  // ── step transitions ───────────────────────────────────────

  // Every transition saves the draft before it navigates: the next step is a
  // fresh mount that rebuilds itself from storage.
  function handleStep1Next() {
    if (!canProceed) return;
    writeSession(draftKey, { selected, hybridChoice, formData });
    router.push(stepHref(2));
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleStep2Next(data) {
    setFormData(data);
    writeSession(draftKey, { selected, hybridChoice, formData: data });
    router.push(stepHref(3));
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleConfirm() {
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const selectedCourses = [];
      for (const g of curriculum) {
        for (const item of groupItems(g)) {
          const sel = selected[itemCode(item)];
          if (!sel) continue;
          selectedCourses.push({
            courseName: sel.courseName,
            courseCode: sel.courseCode,
            round:      sel.round,
            startDate:  sel.startDate,
            endDate:    sel.endDate,
            // THE RAW DAYS, unformatted. `round` is a label this file computed
            // for the SCREEN and it collapses 8, 10, 12 to "8–12"; the day list
            // is the only thing on the document that still knows the round has
            // a hole in it. See the note on `dates` in CareerPathRegistration.
            dates:      Array.isArray(sel.dates) ? sel.dates : [],
            type:       sel.type,
            scheduleId: sel.scheduleId,
            // A typed transfer round: the server judges startDate / endDate.
            ...(isManualTransfer(sel) ? { transferManual: true } : {}),
          });
        }
      }

      const careerSlug = (careerPath.api_slug ?? '').replace(/-career-path$/, '');

      // Map the nested `invoice` form shape (produced by InvoiceFields)
      // back to the flat tax columns the CareerPathRegistration model
      // expects. International addresses get squashed into the same
      // five flat fields: line1+line2 → taxAddress, state → province,
      // city → subdistrict, postalCode passes through.
      const inv = formData.invoice ?? {};
      const isThai = inv.country === 'TH';
      const intl = inv.internationalAddress ?? {};
      const taxPayload = {
        taxType:       inv.type === 'corporate' ? 'company' : 'personal',
        taxFirstName:  inv.firstName    ?? '',
        taxLastName:   inv.lastName     ?? '',
        companyName:   inv.companyName  ?? '',
        // `companyBranch` is NOT written — it is the legacy path, and mapping
        // it from `inv.branch` (a key nothing writes any more) is exactly how
        // the branch was being lost. The three the form fills go through
        // instead; branchLabel.js turns whichever applies into text.
        branchType:    inv.branchType ?? 'head_office',
        branchCode:    inv.branchCode ?? '',
        branchFree:    inv.branchFree ?? '',
        companyTaxId:  inv.type === 'corporate' ? (inv.taxId ?? '') : '',
        personalTaxId: inv.type === 'individual' ? (inv.taxId ?? '') : '',
        // WHICH MAPPING produced the five flat columns below, and the country
        // the customer typed. Without the flag `province` holding "California"
        // reads as a Thai province; without the name an international invoice
        // address has no country on it at all.
        invoiceCountry: isThai ? 'TH' : 'OTHER',
        countryName:    isThai ? '' : (intl.country ?? ''),
        taxAddress: isThai
          ? (inv.thaiAddress?.addressLine ?? '')
          : `${intl.line1 ?? ''} ${intl.line2 ?? ''}`.trim(),
        province:    isThai ? (inv.thaiAddress?.province    ?? '') : (intl.state      ?? ''),
        district:    isThai ? (inv.thaiAddress?.district    ?? '') : '',
        subdistrict: isThai ? (inv.thaiAddress?.subDistrict ?? '') : (intl.city       ?? ''),
        zipcode:     isThai ? (inv.thaiAddress?.postalCode  ?? '') : (intl.postalCode ?? ''),
      };

      const payload = {
        careerPathId:    careerPath.career_path_id ?? String(careerPath._id ?? ''),
        careerName:      careerPath.title ?? '',
        careerSlug,
        selectedCourses,
        contactFirstName: formData.contactFirstName,
        contactLastName:  formData.contactLastName,
        contactEmail:     formData.contactEmail,
        contactPhone:     formData.contactPhone,
        isCoordinator:    formData.isCoordinator,
        attendeeCount:    formData.attendeeCount,
        skipAttendee:     formData.skipAttendee,
        attendees:        formData.skipAttendee ? [] : formData.attendees ?? [],
        ...taxPayload,
        note: formData.note,
        referralSource: formData.referralSource,
      };

      const res = await createCareerPathRegistration(withAttribution({ ...payload, ...readHoneypot() }));
      if (res?.ok) {
        trackRegisterCareerPath({
          registrationId: res.id,
          careerPath: careerSlug,
          leadChannel: res.leadChannel,
        });
        // `res.id` is deliberately NOT kept. It was carried only to print on the
        // success screen, and that line is gone; state whose last reader has
        // been deleted is how a value comes back looking like it was always
        // needed. The document's `_id` is unchanged — this is client state.
        //
        // The draft is consumed (a second registration in this tab starts
        // empty, and Back to /step-3 finds nothing to resubmit); the result is
        // stored so /step-4 — and a refresh of it — can show the panel. The
        // lock stays held: this mount is done submitting.
        removeSession(draftKey);
        writeSession(resultKey, {
          result: { submitted: true },
          formData: { contactEmail: formData.contactEmail },
        });
        setResult({ submitted: true });
        router.push(stepHref(4));
        if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        submitLockRef.current = false;
        setSubmitError(res?.error || 'ส่งข้อมูลไม่สำเร็จ');
      }
    } catch (err) {
      submitLockRef.current = false;
      setSubmitError(err?.message ?? 'ส่งข้อมูลไม่สำเร็จ');
    } finally {
      setSubmitting(false);
    }
  }

  // ── render ──────────────────────────────────────────────────

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 lg:px-6">
      {/* Honeypot (security round 2): invisible, unreachable, read on submit. */}
      <HoneypotField />
      {/* Banner is the first thing the visitor sees. When the admin
          hasn't uploaded one, fall back to a plain title so the page
          still has a recognisable header. */}
      {careerPath.registerBannerUrl ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <div className="mb-6 w-full overflow-hidden rounded-2xl">
          <img
            src={careerPath.registerBannerUrl}
            alt={careerPath.title ?? 'Career Path banner'}
            className="h-auto w-full object-cover"
          />
        </div>
      ) : (
        <div className="mb-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-9e-action">
            สมัคร Career Path
          </p>
          <h1 className="text-2xl font-bold text-9e-navy dark:text-white">
            {careerPath.title}
          </h1>
        </div>
      )}

      {!hydrated ? (
        <div className="flex min-h-[40vh] items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-9e-action" />
        </div>
      ) : result ? (
        <CompletePanel email={formData?.contactEmail} />
      ) : (
        <>
          {/* Step indicator only after the user leaves the course-
              selection screen — that screen is a "pre-step" without
              a numbered position. */}
          {step > 0 && <Stepper step={step} />}

          {step === 0 && (
            <Step1Courses
              curriculum={curriculum}
              schedulesByCourse={schedulesByCourse}
              selected={selected}
              eligibility={eligibility}
              codeToName={codeToName}
              hybridChoice={hybridChoice}
              onHybridChoice={handleHybridChoice}
              onPick={pickSchedule}
              pastSchedulesByCourse={pastSchedulesByCourse}
              todayKey={todayKey}
              transferCount={transferCount}
              transferLimit={transferLimit}
              onTransfer={pickTransfer}
              onManualTransfer={pickManualTransfer}
              onCancelTransfer={cancelTransfer}
              clearedBecause={clearedBecause}
              total={total}
              selectedCount={selectedCount}
              canProceed={canProceed}
              onNext={handleStep1Next}
            />
          )}

          {step === 1 && (
            <Step2Form
              defaultValues={formData}
              askReferral={Boolean(formData) && !isReferralSourceComplete(formData.referralSource)}
              selected={selected}
              curriculum={curriculum}
              onBack={() => router.push(stepHref(1))}
              onSubmit={handleStep2Next}
            />
          )}

          {step === 2 && formData && (
            <Step3Preview
              curriculum={curriculum}
              selected={selected}
              data={formData}
              onBack={() => router.push(stepHref(2))}
              onConfirm={handleConfirm}
              submitting={submitting}
              error={submitError}
            />
          )}
        </>
      )}
    </div>
  );
}

// ── Stepper ─────────────────────────────────────────────────────

function Stepper({ step }) {
  // 3 numbered steps. Course selection (step=0) is a pre-step and
  // doesn't appear here — the caller hides the whole Stepper for it.
  const steps = [
    { n: 1, label: 'กรอกข้อมูล' },
    { n: 2, label: 'ยืนยันข้อมูล' },
    { n: 3, label: 'เสร็จสิ้น' },
  ];
  return (
    // Centred by its BOX (`mx-auto w-fit`), not by `justify-center`: on a
    // narrow phone the row can be wider than the column, and a centred flex
    // row then spills off BOTH edges, leaving the first step out of reach.
    // `max-w-full` keeps today's behaviour there — it overflows to the right.
    <ol className="mx-auto my-6 flex w-fit max-w-full items-center gap-2 text-sm">
      {steps.map((s, i) => (
        <li key={s.n} className="flex items-center gap-2">
          <span
            className={cn(
              'flex h-8 w-8 items-center justify-center rounded-full border text-xs font-semibold',
              step === s.n
                ? 'border-9e-action bg-9e-action text-white'
                : step > s.n
                  ? 'border-9e-action bg-9e-action/10 text-9e-action'
                  : 'border-[var(--surface-border)] text-9e-slate-dp-50'
            )}
          >
            {step > s.n ? <CheckCircle2 className="h-4 w-4" /> : s.n}
          </span>
          <span
            className={cn(
              'font-medium',
              step >= s.n ? 'text-9e-navy dark:text-white' : 'text-9e-slate-dp-50'
            )}
          >
            {s.label}
          </span>
          {i < steps.length - 1 && (
            <span className="mx-2 h-px w-8 bg-[var(--surface-border)]" />
          )}
        </li>
      ))}
    </ol>
  );
}

// ── Transfer Module ─────────────────────────────────────────────
//
// A learner who already attended a course in this path may TRANSFER it: name
// the past round instead of picking a future one. The rules live in
// lib/career-paths/prerequisiteOrder; these are only the controls.

/** Transfer button + "!" explainer, beside the course name on its card. */
function TransferHeaderAction({ transferred, open, disabled, full, onToggle }) {
  const fullHint = TRANSFER_LIMIT_HINT;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {!transferred && (
        <button
          type="button"
          onClick={onToggle}
          disabled={disabled}
          aria-expanded={open}
          title={full ? fullHint : undefined}
          className="rounded-full border border-9e-action/40 px-2.5 py-0.5 text-[11px] font-semibold text-9e-action hover:bg-9e-action/10 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Transfer
        </button>
      )}
      <TransferExplainer />
      {full && !transferred && (
        <span className="text-[11px] text-9e-slate-dp-50">{fullHint}</span>
      )}
    </span>
  );
}

/**
 * The "!" — TRANSFER_EXPLAINER in a popover. A bottom sheet on a phone, a
 * popover under the icon from `sm` up. Closes on a tap outside, on Escape and
 * on its own ปิด button.
 */
function TransferExplainer() {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <span ref={wrapRef} className="relative inline-flex">
      <button
        type="button"
        aria-label="Transfer Module คืออะไร"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className="flex h-6 w-6 items-center justify-center rounded-full border border-9e-action/40 text-[11px] font-bold text-9e-action hover:bg-9e-action/10"
      >
        !
      </button>
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Transfer Module"
          className="fixed inset-x-4 bottom-4 z-50 rounded-9e-md border border-[var(--surface-border)] bg-white p-4 text-xs leading-relaxed text-9e-navy shadow-lg dark:bg-[#0D1B2A] dark:text-white sm:absolute sm:inset-x-auto sm:bottom-auto sm:left-0 sm:top-full sm:mt-2 sm:w-80"
        >
          <p className="whitespace-pre-line">{TRANSFER_EXPLAINER}</p>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="mt-3 rounded-9e-sm border border-[var(--surface-border)] px-3 py-1 text-xs font-medium text-9e-navy hover:bg-9e-ice dark:text-white dark:hover:bg-[#111d2c]"
          >
            ปิด
          </button>
        </div>
      )}
    </span>
  );
}

/**
 * The past-round picker, inside the course card.
 *
 * IT MUST NOT LOOK LIKE THE ROUND CHIPS ABOVE IT. Those ask "which round will
 * you attend"; this asks "which round did you already attend", and when both
 * were the same white chip with the same blue delivery pill, learners could not
 * tell the two questions apart. So this is a HISTORY panel: solid warm border
 * and tint (the theme's `--9e-orange-*` scale, which has light and dark
 * values), a history icon, compact radio rows with a grey เข้าอบรมแล้ว tag
 * where the blue pill was. Presentation only — what a pick does is unchanged.
 *
 * A round outside the window keeps its old behaviour: it is not picked, and a
 * tap on it shows why (onBlocked). One button per row now carries that, as
 * `aria-disabled` rather than `disabled`, because a disabled button takes no
 * tap. "ระบุวันที่อบรมเอง" opens ManualTransferRound in its place.
 */
const TRANSFER_PANEL_CLASS =
  'mt-3 rounded-lg border border-[var(--9e-orange-400)] bg-[var(--9e-orange-950)] p-3';
const TRANSFER_FOCUS_CLASS =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-9e-action dark:focus-visible:outline-9e-air';

/** ARROW KEYS MOVE FOCUS between the rows — never the pick: a pick is a click. */
function moveRadioFocus(e) {
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
  if (!step) return;
  const rows = [...e.currentTarget.querySelectorAll('[data-transfer-round]')];
  const at = rows.indexOf(document.activeElement);
  if (at === -1) return;
  e.preventDefault();
  rows[(at + step + rows.length) % rows.length].focus();
}

function TransferPicker({ rounds, todayKey, showNotice, onBlocked, onPick, onManual }) {
  const [manualOpen, setManualOpen] = useState(false);
  const titleId = useId();
  if (manualOpen) {
    return (
      <div data-transfer-picker="" className={TRANSFER_PANEL_CLASS}>
        <ManualTransferRound
          todayKey={todayKey}
          onApply={onManual}
          onCancel={() => setManualOpen(false)}
        />
      </div>
    );
  }
  return (
    <div data-transfer-picker="" className={TRANSFER_PANEL_CLASS}>
      <div className="flex items-start gap-2">
        <History aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--9e-orange-50)]" />
        <div>
          <p id={titleId} data-transfer-title="" className="text-xs font-semibold text-[var(--text-primary)]">
            โอนสิทธิ์จากรอบที่เคยอบรม
          </p>
          <p data-transfer-helper="" className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            เลือกรอบ Public Training ที่คุณเคยเข้าอบรมหลักสูตรนี้ภายใน 1 ปี
          </p>
        </div>
      </div>
      {rounds.length > 0 && (
        <>
          <div
            role="radiogroup"
            aria-labelledby={titleId}
            onKeyDown={moveRadioFocus}
            className="mt-3 flex flex-col gap-1.5 sm:flex-row sm:flex-wrap"
          >
            {rounds.map((r) => {
              const label = formatThaiRange(r.dates);
              const allowed = transferRoundAllowed(r.dates, todayKey);
              const format = ROUND_TYPE_LABEL[String(r.type ?? '').toLowerCase()] ?? '';
              return (
                <button
                  key={r.scheduleId}
                  type="button"
                  role="radio"
                  aria-checked="false"
                  aria-disabled={allowed ? 'false' : 'true'}
                  data-transfer-round=""
                  data-round-id={r.scheduleId}
                  title={allowed ? undefined : TRANSFER_OUT_OF_WINDOW_MESSAGE}
                  onClick={() => (allowed ? onPick(r) : onBlocked())}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-full border bg-[var(--surface)] px-3 py-1 text-left text-xs sm:w-auto',
                    TRANSFER_FOCUS_CLASS,
                    allowed
                      ? 'border-[var(--round-chip-muted-border)] hover:border-[var(--9e-orange-50)]'
                      : 'cursor-not-allowed border-dashed border-[var(--round-chip-muted-border)]'
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="h-3.5 w-3.5 shrink-0 rounded-full border-2 border-[var(--round-chip-muted-border)]"
                  />
                  {/* Date and format wrap as two whole phrases, never mid-word. */}
                  <span className="min-w-0 flex-1 sm:flex-none">
                    <span
                      data-transfer-round-date=""
                      className={cn(
                        'whitespace-nowrap',
                        allowed ? 'text-[var(--text-secondary)]' : 'text-[var(--round-chip-muted-ink)]'
                      )}
                    >
                      {label}
                    </span>
                    {format && (
                      <>
                        {' '}
                        <span
                          data-transfer-round-format=""
                          className="whitespace-nowrap text-[10px] text-[var(--text-secondary)]"
                        >
                          · {format}
                        </span>
                      </>
                    )}
                  </span>
                  <span
                    data-transfer-round-tag=""
                    className="shrink-0 whitespace-nowrap rounded-full border border-[var(--round-chip-muted-border)] bg-[var(--round-chip-muted-bg)] px-2 py-0.5 text-[10px] font-medium text-[var(--round-chip-muted-ink)]"
                  >
                    เข้าอบรมแล้ว
                  </span>
                  {!allowed && <span className="sr-only">{TRANSFER_OUT_OF_WINDOW_MESSAGE}</span>}
                </button>
              );
            })}
          </div>
          {showNotice && (
            <p
              role="alert"
              className="mt-2 rounded-9e-sm bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-700 dark:bg-[#111d2c] dark:text-amber-400"
            >
              ⚠️ {TRANSFER_OUT_OF_WINDOW_MESSAGE}
            </p>
          )}
        </>
      )}
      <p data-transfer-manual-lead="" className="mt-3 text-[11px] text-[var(--text-secondary)]">
        ไม่พบรอบที่เคยเรียน?{' '}
        <button
          type="button"
          data-transfer-manual-open=""
          onClick={() => setManualOpen(true)}
          className={cn(
            'rounded-sm font-medium text-9e-action underline underline-offset-2 hover:text-9e-brand dark:text-9e-air',
            TRANSFER_FOCUS_CLASS
          )}
        >
          ระบุวันที่อบรมเอง
        </button>
      </p>
    </div>
  );
}

/**
 * A round the learner attended but the list does not have: first and last
 * day only, previewed as the site's round label. The inputs cannot reach past
 * yesterday or before the window; manualTransferRoundError (shared with the
 * server) catches the rest.
 */
function ManualTransferRound({ todayKey, onApply, onCancel }) {
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const minDay = transferWindowStart(todayKey) ?? undefined;
  const maxDay = shiftDaysKey(todayKey, -1) ?? undefined;
  const error = start && end ? manualTransferRoundError(start, end, todayKey) : null;
  const preview = start && end && !error ? formatThaiRange(dayRangeKeys(start, end)) : '';

  return (
    <div data-transfer-manual="">
      <p className="mb-2 text-xs font-semibold text-9e-navy dark:text-white">
        กรอกรอบที่เคยเข้าอบรม
      </p>
      {/* Thai DD/MM/พ.ศ. pickers, not <input type="date"> — the native one
          follows the browser's locale (MM/DD/YYYY on en-US). Values stay
          Gregorian YYYY-MM-DD; each side's range is bounded by the other. */}
      <div className="grid gap-2 sm:grid-cols-2">
        <ThaiDateField
          label="วันเริ่มอบรม"
          value={start}
          min={minDay}
          max={end || maxDay}
          onChange={setStart}
        />
        <ThaiDateField
          label="วันสุดท้ายของการอบรม"
          value={end}
          min={start || minDay}
          max={maxDay}
          onChange={setEnd}
        />
      </div>
      {preview && (
        <p className="mt-2 text-sm font-medium text-9e-navy dark:text-white">= {preview}</p>
      )}
      {error && (
        <p
          role="alert"
          className="mt-2 rounded-9e-sm bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-700 dark:bg-[#111d2c] dark:text-amber-400"
        >
          ⚠️ {error}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!start || !end || Boolean(error)}
          onClick={() => onApply(start, end)}
          className="rounded-9e-md bg-9e-action px-3 py-1.5 text-xs font-bold text-white hover:bg-9e-brand disabled:cursor-not-allowed disabled:opacity-50"
        >
          ยืนยันรอบนี้
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-9e-md border border-[var(--surface-border)] px-3 py-1.5 text-xs font-medium text-9e-navy hover:bg-9e-ice dark:text-white dark:hover:bg-[#111d2c]"
        >
          ยกเลิก
        </button>
      </div>
    </div>
  );
}

/**
 * A transferred course, in place of its future chips. Drawn as the SELECTED
 * past-round row — filled radio, warm border, check — and deliberately not as
 * the blue filled chip a picked future round is.
 */
function TransferredState({ round, onCancel }) {
  return (
    <div data-transfer-state="" className="flex w-full flex-wrap items-center gap-2">
      <span className="inline-flex items-center gap-2 rounded-full border-2 border-[var(--9e-orange-50)] bg-[var(--9e-orange-950)] px-3 py-1.5 text-sm text-[var(--text-primary)]">
        <span
          aria-hidden="true"
          className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 border-[var(--9e-orange-50)]"
        >
          <span className="h-2 w-2 rounded-full bg-[var(--9e-orange-50)]" />
        </span>
        Transfer · เคยอบรม {round}
        <Check aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--text-primary)]" />
      </span>
      <button
        type="button"
        onClick={onCancel}
        className={cn(
          'rounded-sm text-xs font-medium text-9e-action underline underline-offset-2 hover:text-9e-brand',
          TRANSFER_FOCUS_CLASS
        )}
      >
        ยกเลิก Transfer
      </button>
    </div>
  );
}

// ── Step 1: Curriculum-driven course selection ─────────────────

/** The lock message's course name: scroll to that course's card and ring it briefly. */
function focusCourseCard(code) {
  const el = document.querySelector(`[data-course-code="${CSS.escape(code)}"]`);
  if (!el) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
  el.classList.add('ring-2', 'ring-9e-action');
  setTimeout(() => el.classList.remove('ring-2', 'ring-9e-action'), 1600);
}

function Step1Courses({
  curriculum, schedulesByCourse, selected, eligibility, codeToName,
  hybridChoice, onHybridChoice,
  onPick, total, selectedCount, canProceed, onNext,
  pastSchedulesByCourse, todayKey, transferCount, transferLimit, onTransfer,
  onManualTransfer, onCancelTransfer, clearedBecause = {},
}) {
  // Transfer Module UI state: the course whose past-round picker is open, and
  // the course whose out-of-window notice is showing. One of each at a time.
  const [transferOpen, setTransferOpen] = useState(null);
  const [transferNotice, setTransferNotice] = useState(null);
  const hasOpenRounds = (c) =>
    Array.isArray(schedulesByCourse[c]) && schedulesByCourse[c].length > 0;

  if (curriculum.length === 0) {
    return (
      <div className="rounded-9e-lg border border-dashed border-[var(--surface-border)] p-10 text-center text-sm text-9e-slate-dp-50">
        ยังไม่มีหลักสูตรที่กำหนดสำหรับ Career Path นี้
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-9e-lg border border-9e-action/30 bg-9e-action/5 px-4 py-3 text-sm text-9e-navy dark:text-white">
        เลือกแล้ว <strong>{selectedCount}</strong> / <strong>{total}</strong> คอร์ส
      </div>

      {curriculum.map((group, gi) => {
        const { eligible, latestPriorDate } = eligibility[gi];
        const isChoice = isChoiceGroup(group);
        const items = groupItems(group);
        const chooseMin = Math.max(1, Number(group?.chooseMin) || 1);
        const chooseMax = Math.max(chooseMin, Number(group?.chooseMax) || chooseMin);
        const picks = items.filter((it) => Boolean(selected[itemCode(it)])).length;

        return (
          <section
            key={gi}
            className="relative rounded-2xl border border-[var(--surface-border)] bg-white p-5 shadow-sm dark:bg-[#111d2c]"
          >
            <header className="mb-3 flex flex-wrap items-baseline gap-2">
              <h2 className="text-base font-bold text-9e-navy dark:text-white">
                {group.title || `กลุ่มที่ ${gi + 1}`}
              </h2>
              <span
                className={cn(
                  'rounded-full border px-2 py-0.5 text-[11px] font-medium',
                  isChoice
                    ? 'border-amber-100 bg-amber-50 text-amber-700'
                    : 'border-green-100 bg-green-50 text-green-700'
                )}
              >
                {isChoice
                  ? `เลือก ${chooseMin}${chooseMax > chooseMin ? `–${chooseMax}` : ''} คอร์สจากกลุ่มนี้`
                  : 'ต้องเลือกทุกคอร์ส'}
              </span>
              {isChoice && (
                <span className="text-xs text-9e-slate-dp-50">
                  เลือกแล้ว {picks}/{chooseMin}
                </span>
              )}
            </header>

            {group.description && (
              <p className="mb-3 text-xs text-9e-slate-dp-50 dark:text-[#94a3b8]">
                {group.description}
              </p>
            )}

            <div className="space-y-4">
              {items.map((item, ii) => {
                const code = itemCode(item);
                const name = itemName(item);
                const schedules = Array.isArray(schedulesByCourse[code])
                  ? schedulesByCourse[code]
                  : [];
                const myPick = selected[code]?.scheduleId ?? null;
                // Prerequisite-pair verdict per round, against every OTHER
                // pick (lib/career-paths/prerequisiteOrder). When it greys
                // every round, the card names the blocking pick.
                const pairBlocks = new Map(
                  schedules.map((s) => [s._id, roundBlocker(curriculum, selected, code, s.dates)])
                );
                const allPairBlocked =
                  schedules.length > 0 && schedules.every((s) => pairBlocks.get(s._id));
                const cardLockReason = allPairBlocked
                  ? pairBlockReason(pairBlocks.get(schedules[0]._id), selected, codeToName)
                  : '';

                // For Choice with max>1: disable adding new items beyond max
                // (re-selecting on an already-picked item is allowed).
                const choiceFull =
                  isChoice && chooseMax > 1 && !selected[code] && picks >= chooseMax;

                // Transfer Module. A transferred course shows its attended
                // round instead of the future chips; the picker lists the
                // course's PAST rounds, newest first (the loader's order).
                const transferred = isTransfer(selected[code]);
                const pastRounds = Array.isArray(pastSchedulesByCourse?.[code])
                  ? pastSchedulesByCourse[code]
                  : [];
                // One more transfer would leave no course to actually attend.
                const transfersFull = transferCount >= transferLimit && !transferred;
                const pickerOpen = transferOpen === code && !transferred;

                // Prerequisite lock (lib/career-paths/prerequisiteOrder): the
                // card's chips are out of reach until every prerequisite is
                // picked or transferred. A transferred card is never locked,
                // and the Transfer button stays live on a locked one.
                const lock = transferred
                  ? null
                  : prerequisiteLock(curriculum, selected, code, hasOpenRounds);
                const lockText = prerequisiteLockMessage(lock, codeToName);
                const lockMessage = lock && (
                  <>
                    {PREREQUISITE_LOCK_TEXT[lock.kind].before}
                    {thaiListParts(
                      lock.codes.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => focusCourseCard(c)}
                          className="rounded-sm font-semibold underline underline-offset-2 hover:text-9e-action focus-visible:outline focus-visible:outline-2 focus-visible:outline-9e-action dark:hover:text-9e-air"
                        >
                          {codeToName[c] ?? c}
                        </button>
                      ))
                    )}
                    {PREREQUISITE_LOCK_TEXT[lock.kind].after}
                  </>
                );

                // One future round's chip — the same chip and the same verdicts
                // whether or not the past-round panel is open above it.
                const renderUpcomingChip = (sched) => {
                  const isSelected = myPick === sched._id;
                  const start = minDateOf(sched.dates);
                  const dateOk = !latestPriorDate || isAfter(start, latestPriorDate);
                  const pairBlock = pairBlocks.get(sched._id);
                  const isEnabled = !lock && eligible && dateOk && !choiceFull && !pairBlock;

                  return (
                    <RoundPickChip
                      key={sched._id}
                      dateLabel={formatThaiRange(sched.dates)}
                      type={sched.type}
                      selected={isSelected}
                      enabled={isEnabled}
                      nearlyFull={sched.status === 'nearly_full'}
                      locked={Boolean(lock)}
                      title={
                        lock
                          ? lockText
                          : pairBlock
                          ? pairBlockReason(pairBlock, selected, codeToName)
                          : !eligible
                            ? 'กรุณาเลือกรอบอบรมของกลุ่มก่อนหน้าก่อน'
                            : !dateOk
                              ? 'วันอบรมต้องมาหลังจากคอร์สก่อนหน้า'
                              : choiceFull
                                ? `เลือกได้สูงสุด ${chooseMax} คอร์สในกลุ่มนี้`
                                : undefined
                      }
                      onClick={() => onPick(group, item, sched)}
                    />
                  );
                };

                /*
                  ── THE CARD AND ITS CHIPS COME FROM THE SHARED PICKER ─────
                  They were spelled out here. They now live in
                  components/registration/RoundPickCard, which the bundle
                  quotation wizard reads too — its round step was a block of
                  <select> dropdowns, a different control for the same decision.
                  The markup moved UNCHANGED (see that module's header), so this
                  screen renders as it did apart from the `data-round-pick-*`
                  markers the shared component carries.

                  THE RULES DID NOT MOVE. `pairBlocks`, `eligible`, `dateOk` and
                  `choiceFull` are still decided here, over this flow's groups and
                  the last day of the previous course, and only their verdict is
                  handed down. The shared component owns no rules at all.
                */
                return (
                  <RoundPickCourseCard
                    key={`${code}-${ii}`}
                    name={name}
                    code={code}
                    lockReason={transferred ? '' : cardLockReason}
                    hasRounds={transferred || schedules.length > 0}
                    dataAttrs={{ 'data-course-code': code }}
                    chipsLock={
                      lock && !pickerOpen
                        ? { id: `prereq-lock-${gi}-${ii}`, message: lockMessage }
                        : null
                    }
                    headerAction={
                      <TransferHeaderAction
                        transferred={transferred}
                        open={pickerOpen}
                        disabled={!eligible || transfersFull || choiceFull}
                        full={transfersFull}
                        onToggle={() => {
                          setTransferNotice(null);
                          setTransferOpen(pickerOpen ? null : code);
                        }}
                      />
                    }
                    notices={
                      <>
                      {/* It explains a RELOCK, so it goes once the card unlocks. */}
                      {clearedBecause[code] && !selected[code] && lock && (
                        <p
                          role="status"
                          data-prereq-cleared=""
                          className="mt-2 rounded-9e-sm bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-700 dark:bg-[#111d2c] dark:text-amber-400"
                        >
                          {prerequisiteClearedNotice(codeToName[clearedBecause[code]] ?? clearedBecause[code])}
                        </p>
                      )}
                      {pickerOpen && (
                        <TransferPicker
                          rounds={pastRounds}
                          todayKey={todayKey}
                          showNotice={transferNotice === code}
                          onBlocked={() => setTransferNotice(code)}
                          onPick={(past) => {
                            onTransfer(group, item, past);
                            setTransferOpen(null);
                            setTransferNotice(null);
                          }}
                          onManual={(start, end) => {
                            onManualTransfer(group, item, start, end);
                            setTransferOpen(null);
                            setTransferNotice(null);
                          }}
                        />
                      )}
                      {/*
                        Rendered under the chips, exactly where it was.

                        Hybrid sub-selection — shown only when the currently
                        selected round for this course is a hybrid round.
                        Unresolved (no Classroom/MS Teams chosen) means the pick
                        is incomplete and the group stays unsatisfied.
                      */}
                      {(() => {
                      const sel = selected[code];
                      if (!sel) return null;
                      const selSched = schedules.find((x) => x._id === sel.scheduleId);
                      const isHybrid = String(selSched?.type ?? '').toLowerCase() === 'hybrid';
                      if (!isHybrid) return null;
                      const chosen = hybridChoice?.[sel.scheduleId] ?? null;
                      return (
                        <div className="mt-2 rounded-lg border border-purple-200 bg-purple-50 p-3 dark:border-purple-800 dark:bg-purple-950">
                          <p className="mb-2 text-xs font-semibold text-purple-700 dark:text-purple-300">
                            เลือกรูปแบบการอบรม <span className="text-red-500">*</span>
                          </p>
                          <div className="flex flex-col gap-1">
                            {['Classroom', 'MS Teams'].map((opt) => (
                              <label
                                key={opt}
                                className="flex cursor-pointer items-center gap-2 text-sm text-9e-navy dark:text-white"
                              >
                                <input
                                  type="radio"
                                  name={`hybrid-${sel.scheduleId}`}
                                  value={opt}
                                  checked={chosen === opt}
                                  onChange={() => onHybridChoice(code, sel.scheduleId, opt)}
                                  className="accent-purple-600"
                                />
                                {opt}
                              </label>
                            ))}
                          </div>
                          {!chosen && (
                            <p className="mt-2 text-[11px] text-purple-700 dark:text-purple-300">
                              ต้องเลือกรูปแบบการอบรมก่อนจึงจะดำเนินการต่อได้
                            </p>
                          )}
                        </div>
                      );
                      })()}
                      </>
                    }
                  >
                    {transferred ? (
                      <TransferredState
                        round={selected[code].round || formatThaiRange(selected[code].dates)}
                        onCancel={() => onCancelTransfer(code)}
                      />
                    ) : pickerOpen && schedules.length > 0 ? (
                      /*
                        A course holds ONE pick, and a transfer replaces a
                        future round (pickTransfer). So while the past-round
                        panel is open the future chips step back: faded and
                        inert until the Transfer toggle closes the panel. The
                        pick rules are untouched. `inert=""` is the string
                        form React 18 passes through to the DOM.
                      */
                      <>
                        <p
                          data-transfer-upcoming-note=""
                          className="w-full text-[11px] text-[var(--text-secondary)]"
                        >
                          ใช้สิทธิ์โอนแทนการเลือกรอบใหม่
                        </p>
                        <div
                          aria-disabled="true"
                          inert=""
                          data-transfer-upcoming-muted=""
                          className="flex flex-wrap gap-2 opacity-50"
                        >
                          {schedules.map(renderUpcomingChip)}
                        </div>
                      </>
                    ) : schedules.map(renderUpcomingChip)}
                  </RoundPickCourseCard>
                );
              })}
            </div>

            {!eligible && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-2xl bg-white/85 backdrop-blur-sm dark:bg-[#111d2c]/85">
                <p className="flex items-center gap-2 text-sm font-medium text-9e-slate-dp-50">
                  <Lock className="h-4 w-4" /> กรุณาเลือกรอบอบรมของกลุ่มก่อนหน้าให้ครบก่อน
                </p>
              </div>
            )}
          </section>
        );
      })}

      <div className="flex justify-end pt-4">
        <button
          type="button"
          disabled={!canProceed}
          onClick={onNext}
          className="inline-flex items-center gap-1 rounded-9e-md bg-9e-action px-5 py-2 text-sm font-bold text-white hover:bg-9e-brand disabled:opacity-50"
        >
          ถัดไป <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

// ── Step 2: Personal info form ──────────────────────────────────

/**
 * EXPORTED, following the two sibling wizards rather than inventing a rule:
 * RegisterWizard exports `StepForm` / `StepPreview` / `StepComplete` and
 * BundleWizard exports `BundleStepForm` / `BundleStepReview`, for the same
 * reason this one is exported now — a step that owns its own `useForm` is the
 * only seam at which the rendered attendee block can be asserted, and the
 * alternative is a test that clicks its way through course selection first.
 *
 * It is not rendered from anywhere but this file.
 */
export function Step2Form({ defaultValues, selected, curriculum, onBack, onSubmit, askReferral = false }) {
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    control,
    setError,
    formState: { errors, isSubmitting, isSubmitted },
  } = useForm({
    resolver: step2Resolver,
    mode: 'onChange',
    // A draft saved before the referral question has no answer: start it empty.
    defaultValues: defaultValues ? { referralSource: emptyReferralSource(), ...defaultValues } : {
      contactFirstName: '',
      contactLastName:  '',
      contactEmail:     '',
      contactPhone:     '',
      isCoordinator:    false,
      attendeeCount:    1,
      skipAttendee:     false,
      attendees:        [],
      invoice:          EMPTY_INVOICE,
      note:             '',
      referralSource:   emptyReferralSource(),
    },
  });

  // Sent back from step 3 by a draft that predates the question: flag it AT the
  // question and bring it into view, once.
  useEffect(() => {
    if (!askReferral) return;
    setError('referralSource.channel', { type: 'referralSource', message: REFERRAL_MESSAGES.channelRequired });
    const timer = setTimeout(() => {
      document.querySelector('[data-section="referral-source"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const contactPhoneProps = register('contactPhone');
  const contactPhoneReveal = useRevealFieldError(isSubmitted);

  const attendeeCount  = Number(watch('attendeeCount')) || 1;
  const isCoordinator  = watch('isCoordinator');
  const skipAttendee   = watch('skipAttendee');

  /**
   * TYPED rows only — the coordinator fills slot 1 without a form when the box
   * is ticked. This is the count of `attendees` entries the payload carries, and
   * it is deliberately NOT the number in the section heading: the heading counts
   * PEOPLE and this counts forms, and conflating them is the defect below.
   */
  const attendeeRows = Math.max(
    0,
    isCoordinator ? attendeeCount - 1 : attendeeCount
  );

  return (
    <form className="space-y-6" onSubmit={handleSubmit(onSubmit)} noValidate>
      <SelectedCoursesSummary selected={selected} curriculum={curriculum} />
      <Section title="ข้อมูลผู้ประสานงาน">
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="ชื่อ" required error={errors.contactFirstName?.message}>
            <input type="text" {...register('contactFirstName')} className={inputClass} />
          </Field>
          <Field label="นามสกุล" required error={errors.contactLastName?.message}>
            <input type="text" {...register('contactLastName')} className={inputClass} />
          </Field>
          <Field label="Email" required error={errors.contactEmail?.message}>
            <input type="email" {...register('contactEmail')} className={inputClass} />
          </Field>
          <Field label="เบอร์ติดต่อ" required error={contactPhoneReveal.shouldShow ? errors.contactPhone?.message : undefined}>
            <input
              type="tel"
              {...contactPhoneProps}
              onBlur={(e) => { contactPhoneProps.onBlur(e); contactPhoneReveal.reveal(); }}
              className={inputClass}
              placeholder="0xxxxxxxxx"
            />
          </Field>
        </div>

        <label className="mt-3 flex items-center gap-2 text-sm text-9e-navy dark:text-white">
          <input type="checkbox" {...register('isCoordinator')} />
          ผู้ประสานงานเป็นผู้เข้าอบรม
        </label>

        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <Field label="จำนวนผู้สมัคร" required>
            <input
              type="number"
              min={1}
              {...register('attendeeCount', { valueAsNumber: true })}
              className={inputClass}
            />
          </Field>
          <label className="mt-7 flex items-center gap-2 text-sm text-9e-navy dark:text-white">
            <input type="checkbox" {...register('skipAttendee')} />
            ยังไม่ประสงค์แจ้งรายชื่อ (ทีมขายจะติดต่อกลับภายหลัง)
          </label>
        </div>
      </Section>

      {/**
        * THE HEADING COUNTS PEOPLE, AND THE COORDINATOR IS ONE OF THEM.
        *
        * It counted `attendeeRows` — the number of FORMS — so a 2-person request
        * with the box ticked read "ข้อมูลผู้เข้าอบรม (1 ท่าน)" above a card
        * labelled "ท่านที่ 2". Two lines, three feet apart, contradicting each
        * other, with nothing on screen saying who ท่านที่ 1 was.
        *
        * The section also has to survive `attendeeRows === 0`: one attendee who
        * IS the coordinator has no form to fill, and the old gate hid the whole
        * section, so the sole attendee was never shown at all. Ticking the box
        * made the list of attendees disappear.
        *
        * `attendeeCount` is the headcount authority everywhere else on this
        * document — the review step, the admin detail row and the mail all read
        * it — so it is what the heading says too.
        */}
      {!skipAttendee && (attendeeRows > 0 || isCoordinator) && (
        <Section title={`ข้อมูลผู้เข้าอบรม (${attendeeCount} ท่าน)`}>
          {isCoordinator && <CoordinatorMirrorCard watch={watch} />}
          <div className="space-y-3">
            {Array.from({ length: attendeeRows }).map((_, i) => (
              <div
                key={i}
                className="rounded-9e-md border border-[var(--surface-border)] bg-9e-ice/30 p-3 dark:bg-[#0D1B2A]/30"
              >
                <p className="mb-2 text-xs font-semibold text-9e-navy dark:text-white">
                  ท่านที่ {isCoordinator ? i + 2 : i + 1}
                </p>
                <div className="grid gap-3 md:grid-cols-2">
                  <Field label="ชื่อ" error={errors.attendees?.[i]?.firstName?.message}>
                    <input type="text" {...register(`attendees.${i}.firstName`)} className={inputClass} />
                  </Field>
                  <Field label="นามสกุล" error={errors.attendees?.[i]?.lastName?.message}>
                    <input type="text" {...register(`attendees.${i}.lastName`)} className={inputClass} />
                  </Field>
                  <Field label="Email">
                    <input type="email" {...register(`attendees.${i}.email`)} className={inputClass} />
                  </Field>
                  <Field label="เบอร์ติดต่อ">
                    <input type="tel" {...register(`attendees.${i}.phone`)} className={inputClass} />
                  </Field>
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      <InvoiceFields
        register={register}
        watch={watch}
        setValue={setValue}
        errors={errors}
      />

      <section className="rounded-2xl border border-[var(--surface-border)] bg-white p-5 shadow-sm dark:bg-[#111d2c]">
        <ReferralSourceFormField
          control={control}
          setValue={setValue}
          legendClassName="text-base font-bold text-9e-navy dark:text-white"
          hintClassName="mt-1 mb-3 text-[11px] text-9e-slate-dp-50 dark:text-[#94a3b8]"
          optionClassName="text-sm text-9e-navy dark:text-white"
          detailLabelClassName="mb-1 block text-xs font-bold text-9e-navy dark:text-white"
          inputClassName={inputClass}
          errorClassName="mt-1 block text-[11px] text-red-600"
        />
      </section>

      <Section title="หมายเหตุเพิ่มเติม">
        <textarea
          rows={3}
          {...register('note')}
          className={inputClass}
          placeholder="ระบุข้อมูลเพิ่มเติม (ถ้ามี)"
        />
      </Section>

      {Object.keys(errors).length > 0 && (
        <div className="rounded-9e-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          กรุณาตรวจสอบข้อมูลให้ครบถ้วน
        </div>
      )}

      <div className="flex items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 rounded-9e-md border border-[var(--surface-border)] px-4 py-2 text-sm text-9e-navy hover:bg-9e-ice dark:text-white dark:hover:bg-[#0D1B2A]"
        >
          <ArrowLeft className="h-4 w-4" /> แก้ไขคอร์ส
        </button>
        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex items-center gap-1 rounded-9e-md bg-9e-action px-5 py-2 text-sm font-bold text-white hover:bg-9e-brand disabled:opacity-50"
        >
          ถัดไป <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </form>
  );
}

/**
 * The coordinator, shown as ท่านที่ 1 and NOT editable here.
 *
 * ── THE SAME TREATMENT THE PUBLIC FORM ALREADY SHIPS ────────────────────────
 * `CoordinatorMirrorCard` in src/components/registration/AttendeesList.jsx does
 * exactly this job on the public registration form, and the wording here is its
 * wording — the heading, the name/contact line and the "แก้ไขไม่ได้ที่นี่"
 * footnote — because a customer who has filled both forms should not have to
 * work out that two differently-phrased cards mean the same thing. It is not
 * IMPORTED: that component reads `coordinator.firstName` and its siblings, and
 * this form's fields are `contactFirstName` and its siblings, flat. Sharing it
 * would mean giving it a name-mapping prop for two call sites, which is more
 * indirection than the ten lines it would save.
 *
 * PURELY DISPLAY. No `register`, no `Input` — it `watch`es, so editing the
 * coordinator section above updates it live, and there is no second control that
 * could disagree with the one source. Slot 1 is not a form field, which is
 * exactly why `attendees` still carries only the typed rows.
 */
function CoordinatorMirrorCard({ watch }) {
  const firstName = watch('contactFirstName') || '';
  const lastName  = watch('contactLastName')  || '';
  const email     = watch('contactEmail')     || '';
  const phone     = watch('contactPhone')     || '';

  const fullName = `${firstName} ${lastName}`.trim() || '—';

  return (
    <div className="mb-3 rounded-9e-md border border-9e-action/30 bg-9e-action/5 p-4">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-9e-action">
        ผู้เข้าอบรมท่านที่ 1 (ผู้ประสานงาน)
      </p>
      <p className="text-sm font-semibold text-9e-navy dark:text-white">{fullName}</p>
      <p className="mt-0.5 text-xs text-9e-slate-dp-50 dark:text-[#94a3b8]">
        {email || '—'} · {phone || '—'}
      </p>
      <p className="mt-2 text-xs text-9e-slate-dp-50 dark:text-[#94a3b8]">
        ข้อมูลนี้อ้างอิงจากผู้ประสานงานด้านบน ไม่สามารถแก้ไขได้ที่นี่
      </p>
    </div>
  );
}

// ── Step 3: Preview + submit ────────────────────────────────────

/**
 * EXPORTED for the same reason `Step2Form` is, and on the same precedent
 * (RegisterWizard's StepForm/StepPreview/StepComplete, BundleWizard's two): this
 * panel is where the roster is rendered, and it is the only seam at which the
 * row count can be asserted without clicking through two earlier steps.
 */
export function Step3Preview({
  curriculum, selected, data, onBack, onConfirm, submitting, error,
}) {
  // Walk curriculum in order so preview matches the form order.
  const selectedList = [];
  for (const g of curriculum) {
    for (const item of groupItems(g)) {
      const sel = selected[itemCode(item)];
      if (sel) selectedList.push(sel);
    }
  }

  return (
    <div className="space-y-6">
      <Section title="คอร์สที่เลือก">
        <ul className="divide-y divide-[var(--surface-border)]">
          {selectedList.map((s, i) => (
            <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <div className="font-semibold text-9e-navy dark:text-white">
                  {s.courseName}{' '}
                  <span className="ml-1 font-mono text-[11px] text-9e-action">
                    {s.courseCode}
                  </span>
                </div>
                <div className="text-xs text-9e-slate-dp-50 dark:text-[#94a3b8]">
                  {isTransfer(s) ? `เคยอบรม ${s.round || formatThaiRange(s.dates)}` : s.round}
                </div>
              </div>
              <span
                className={cn(
                  'rounded-full border px-2 py-0.5 text-[11px] font-medium',
                  badgeForType(s.type)
                )}
              >
                {isTransfer(s) ? TRANSFER_CUSTOMER_LABEL : displayType(s.type)}
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="ข้อมูลผู้ประสานงาน">
        <ReadRow label="ชื่อ-นามสกุล" value={`${data.contactFirstName} ${data.contactLastName}`.trim()} />
        <ReadRow label="Email"        value={data.contactEmail} />
        <ReadRow label="เบอร์ติดต่อ"  value={data.contactPhone} />
        <ReadRow label="เป็นผู้เข้าอบรม" value={data.isCoordinator ? 'ใช่' : 'ไม่ใช่'} />
        <ReadRow label="จำนวนผู้สมัคร" value={`${data.attendeeCount} ท่าน`} />
      </Section>

      <Section title="ข้อมูลผู้เข้าอบรม">
        {data.skipAttendee ? (
          <p className="text-sm text-9e-slate-dp-50">ยังไม่ประสงค์แจ้งรายชื่อ — ทีมขายจะติดต่อกลับ</p>
        ) : (
          <ol className="space-y-2">
            {data.isCoordinator && (
              <li className="rounded-9e-md bg-9e-ice/40 p-3 text-sm dark:bg-[#0D1B2A]/40">
                <div className="font-semibold">ท่านที่ 1 · {data.contactFirstName} {data.contactLastName}</div>
                <div className="text-xs text-9e-slate-dp-50">{data.contactEmail} · {data.contactPhone}</div>
              </li>
            )}
            {typedAttendeeRows(data).map((a, i) => (
              <li key={i} className="rounded-9e-md border border-[var(--surface-border)] p-3 text-sm">
                <div className="font-semibold">
                  ท่านที่ {data.isCoordinator ? i + 2 : i + 1} · {a.firstName} {a.lastName}
                </div>
                <div className="text-xs text-9e-slate-dp-50">
                  {[a.email, a.phone].filter(Boolean).join(' · ') || '—'}
                </div>
              </li>
            ))}
          </ol>
        )}
      </Section>

      <InvoicePreview invoice={data.invoice ?? {}} />

      <Section title={REFERRAL_SOURCE_QUESTION}>
        <p className="text-sm text-9e-navy dark:text-white">{formatReferralSource(data.referralSource)}</p>
      </Section>

      {data.note && (
        <Section title="หมายเหตุ">
          <p className="whitespace-pre-wrap text-sm">{data.note}</p>
        </Section>
      )}

      {error && (
        <div className="rounded-9e-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="flex items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={onBack}
          disabled={submitting}
          className="inline-flex items-center gap-1 rounded-9e-md border border-[var(--surface-border)] px-4 py-2 text-sm text-9e-navy hover:bg-9e-ice dark:text-white dark:hover:bg-[#0D1B2A] disabled:opacity-50"
        >
          <ArrowLeft className="h-4 w-4" /> แก้ไขข้อมูล
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={submitting}
          className="inline-flex items-center gap-2 rounded-9e-md bg-9e-action px-5 py-2 text-sm font-bold text-white hover:bg-9e-brand disabled:opacity-50"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> กำลังส่ง…
            </>
          ) : (
            'ยืนยันการลงทะเบียน'
          )}
        </button>
      </div>
    </div>
  );
}

// ── Complete panel ──────────────────────────────────────────────

/**
 * The success screen — NO REFERENCE NUMBER, matching the public flow.
 *
 * ── WHAT WAS HERE ──────────────────────────────────────────────────────────
 * A "เลขอ้างอิงการสมัคร" line printing the raw 24-character Mongo `_id`. Not
 * even the 8-character `refNo(_id)` the other flows mint — the whole ObjectId,
 * in a monospace face, as the one number the customer was asked to keep.
 *
 * ── WHY IT IS GONE RATHER THAN SHORTENED ───────────────────────────────────
 * The public and in-house quote flows show NO reference on their success screen:
 * the block is commented out in `StepComplete` (components/registration/
 * RegisterWizard.jsx), deliberately, on both live paths. The note there records
 * that a bundle once opted back in via a `showReference` prop on the argument
 * that a quotation is answered by a human days later and the number was the
 * customer's only handle on it — and that the argument was WITHDRAWN, because
 * the confirmation email carries the number and is the copy a customer keeps.
 *
 * Career Path now sends that email too, so the same reasoning applies here and
 * this screen stops being the odd one out. Making the number smaller, or moving
 * it behind a tooltip, would be a third variant of a decision that has already
 * been taken twice.
 *
 * `_id` is unchanged on the document and no other reader is touched. This is the
 * only place it was ever shown to a customer.
 *
 * ── STRUCTURE AND WORDING BOTH MIRROR `StepComplete`'S QUOTE VARIANT ───────
 * Icon, heading, confirmation-email line, follow-up promise, one outline link
 * out — in that order, in public's words, with two deliberate exceptions:
 *
 *   · THE PROMISE. Public commits to a PDF quotation within three working days;
 *     this flow commits to a sales contact within one to two. Different
 *     deliverable, different service level, so the sentence is this flow's own
 *     and stays that way. Matching a screen is not a reason to restate what a
 *     customer was promised.
 *   · THE LINK. Public's phrasing, this flow's noun and destination.
 *
 * The icon IS public's now — `SuccessPulseIcon` was written to replace the flat
 * lucide `CheckCircle2` on the registration success screens and simply never
 * reached this one. `CheckCircle2` is still imported for the step indicator.
 */
export function CompletePanel({ email }) {
  return (
    <div className="mt-6 rounded-2xl border border-[var(--surface-border)] bg-white p-10 text-center shadow-sm dark:bg-[#111d2c]">
      {/* The mark `SuccessPulseIcon` was written to replace — its header names
          the flat lucide CheckCircle2 on the public success screens as what it
          supersedes, and this screen was simply not one of the three it reached. */}
      <SuccessPulseIcon className="mx-auto" />
      <h2 className="mt-6 text-2xl font-bold text-9e-navy dark:text-white">
        ขอบคุณสำหรับการลงทะเบียน
      </h2>

      {/**
        * PUBLIC'S WORDING, FOR A CLAIM THAT ONLY BECAME TRUE RECENTLY.
        *
        * This line used to read "เราได้รับข้อมูลของคุณแล้ว ทีมขายจะติดต่อกลับที่
        * <email> ภายใน 1–2 วันทำการ" — one sentence doing two jobs, and
        * under-claiming the first: it said only that the data had arrived,
        * because until the Career Path sender shipped no mail was sent. One is
        * now, so the screen can say what `StepComplete` says, in `StepComplete`'s
        * words.
        */}
      {email && (
        <p className="mt-4 text-sm text-9e-slate-dp-50 dark:text-[#94a3b8]">
          ทาง 9Expert ได้ส่งอีเมลยืนยันไปที่{' '}
          <span className="font-semibold text-9e-navy dark:text-white">{email}</span>{' '}
          เรียบร้อย
        </p>
      )}

      {/**
        * CAREER PATH'S OWN PROMISE, KEPT VERBATIM — IT IS NOT PUBLIC'S.
        *
        * Public's closing line promises a PDF quotation by email within THREE
        * working days. This flow promises that the sales team will make contact
        * within ONE TO TWO. Different deliverable, different service level: they
        * occupy the same slot but they are not the same sentence said two ways,
        * and adopting public's wording here would quietly change a commitment
        * made to a customer in order to make two screens match.
        *
        * So the wording above follows public and this does not. The split is
        * also what public's own screen does — a "we have emailed you" line and a
        * "here is what happens next" line — which this screen previously ran
        * together into one.
        */}
      <p className="mt-2 text-sm text-9e-slate-dp-50 dark:text-[#94a3b8]">
        ทั้งนี้ ทีมขายจะติดต่อกลับหาท่านภายใน 1–2 วันทำการ
      </p>

      <div className="mt-8">
        {/* Public's phrasing — `ดู‹noun›อื่นเพิ่มเติม` — with this flow's noun and
            this flow's destination. The markup stays local: swapping in the
            shared `Button` is a styling decision, not a wording one. */}
        <Link
          href="/career-path-project"
          className="inline-flex items-center gap-1 rounded-9e-md border border-9e-action px-4 py-2 text-sm font-bold text-9e-action hover:bg-9e-action hover:text-white"
        >
          ดู Career Path อื่นเพิ่มเติม
        </Link>
      </div>
    </div>
  );
}

// ── Shared atoms ────────────────────────────────────────────────

function Section({ title, children }) {
  return (
    <section className="rounded-2xl border border-[var(--surface-border)] bg-white p-5 shadow-sm dark:bg-[#111d2c]">
      <h2 className="mb-3 text-base font-bold text-9e-navy dark:text-white">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Field({ label, required, hint, error, children }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-bold text-9e-navy dark:text-white">
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </span>
      {children}
      {hint && !error && (
        <span className="mt-1 block text-[11px] text-9e-slate-dp-50 dark:text-[#94a3b8]">
          {hint}
        </span>
      )}
      {error && <span className="mt-1 block text-[11px] text-red-600">{error}</span>}
    </label>
  );
}

function ReadRow({ label, value }) {
  return (
    <div className="flex flex-col gap-1 py-1 sm:flex-row sm:items-baseline sm:gap-4">
      <div className="text-xs font-medium uppercase tracking-wide text-9e-slate-dp-50 sm:w-40 sm:flex-none">
        {label}
      </div>
      <div className="text-sm text-9e-navy dark:text-white">{value || '—'}</div>
    </div>
  );
}

/**
 * Collapsible recap of the Step-1 picks shown at the top of Step 2.
 * Default state is expanded — opens on first render of Step 2 — but
 * the user can collapse it to free up scroll real estate while filling
 * in the form.
 */
function SelectedCoursesSummary({ selected, curriculum }) {
  const [open, setOpen] = useState(true);
  // Walk curriculum so the rows display in the same order as Step 1.
  const rows = [];
  for (const g of Array.isArray(curriculum) ? curriculum : []) {
    for (const item of Array.isArray(g?.items) ? g.items : []) {
      const code = String(item?.snap?.code ?? item?.course_id ?? '');
      const sel = selected?.[code];
      if (sel) rows.push(sel);
    }
  }
  if (rows.length === 0) return null;

  return (
    <section className="overflow-hidden rounded-2xl border border-[var(--surface-border)] bg-white shadow-sm dark:bg-[#111d2c]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between px-5 py-3 text-left"
      >
        <span className="text-base font-bold text-9e-navy dark:text-white">
          หลักสูตรที่เลือก ({rows.length})
        </span>
        {open
          ? <ChevronUp   className="h-4 w-4 text-9e-slate-dp-50" />
          : <ChevronDown className="h-4 w-4 text-9e-slate-dp-50" />}
      </button>

      {open && (
        <div className="border-t border-[var(--surface-border)] overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-9e-ice/40 text-left text-xs text-9e-slate-dp-50 dark:bg-[#0D1B2A]/40">
                <th className="px-4 py-2 font-semibold">Course</th>
                <th className="px-4 py-2 font-semibold">รอบอบรม</th>
                <th className="px-4 py-2 font-semibold">รูปแบบการอบรม</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s, i) => (
                <tr key={`${s.scheduleId}-${i}`} className="border-t border-[var(--surface-border)]">
                  <td className="px-4 py-2">
                    <div className="font-semibold text-9e-navy dark:text-white">
                      {s.courseName}
                    </div>
                    {s.courseCode && (
                      <div className="font-mono text-[11px] text-9e-action">
                        {s.courseCode}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2 text-9e-navy dark:text-white">
                    {/* A transfer names the round ATTENDED, not one to come. */}
                    {isTransfer(s) ? `เคยอบรม ${s.round || formatThaiRange(s.dates)}` : s.round || '—'}
                  </td>
                  <td className="px-4 py-2">
                    <span
                      className={cn(
                        'inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium',
                        badgeForType(s.type)
                      )}
                    >
                      {isTransfer(s) ? TRANSFER_CUSTOMER_LABEL : displayType(s.type)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/**
 * Read-only preview block for the invoice section in Step 3.
 * Reads from the nested `invoice` shape produced by InvoiceFields and
 * renders TH-vs-international addresses inline.
 */
function InvoicePreview({ invoice }) {
  const isThai = invoice.country !== 'OTHER';
  const isCorp = invoice.type === 'corporate';
  const intl = invoice.internationalAddress ?? {};
  const thai = invoice.thaiAddress ?? {};

  const addrParts = isThai
    ? [thai.addressLine, thai.subDistrict, thai.district, thai.province, thai.postalCode]
    : [intl.line1, intl.line2, intl.city, intl.state, intl.postalCode, intl.country];

  return (
    <Section title="ใบกำกับภาษี / ใบเสนอราคา">
      <ReadRow
        label="ประเภท"
        value={isCorp ? 'นิติบุคคล / บริษัท' : 'บุคคลธรรมดา'}
      />
      <ReadRow label="ประเทศ" value={isThai ? 'Thailand' : 'Other country'} />
      {isCorp ? (
        <>
          <ReadRow label="ชื่อบริษัท" value={invoice.companyName} />
          {/* `invoice.branch` was read here and nothing has written that key
              since the structured pair replaced it — so the row never appeared,
              however the customer answered สาขา one step earlier. The label for
              any of the three shapes has one definition; this asks it. */}
          {formatInvoiceBranchLabel(invoice) && (
            <ReadRow label="สาขา" value={formatInvoiceBranchLabel(invoice)} />
          )}
          {invoice.taxId  && <ReadRow label="เลขผู้เสียภาษี" value={invoice.taxId} />}
        </>
      ) : (
        <>
          <ReadRow
            label="ชื่อ-นามสกุล"
            value={`${invoice.firstName ?? ''} ${invoice.lastName ?? ''}`.trim()}
          />
          {invoice.taxId && (
            <ReadRow label="เลขประจำตัวประชาชน" value={invoice.taxId} />
          )}
        </>
      )}
      <ReadRow
        label="ที่อยู่"
        value={addrParts.filter(Boolean).join(isThai ? ' ' : ', ')}
      />
    </Section>
  );
}
