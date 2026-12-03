import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { dbConnect } from '@/lib/db/connect';
import RegisterInhouse from '@/models/RegisterInhouse';
import { inhouseRegistrationSchema } from '@/lib/schemas/register-inhouse';
import { sendInhouseRegistrationEmails } from '@/lib/email/template-senders/inhouse-registration';
import { getCourseByCode } from '@/lib/api/public-courses';
import { refNo } from '@/lib/refNo';
import { formatBillingAddress } from '@/lib/address/formatBillingAddress';
import { namesHiddenCourse, HIDDEN_COURSE_RESPONSE } from '@/lib/registration/hiddenCourseGuard';
import { attributionField } from '@/lib/attribution/attribution';
import { requestMetaField, requestMetaFor } from '@/lib/registration/requestMeta';
import { GENERIC_REFUSAL, publicRequestRefusal } from '@/lib/security/publicRequestGuard';
import { registrationLimits } from '@/lib/security/rateLimitStore';
import { HONEYPOT_FIELD, abuseFlagsField, isHoneypotFilled } from '@/lib/security/honeypot';

/**
 * Cover image AND display title for the first course of interest, from ONE
 * upstream call — NEVER a throw.
 *
 * `coursesInterested` holds `course_id` CODES (InhousePageContent maps upstream
 * with `id: c.course_id`), which is exactly what `getCourseByCode` filters on.
 * The form is a single-select that wraps one value in an array, so the first
 * entry is the course; see the model docstring for what happens to a second.
 *
 * ONE FETCH, TWO VALUES, deliberately. The title and the cover come off the
 * same response, and a second `getCourseByCode` for a field already in hand
 * would double the upstream cost of every in-house submission for nothing.
 *
 * The registration row is already written by the time this runs, so an upstream
 * failure must cost a picture and a nicer title — never the email itself. Both
 * fall back to '', and the MODEL turns an empty title back into the course
 * code, because a blank course name on a quote-request confirmation leaves the
 * customer with no idea what they asked about.
 */
async function firstCourseSummary(coursesInterested) {
  const code = Array.isArray(coursesInterested) ? coursesInterested[0] : undefined;
  if (!code) return { courseImage: '', courseName: '' };
  try {
    const course = await getCourseByCode(code);
    return {
      courseImage: course?.course_cover_url ?? '',
      courseName: course?.course_name ?? '',
    };
  } catch (err) {
    console.warn('[inhouse-route] course lookup failed — sending with the code.', err?.message);
    return { courseImage: '', courseName: '' };
  }
}

export async function POST(req) {
  // Cross-site guard, BEFORE the body is read (lib/security/publicRequestGuard.js).
  const refusal = publicRequestRefusal(req.headers);
  if (refusal) return NextResponse.json(GENERIC_REFUSAL, { status: refusal });

  const body = await req.json().catch(() => null);
  const parsed = inhouseRegistrationSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'validation', issues: parsed.error.issues },
      { status: 400 }
    );
  }

  // The honeypot is split off here so the `...data` spread below never carries it.
  const { [HONEYPOT_FIELD]: honeypot, ...data } = parsed.data;

  const limit = await registrationLimits({ route: 'inhouse', headers: req.headers, email: data.contactEmail });
  if (!limit.allowed) return NextResponse.json(GENERIC_REFUSAL, { status: 429 });

  // A hidden course takes no new quote requests — the picker no longer offers
  // it, and a hand-built POST must not get round that.
  if (await namesHiddenCourse(data.coursesInterested)) {
    return NextResponse.json(HIDDEN_COURSE_RESPONSE, { status: 404 });
  }

  const headersList = await headers();
  const ipAddress =
    headersList.get('x-forwarded-for')?.split(',')[0].trim() ||
    headersList.get('x-real-ip') ||
    null;
  // Forensics from the request HEADERS — flagged, never refused. See requestMeta.js.
  const requestMeta = requestMetaFor('inhouse', headersList);

  await dbConnect();
  const doc = await RegisterInhouse.create({
    ...data,
    /**
     * THE ONE PLACE `companyName` IS EVER WRITTEN.
     *
     * The form stopped asking for a company twice — the ผู้ประสานงาน section's
     * บริษัท / องค์กร field is gone and `companyName` is no longer on the zod
     * schema, so it is absent from `data` above. But the path has three live
     * readers that would go blank without it: the admin list projection AND its
     * $regex search (listRegistrations in src/lib/actions/registrations.js),
     * the admin detail row, and the confirmation email.
     *
     * So it is a MIRROR of `quotationCompany`, derived here and nowhere else.
     * A second writer is how the two representations start disagreeing; an fs
     * guard pins that this is the only one.
     */
    companyName: data.quotationCompany,
    /**
     * THE ENTRY STATE, AND WHY IT MOVED FROM `new` TO `pending`.
     *
     * Round 2 collapsed the in-house vocabulary onto the three values public
     * already uses. `new` is retired, so a new enquiry must not create another
     * document holding it — otherwise the migration would be chasing a
     * collection that keeps growing behind it, and every enquiry submitted
     * after --apply would need a second pass.
     *
     * ── THIS IS ALSO THE ONE WRITE THAT VALIDATES ──────────────────────────
     * `RegisterInhouse.create` runs the Mongoose validators; every admin write
     * goes through `findByIdAndUpdate(..., { runValidators: false })`. So this
     * line is the only place the model's `status` enum can reject anything —
     * which is exactly why the enum was WIDENED to the union of both
     * vocabularies in this commit rather than narrowed. Writing 'pending'
     * against the old five-value enum would throw here and break the public
     * in-house form outright.
     *
     * The narrowing to three is the LAST commit of the round and lands only
     * after the migration has run. See the model.
     */
    status: 'pending',
    source: 'inhouse',
    ipAddress,
    // The raw body field — not on the zod schema — sanitised and classified.
    ...attributionField(body?.attribution),
    ...requestMetaField(requestMeta),
    // Filled honeypot → saved as normal, flagged, and no customer email below.
    ...abuseFlagsField(honeypot),
  });

  const referenceNumber = refNo(doc._id);

  // Pre-compute address string so templates stay logic-free.
  //
  // THROUGH THE SHARED FORMATTER, adapted at this call site. The hand-rolled
  // join this replaces emitted no administrative-division prefixes, so a real
  // submission mailed out as `เชียงยืน เมืองอุดรธานี อุดรธานี 41000` with no
  // way to tell the ตำบล from the อำเภอ. The public flow has always used the
  // formatter; the in-house flow was scoped out and is now brought in line.
  //
  // The adapter is one key. In-house holds `quotationCountry` where an invoice
  // holds `country`; `thaiAddress` and `internationalAddress` are identical in
  // shape. Renaming it HERE rather than teaching the formatter a second country
  // key keeps that function reading one vocabulary — a `countryKey` option
  // would push this flow's naming into every other caller's signature.
  const quotationAddress = formatBillingAddress({
    country: data.quotationCountry,
    thaiAddress: data.thaiAddress,
    internationalAddress: data.internationalAddress,
  });

  // AWAITED for the same reason as the public route: the model is built
  // synchronously, so an unresolved promise would reach the template as
  // `undefined` — the <img> would quietly disappear and the course name would
  // render as the string "undefined".
  const { courseImage, courseName } = await firstCourseSummary(data.coursesInterested);

  await sendInhouseRegistrationEmails({
    data,
    referenceNumber,
    quotationAddress,
    courseImage,
    courseName,
    suppressCustomer: isHoneypotFilled(honeypot),
  });

  return NextResponse.json({
    ok: true,
    referenceNumber,
    registrationId: String(doc._id),
    // The channel the server derived from the stored attribution, for the
    // client's dataLayer event — so a GA4 count can be reconciled with this row.
    leadChannel: doc.attribution?.channel ?? null,
  });
}