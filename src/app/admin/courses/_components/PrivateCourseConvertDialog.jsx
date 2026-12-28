'use client';

/**
 * "เปลี่ยนเป็นหลักสูตรปกติ" — turn a PRIVATE course into a normal Public and/or
 * In-house course. Calls convertPrivateCourse, which creates the course in
 * MSDB, anchors the extension row to it and removes the private document. One
 * direction only: this tool cannot turn it back.
 *
 * Opened only while the editor has NO unsaved changes (the button is disabled
 * otherwise), so everything here is read from `course` — the stored document —
 * and the server reads the same document again; nothing but the choices below
 * is sent.
 *
 * PORTALLED with no <form> of its own, for the reason PrivateCourseRenameDialog
 * gives: it opens inside the editor's <form>.
 *
 * SUCCESS IS A FULL PAGE LOAD of the normal course's edit page — a different
 * route, keyed by the new MSDB `_id`. FAILURE keeps the dialog open with the
 * message and every choice the admin made.
 */

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { convertPrivateCourse } from '@/lib/actions/courses';
import { commitCourseVersion } from '@/lib/actions/course-versions';
import { PRE_IMAGE } from '@/lib/courses/courseSnapshot';

const inputCls =
  'w-full rounded-9e-md border border-[var(--surface-border)] bg-white px-3 py-2 text-sm '
  + 'text-9e-navy focus:border-9e-action focus:outline-none dark:bg-[#0D1B2A] dark:text-white';

const clean = (v) => String(v ?? '').trim().toUpperCase();
const idOf = (v) => String(v?._id ?? v ?? '').trim();

export function PrivateCourseConvertDialog({
  open,
  course,
  extension,
  programs = [],
  skills = [],
  privateTaxonomy = { programs: [], skills: [] },
  onClose,
}) {
  const code = String(course?.course_id ?? '');
  const programIds = useMemo(() => new Set(programs.map((p) => idOf(p._id ?? p.program_id))), [programs]);
  const skillIds = useMemo(() => new Set(skills.map((s) => idOf(s._id ?? s.skill_id))), [skills]);

  const storedProgram = idOf(course?.program);
  const [isPublic, setIsPublic] = useState(course?.course_type_public === true);
  const [isInhouse, setIsInhouse] = useState(course?.course_type_inhouse === true);
  const [program, setProgram] = useState(programIds.has(storedProgram) ? storedProgram : '');
  const [selectedSkills, setSelectedSkills] = useState(() =>
    (Array.isArray(course?.skills) ? course.skills : []).map(idOf).filter((id) => skillIds.has(id))
  );
  const [publish, setPublish] = useState(null);
  const [confirmCode, setConfirmCode] = useState('');
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !pending) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, pending, onClose]);

  if (!open || typeof document === 'undefined') return null;

  // What will be DROPPED — the custom private taxonomy has no MSDB equivalent.
  const customProgram = course?.privateProgram
    ? privateTaxonomy.programs.find((p) => p._id === idOf(course.privateProgram))
    : null;
  const customSkills = (Array.isArray(course?.privateSkills) ? course.privateSkills : [])
    .map((id) => privateTaxonomy.skills.find((s) => s._id === idOf(id)))
    .filter(Boolean);

  const price = Number(course?.course_price) || 0;
  const link = extension?.urlAlias || `/${code.toLowerCase()}-training-course`;

  const typeChosen = isPublic || isInhouse;
  const codeMatches = clean(confirmCode) !== '' && clean(confirmCode) === clean(code);
  const canSubmit = typeChosen && Boolean(program) && publish !== null && codeMatches && !pending;

  function toggleSkill(id) {
    setSelectedSkills((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]));
  }

  async function submit() {
    if (!canSubmit) return;
    setPending(true);
    setError(null);
    let res;
    try {
      res = await convertPrivateCourse({
        id: course?._id,
        isPublic,
        isInhouse,
        program,
        skills: selectedSkills,
        publish,
      });
    } catch (err) {
      res = { ok: false, error: err?.message ?? 'เปลี่ยนเป็นหลักสูตรปกติไม่สำเร็จ' };
    }
    if (res?.ok) {
      // The first version entry, exactly as a newly created normal course gets
      // it from CourseForm: after the writes, ABSENT pre-image, never blocking.
      await commitCourseVersion({
        courseId: code,
        upstreamId: res.msdbId,
        preImage: { state: PRE_IMAGE.ABSENT },
      }).catch(() => null);
      window.location.assign(res.editPath);
      return; // stay "pending" until the page goes away
    }
    setError(res?.error ?? 'เปลี่ยนเป็นหลักสูตรปกติไม่สำเร็จ');
    setPending(false);
  }

  const sectionTitle = 'text-xs font-semibold text-[var(--text-secondary)]';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="private-convert-title"
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-9e-md bg-white p-5 shadow-9e-md dark:bg-[#111d2c]">
        <h2 id="private-convert-title" className="text-base font-bold text-9e-navy dark:text-white">
          เปลี่ยนเป็นหลักสูตรปกติ — <span className="font-mono">{code}</span>
        </h2>

        <div className="mt-4 space-y-4">
          {/* ประเภท */}
          <fieldset>
            <legend className={sectionTitle}>ประเภทหลักสูตร (เลือกอย่างน้อยหนึ่ง)</legend>
            <div className="mt-1 flex flex-wrap gap-4 text-sm">
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} disabled={pending} />
                Public
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={isInhouse} onChange={(e) => setIsInhouse(e.target.checked)} disabled={pending} />
                In-house
              </label>
            </div>
            {!typeChosen && <p className="mt-1 text-xs text-red-600">กรุณาเลือก Public หรือ In-house อย่างน้อยหนึ่งอย่าง</p>}
          </fieldset>

          {/* Program */}
          <label className={`block ${sectionTitle}`}>
            Program (MSDB) *
            <select
              value={program}
              onChange={(e) => setProgram(e.target.value)}
              disabled={pending}
              required
              className={`${inputCls} mt-1`}
            >
              <option value="">— เลือกโปรแกรม —</option>
              {programs.map((p) => {
                const id = idOf(p._id ?? p.program_id);
                return (
                  <option key={id} value={id}>
                    {p.name ?? p.program_name ?? p.label ?? id}
                  </option>
                );
              })}
            </select>
          </label>
          {customProgram && (
            <p className="-mt-3 text-xs font-medium text-amber-700 dark:text-amber-300">
              Program แบบ Private &ldquo;{customProgram.name}&rdquo; จะไม่ถูกนำไปด้วย — MSDB ไม่มี Program นี้
            </p>
          )}

          {/* Skills */}
          <div>
            <p className={sectionTitle}>Skills (MSDB)</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {skills.length === 0 && <span className="text-xs text-9e-slate-dp-50">โหลด skills ไม่ได้</span>}
              {skills.map((s) => {
                const id = idOf(s._id ?? s.skill_id);
                if (!id) return null;
                const active = selectedSkills.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => toggleSkill(id)}
                    disabled={pending}
                    className={
                      'rounded-full px-3 py-1 text-xs transition-colors '
                      + (active
                        ? 'bg-9e-action text-white'
                        : 'border border-[var(--surface-border)] bg-white text-9e-navy hover:bg-9e-ice dark:bg-[#0D1B2A] dark:text-white')
                    }
                  >
                    {s.name ?? s.skill_name ?? id}
                  </button>
                );
              })}
            </div>
            {customSkills.length > 0 && (
              <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                Skill แบบ Private จะไม่ถูกนำไปด้วย: {customSkills.map((s) => s.name).join(', ')}
              </p>
            )}
          </div>

          {/* ราคา */}
          <div>
            <p className={sectionTitle}>ราคาปัจจุบัน</p>
            <p className="mt-1 text-sm text-9e-navy dark:text-white">
              {price > 0 ? `${price.toLocaleString('th-TH')} บาท` : 'ไม่ได้ระบุ (0)'}
            </p>
            {price <= 0 && (
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                ราคาเป็น 0 หรือว่าง — หน้าเว็บจะแสดงว่า &ldquo;Inhouse Only&rdquo;
              </p>
            )}
            {price <= 0 && isPublic && (
              <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                เลือก Public แต่ยังไม่มีราคา — เปลี่ยนได้ แต่ควรใส่ราคาหลังเปลี่ยนเสร็จ
              </p>
            )}
          </div>

          {/* หลังเปลี่ยน */}
          <fieldset>
            <legend className={sectionTitle}>หลังเปลี่ยน *</legend>
            <div className="mt-1 space-y-1 text-sm">
              <label className="flex items-start gap-2">
                <input
                  type="radio"
                  name="convert_publish"
                  checked={publish === true}
                  onChange={() => setPublish(true)}
                  disabled={pending}
                  className="mt-1"
                />
                แสดงบนเว็บทันที
              </label>
              <label className="flex items-start gap-2">
                <input
                  type="radio"
                  name="convert_publish"
                  checked={publish === false}
                  onChange={() => setPublish(false)}
                  disabled={pending}
                  className="mt-1"
                />
                <span>
                  ซ่อนไว้ก่อน
                  <span className="block text-xs text-amber-700 dark:text-amber-300">
                    ลิงก์ที่ส่งให้ลูกค้าไปแล้วจะขึ้น 404 จนกว่าจะเปิดแสดง
                  </span>
                </span>
              </label>
            </div>
          </fieldset>

          {/* สรุป */}
          <div className="rounded-9e-md bg-9e-ice p-3 text-sm text-[var(--text-secondary)] dark:bg-[#0D1B2A]">
            <p className="font-semibold text-9e-navy dark:text-white">สิ่งที่จะเกิดขึ้น</p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>หลักสูตรจะถูกสร้างใน MSDB และกลายเป็นหลักสูตรปกติ</li>
              <li>เมื่อแสดงบนเว็บ จะปรากฏในหน้ารายการหลักสูตร การค้นหา และ Google</li>
              <li>ลิงก์ (<span className="font-mono text-xs">{link}</span>), SEO และแกลเลอรียังเหมือนเดิม</li>
              <li>หลังเปลี่ยนแล้ว ต้องตั้งรอบอบรมและลำดับการแสดงผลเอง</li>
              <li className="font-medium text-red-700 dark:text-red-300">
                เครื่องมือนี้เปลี่ยนกลับเป็น Private Course ไม่ได้
              </li>
            </ul>
          </div>

          {/* ยืนยัน */}
          <label className={`block ${sectionTitle}`}>
            พิมพ์รหัสหลักสูตร <span className="font-mono">{code}</span> อีกครั้งเพื่อยืนยัน
            <input
              type="text"
              value={confirmCode}
              onChange={(e) => setConfirmCode(e.target.value.toUpperCase())}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submit();
                }
              }}
              disabled={pending}
              className={`${inputCls} mt-1 font-mono text-xs`}
              aria-invalid={clean(confirmCode) !== '' && !codeMatches ? 'true' : undefined}
            />
          </label>
          {clean(confirmCode) !== '' && !codeMatches && <p className="-mt-3 text-xs text-red-600">รหัสไม่ตรงกัน</p>}

          {error && (
            <p role="alert" className="rounded-9e-md bg-red-50 p-2 text-xs font-medium text-red-700 dark:bg-red-500/10 dark:text-red-300">
              {error}
            </p>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="rounded-9e-md border border-[var(--surface-border)] px-4 py-2 text-sm font-medium text-9e-navy hover:bg-9e-ice disabled:opacity-50 dark:text-white dark:hover:bg-[#0D1B2A]"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={!canSubmit}
            className="rounded-9e-md bg-9e-action px-4 py-2 text-sm font-bold text-white hover:opacity-90 disabled:opacity-50"
          >
            {pending ? 'กำลังเปลี่ยน…' : 'เปลี่ยนเป็นหลักสูตรปกติ'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
