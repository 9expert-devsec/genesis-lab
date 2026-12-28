/**
 * Turning a PRIVATE course into a normal (Public and/or In-house) course — every
 * decision, plus the runner that sequences the writes. One direction only:
 * private → normal. Nothing here turns a normal course back into a private one.
 *
 * ── WHY THE RUNNER LIVES HERE AND NOT IN THE ACTION ─────────────────────────
 * The order of the writes IS the safety argument, and the failure branches
 * (MSDB refused / timed out / unknown, the genesis step failing after MSDB
 * succeeded) cannot be driven from a 'use server' module without a network and
 * a database. So `runPrivateConversion` takes every effect as an injected
 * function, and convertPrivateCourse (lib/actions/courses.js) wires the real
 * ones. This module imports nothing that reaches MSDB or Mongo.
 *
 * ── THE ORDER ───────────────────────────────────────────────────────────────
 *   0. Claim the conversion record (`private_course_conversions`, one per
 *      private `_id`) with a full copy of the private document, status
 *      `creating`, BEFORE anything is sent. That record is what later proves an
 *      MSDB course was made BY THIS CONVERSION.
 *   1. Create the course in MSDB from the stored body.
 *   2. Read it back uncached; confirm code, name, program and the type flags.
 *      Record `created` + the MSDB `_id`.
 *   3. One transaction: extension → new `upstreamId` + the admin's publish
 *      choice; the record's copy refreshed to the exact document being removed;
 *      the private document removed.
 *
 * resolveCourse asks `private_courses` FIRST, so until step 3 commits every URL
 * keeps serving the private page, and the instant it commits the same URLs fall
 * through to MSDB. There is no moment where a link reaches nothing.
 */

import { normaliseCourseId } from '@/lib/courses/courseIdAvailability';

/** How long a `creating` record with no MSDB course is treated as still in flight. */
export const PENDING_SETTLE_MS = 2 * 60 * 1000;

export const CONVERSION_STATUS = Object.freeze({
  CREATING: 'creating',   // claimed; the MSDB create was (or is about to be) sent
  CREATED: 'created',     // MSDB has the course, `msdbId` recorded; step 3 outstanding
  CONVERTED: 'converted', // done — the private document is gone, the copy is here
  REFUSED: 'refused',     // MSDB refused the create; nothing exists upstream
});

/**
 * The MSDB body's keys — EXACTLY shapePayload's, in its order. createCourse
 * sends shapePayload's output, so a converted course is born with the same
 * fields a course created on the normal form is. Never `_id`, timestamps,
 * `privateProgram` or `privateSkills`; never `title` / `bullets` (shapePayload
 * omits both on purpose — see its note).
 */
export const CONVERT_PAYLOAD_KEYS = Object.freeze([
  'course_name', 'course_id', 'course_teaser', 'course_trainingdays', 'course_traininghours',
  'course_levels', 'course_price', 'course_netprice', 'course_cover_url', 'sort_order',
  'course_type_public', 'course_type_inhouse', 'course_workshop_status', 'course_certificate_status',
  'course_promote_status', 'program', 'skills', 'previous_course', 'related_courses',
  'course_objectives', 'course_target_audience', 'course_prerequisites', 'course_system_requirements',
  'training_topics', 'course_outline_th', 'course_outline_en',
]);

const str = (v) => (v == null ? '' : String(v).trim());
const num = (v, fallback = 0) => {
  if (v === '' || v == null) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const strArr = (v) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const idOf = (v) => str(v?._id ?? v);

/**
 * The admin's choices, re-shaped. `publish` stays null unless it is a real
 * boolean — the dialog has no preselection, and "not chosen" must refuse rather
 * than default to either answer.
 */
export function normaliseConvertChoices(input = {}) {
  return {
    isPublic: input.isPublic === true,
    isInhouse: input.isInhouse === true,
    program: str(input.program),
    skills: [...new Set(strArr(input.skills))],
    publish: typeof input.publish === 'boolean' ? input.publish : null,
  };
}

/** Refusals that need no lookup. Returns `{ ok: false, field, error }` or null. */
export function convertInputRefusal(choices) {
  if (!choices.isPublic && !choices.isInhouse) {
    return { ok: false, field: 'type', error: 'กรุณาเลือกอย่างน้อยหนึ่งประเภท: Public หรือ In-house' };
  }
  if (!choices.program) {
    return {
      ok: false,
      field: 'program',
      error: 'กรุณาเลือก Program ของ MSDB — Program ที่สร้างเองสำหรับ Private Course ส่งไป MSDB ไม่ได้',
    };
  }
  if (choices.publish === null) {
    return { ok: false, field: 'publish', error: 'กรุณาเลือกว่าจะแสดงบนเว็บทันทีหรือซ่อนไว้ก่อน' };
  }
  return null;
}

/**
 * Refusals that need the lookups. Every lookup has already succeeded — a
 * failed lookup is refused by the caller before this runs.
 *
 * @param {object} p
 * @param {object} p.choices         normaliseConvertChoices output
 * @param {Set<string>} p.programIds MSDB program ids, read uncached
 * @param {Set<string>} p.skillIds   MSDB skill ids, read uncached
 * @returns {{ok:false, field, error}|null}
 */
export function convertLookupRefusal({ choices, programIds, skillIds }) {
  if (!programIds.has(choices.program)) {
    return { ok: false, field: 'program', error: 'ไม่พบ Program นี้ใน MSDB — กรุณาเลือกใหม่' };
  }
  const unknown = choices.skills.filter((s) => !skillIds.has(s));
  if (unknown.length > 0) {
    return { ok: false, field: 'skills', error: `ไม่พบ Skill ใน MSDB: ${unknown.join(', ')} — กรุณาเลือกใหม่` };
  }
  return null;
}

/**
 * The MSDB body, from the STORED private document and the admin's four
 * choices. Course refs are still CODES — the caller resolves them exactly as
 * createCourse does (resolveCourseRefs). Outline objects are passed through
 * whole, so their paths survive.
 */
export function buildConvertPayload(stored, choices) {
  const s = stored ?? {};
  const topics = Array.isArray(s.training_topics)
    ? s.training_topics.map((t) => ({ title: str(t?.title), bullets: strArr(t?.bullets) }))
    : [];
  const outline = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? { ...o } : {});
  const netprice = s.course_netprice === '' || s.course_netprice == null ? null : num(s.course_netprice, null);
  return {
    course_name: str(s.course_name),
    course_id: normaliseCourseId(s.course_id),
    course_teaser: str(s.course_teaser),
    course_trainingdays: num(s.course_trainingdays),
    course_traininghours: num(s.course_traininghours),
    course_levels: str(s.course_levels) || '1',
    course_price: num(s.course_price),
    course_netprice: netprice,
    course_cover_url: str(s.course_cover_url),
    sort_order: num(s.sort_order),
    course_type_public: choices.isPublic,
    course_type_inhouse: choices.isInhouse,
    course_workshop_status: s.course_workshop_status === true,
    course_certificate_status: s.course_certificate_status === true,
    course_promote_status: s.course_promote_status === true,
    program: choices.program,
    skills: [...choices.skills],
    previous_course: str(s.previous_course) || null,
    related_courses: strArr(s.related_courses).slice(0, 5),
    course_objectives: strArr(s.course_objectives),
    course_target_audience: strArr(s.course_target_audience),
    course_prerequisites: strArr(s.course_prerequisites),
    course_system_requirements: strArr(s.course_system_requirements),
    training_topics: topics,
    course_outline_th: outline(s.course_outline_th),
    course_outline_en: outline(s.course_outline_en),
  };
}

/** Does an MSDB row carry what was sent? Code, name, program and both flags. */
export function msdbRowMatches(item, payload) {
  if (!item || !payload) return false;
  return (
    normaliseCourseId(item.course_id) === normaliseCourseId(payload.course_id)
    && str(item.course_name) === str(payload.course_name)
    && idOf(item.program) === str(payload.program)
    && Boolean(item.course_type_public) === Boolean(payload.course_type_public)
    && Boolean(item.course_type_inhouse) === Boolean(payload.course_type_inhouse)
  );
}

/**
 * Did MSDB clearly REFUSE, or is the outcome unclear?
 *
 * Unclear: a timeout, a network failure, a gateway / 5xx answer — anything
 * where the request may have been processed. Refused: MSDB answered and said
 * no (validation, 4xx, `{ ok: false }`), or the request was never sent. A
 * misreading in the "refused" direction is caught anyway, because every
 * failure is followed by a read-back before anything is concluded.
 */
export function classifyCreateError(err) {
  const msg = String(err?.message ?? err ?? '');
  if (err?.name === 'AbortError') return 'unclear';
  if (/AI_API_KEY is not set|unsupported entity/.test(msg)) return 'refused';
  if (/timed out|timeout|ECONNRESET|ETIMEDOUT|socket|fetch failed|network/i.test(msg)) return 'unclear';
  if (!msg.includes('→')) return 'unclear';
  if (/→\s*(5\d\d\b|<|bad gateway|gateway|service unavailable)/i.test(msg)) return 'unclear';
  return 'refused';
}

/**
 * What to do, given what MSDB holds for this code and what the conversion
 * record says. The ONE place that decides whether an MSDB course with this
 * code may be treated as ours.
 *
 * @param {object} p
 * @param {object|null} p.msdbHit  the MSDB row with this code (case-insensitive), or null
 * @param {object|null} p.record   this private course's conversion record, or null
 * @param {number} p.now
 * @returns {{mode:'create'}|{mode:'resume', msdbId:string}|{ok:false, error:string, state?:string}}
 */
export function conversionMode({ msdbHit, record, now }) {
  const status = record?.status ?? null;
  const fresh = !record || status === CONVERSION_STATUS.REFUSED;

  if (status === CONVERSION_STATUS.CONVERTED) {
    return { ok: false, state: 'converted', error: 'หลักสูตรนี้ถูกเปลี่ยนเป็นหลักสูตรปกติไปแล้ว' };
  }

  if (msdbHit) {
    const hitId = idOf(msdbHit);
    if (status === CONVERSION_STATUS.CREATED && record.msdbId && record.msdbId === hitId) {
      return { mode: 'resume', msdbId: hitId };
    }
    // A `creating` record whose create never answered, and an MSDB row that
    // carries exactly what that create sent: the timeout case, on a rerun.
    if (status === CONVERSION_STATUS.CREATING && msdbRowMatches(msdbHit, record.payload)) {
      return { mode: 'resume', msdbId: hitId };
    }
    return {
      ok: false,
      field: 'course_id',
      error:
        `MSDB มีหลักสูตรรหัส "${msdbHit.course_id}" อยู่แล้ว และไม่ได้สร้างจากการเปลี่ยนครั้งนี้ — `
        + 'ไม่สามารถเปลี่ยนเป็นหลักสูตรปกติด้วยรหัสนี้ได้',
    };
  }

  if (fresh) return { mode: 'create' };

  if (status === CONVERSION_STATUS.CREATED) {
    // MSDB answered with an `_id` for this conversion, and that course is no
    // longer findable by its code. Creating again would make a second one.
    return {
      ok: false,
      state: 'unknown',
      error:
        `การเปลี่ยนครั้งก่อนสร้างหลักสูตรใน MSDB แล้ว (id ${record.msdbId}) แต่ตอนนี้ค้นรหัสนี้ใน MSDB ไม่พบ — `
        + 'อย่าลองใหม่ กรุณาแจ้งผู้ดูแลระบบให้ตรวจสอบ',
    };
  }

  // `creating`, nothing in MSDB.
  const at = new Date(record.attemptAt ?? 0).getTime();
  if (!Number.isFinite(at) || now - at < PENDING_SETTLE_MS) {
    return {
      ok: false,
      state: 'unknown',
      error:
        'การเปลี่ยนครั้งก่อนยังไม่ได้คำตอบจาก MSDB — ยังไม่ทราบว่าสร้างหลักสูตรสำเร็จหรือไม่ '
        + 'กรุณาอย่าเพิ่งลองใหม่ รออย่างน้อย 2 นาทีแล้วจึงลองอีกครั้ง',
    };
  }
  return { mode: 'create' };
}

/**
 * The outcome of a create that threw (or answered without an `_id`), from the
 * read-back that follows it. Never sends a second create.
 *
 * @returns {'created'|'refused'|'unknown'|'foreign'}
 */
export function afterCreateFailure({ errorKind, readBack, readFailed, payload }) {
  if (readFailed) return 'unknown';
  if (readBack) return msdbRowMatches(readBack, payload) ? 'created' : 'foreign';
  return errorKind === 'refused' ? 'refused' : 'unknown';
}

/**
 * Sequence the whole conversion. Every effect is injected; see the header.
 *
 * @param {object} input
 * @param {object} input.stored      the private document, read by `_id`
 * @param {object} input.choices     normaliseConvertChoices output (already validated)
 * @param {object|null} input.msdbHit
 * @param {object|null} input.record
 * @param {object|null} input.extension the extension row for the code, or null
 * @param {object} io
 * @param {() => number} io.now
 * @param {(payload) => Promise<object>} [io.prepare]      payload → MSDB body (course refs → ids); before any write
 * @param {(prev, doc) => Promise<boolean>} io.claim        write `creating`; false = someone else got there
 * @param {(body) => Promise<object>} io.create             MSDB create; resolves `{ item }`
 * @param {(code) => Promise<object|null>} io.readByCode    uncached; throws when it cannot answer
 * @param {(id) => Promise<object|null>} io.readById        uncached; throws when it cannot answer
 * @param {(fields) => Promise<void>} io.mark               update the record's status fields
 * @param {(plan) => Promise<{ok, error?, unknownCommit?}>} io.finish  step 3, one transaction
 * @param {() => Promise<'converted'|'private'|null>} io.readBackFinish where the data is after a failed step 3
 */
export async function runPrivateConversion(input, io) {
  const { stored, choices, msdbHit, record, extension } = input;
  const code = normaliseCourseId(stored.course_id);
  const now = io.now();

  const mode = conversionMode({ msdbHit, record, now });
  if (mode.ok === false) return mode;

  let msdbId;
  let payload = record?.payload ?? null;
  let resumed = false;

  if (mode.mode === 'create') {
    payload = buildConvertPayload(stored, choices);
    let body;
    try {
      body = io.prepare ? await io.prepare(payload) : payload;
    } catch (err) {
      return {
        ok: false,
        state: 'unchanged',
        error: `เตรียมข้อมูลหลักสูตรไม่สำเร็จ (${err?.message ?? 'prepare failed'}) — ยังไม่มีอะไรเปลี่ยน`,
      };
    }
    const claimed = await io.claim(record, {
      status: CONVERSION_STATUS.CREATING,
      courseId: code,
      payload,
      choices,
      attemptAt: new Date(now),
      snapshot: stored,
    }).catch(() => false);
    if (!claimed) {
      return {
        ok: false,
        state: 'unchanged',
        error: 'มีการเปลี่ยนหลักสูตรนี้กำลังทำงานอยู่ หรือบันทึกสำเนาก่อนเปลี่ยนไม่สำเร็จ — ยังไม่มีอะไรเปลี่ยน',
      };
    }

    let item = null;
    let createErr = null;
    try {
      item = (await io.create(body))?.item ?? null;
    } catch (err) {
      createErr = err;
    }

    if (!idOf(item)) {
      // NO SECOND CREATE. Ask MSDB what it holds now.
      let readBack = null;
      let readFailed = false;
      try {
        readBack = await io.readByCode(code);
      } catch {
        readFailed = true;
      }
      const outcome = afterCreateFailure({
        errorKind: createErr ? classifyCreateError(createErr) : 'unclear',
        readBack,
        readFailed,
        payload,
      });
      const why = createErr?.message ?? 'MSDB ไม่ได้ส่ง id ของหลักสูตรกลับมา';
      if (outcome === 'refused') {
        await io.mark({ status: CONVERSION_STATUS.REFUSED, lastError: why }).catch(() => null);
        return {
          ok: false,
          state: 'unchanged',
          error: `MSDB ไม่รับการสร้างหลักสูตร (${why}) — ยังไม่มีอะไรเปลี่ยน Private Course ยังใช้งานได้ตามเดิม`,
        };
      }
      if (outcome === 'foreign') {
        return {
          ok: false,
          state: 'unknown',
          error:
            `MSDB มีหลักสูตรรหัส "${readBack.course_id}" ที่ข้อมูลไม่ตรงกับที่ส่งไป — ไม่ได้นำมาใช้ `
            + 'อย่าลองใหม่ กรุณาแจ้งผู้ดูแลระบบให้ตรวจสอบ',
        };
      }
      if (outcome === 'unknown') {
        return {
          ok: false,
          state: 'unknown',
          error:
            `ไม่ทราบผลการสร้างหลักสูตรใน MSDB (${why}) — กรุณาอย่าเพิ่งลองใหม่ `
            + 'รออย่างน้อย 2 นาทีแล้วจึงลองอีกครั้ง Private Course ยังใช้งานได้ตามเดิม',
        };
      }
      item = readBack; // 'created': the create landed despite the unclear reply
    }
    msdbId = idOf(item);
    await io.mark({ status: CONVERSION_STATUS.CREATED, msdbId }).catch(() => null);
  } else {
    msdbId = mode.msdbId;
    resumed = true;
    if (record?.status !== CONVERSION_STATUS.CREATED) {
      await io.mark({ status: CONVERSION_STATUS.CREATED, msdbId }).catch(() => null);
    }
  }

  // ── Step 2: read it back uncached and confirm. ──────────────────────────
  let fresh;
  try {
    fresh = await io.readById(msdbId);
  } catch (err) {
    return {
      ok: false,
      state: 'created',
      msdbId,
      error:
        `สร้างหลักสูตรใน MSDB แล้ว (id ${msdbId}) แต่อ่านกลับมาตรวจสอบไม่ได้ (${err?.message ?? 'read failed'}) — `
        + 'Private Course ยังใช้งานได้ตามเดิม กดเปลี่ยนอีกครั้งภายหลังเพื่อทำต่อจากขั้นนี้',
    };
  }
  if (!fresh || idOf(fresh) !== msdbId || !msdbRowMatches(fresh, payload)) {
    return {
      ok: false,
      state: 'created',
      msdbId,
      error:
        `สร้างหลักสูตรใน MSDB แล้ว (id ${msdbId}) แต่ข้อมูลที่อ่านกลับมาไม่ตรงกับที่ส่งไป — `
        + 'ยังไม่ได้ลบ Private Course กรุณาแจ้งผู้ดูแลระบบให้ตรวจสอบ',
    };
  }

  // ── Step 3: one transaction. ───────────────────────────────────────────
  const finish = await io.finish({
    privateId: String(stored._id),
    code,
    msdbId,
    publish: choices.publish,
    extension,
  });
  if (!finish?.ok) {
    const where = await io.readBackFinish().catch(() => null);
    if (where !== 'converted') {
      return {
        ok: false,
        state: where === 'private' ? 'created' : 'unknown',
        msdbId,
        error:
          `สร้างหลักสูตรใน MSDB แล้ว (id ${msdbId}) แต่ขั้นตอนใน Genesis ไม่สำเร็จ (${finish?.error ?? 'write failed'}) — `
          + (where === 'private'
            ? 'Private Course ยังใช้งานได้ตามเดิม กดเปลี่ยนอีกครั้งเพื่อทำต่อจากขั้นนี้ (จะไม่สร้างใน MSDB ซ้ำ)'
            : 'ตรวจสอบสถานะไม่ได้ กรุณาโหลดหน้านี้ใหม่ก่อนลองอีกครั้ง'),
      };
    }
  }

  return { ok: true, msdbId, code, resumed, payload, createdExtension: !extension };
}
