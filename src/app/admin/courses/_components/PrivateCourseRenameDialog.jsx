'use client';

/**
 * "เปลี่ยนรหัส" for a PRIVATE course — current code, new code, and the new code
 * typed again. Calls renamePrivateCourse, which moves private_courses,
 * course_extensions and course_outline_files together (genesis only, never
 * MSDB).
 *
 * ── PORTALLED, AND NO <form> OF ITS OWN ─────────────────────────────────────
 * It opens from inside the course editor's <form>. Rendered in place, its
 * inputs would join `new FormData(form)` — which is what the editor's
 * unsaved-changes signature reads — and Enter would submit the course save. A
 * portal moves the DOM to <body>; and because React events still bubble
 * through a portal to the editor's `onSubmit`, this has no <form> either: Enter
 * is handled on the inputs.
 *
 * ── SUCCESS IS A FULL RELOAD ────────────────────────────────────────────────
 * The editor seeds its fields from `initial` once, on mount. router.refresh()
 * re-renders the server page but keeps the client form mounted, so it would
 * still hold the old code and could save it back. A reload remounts it from the
 * renamed rows. The URL is keyed by the private `_id`, so it does not change.
 */

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { renamePrivateCourse } from '@/lib/actions/courses';

const inputCls =
  'w-full rounded-9e-md border border-[var(--surface-border)] bg-white px-3 py-2 font-mono text-xs '
  + 'text-9e-navy focus:border-9e-action focus:outline-none dark:bg-[#0D1B2A] dark:text-white';

const clean = (v) => String(v ?? '').trim().toUpperCase();

export function PrivateCourseRenameDialog({ open, privateId, currentCode, hasExtension, onClose }) {
  const [newCode, setNewCode] = useState('');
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

  const to = clean(newCode);
  const unchanged = to !== '' && to === clean(currentCode);
  const mismatch = clean(confirmCode) !== '' && clean(confirmCode) !== to;
  const canSubmit = to !== '' && !unchanged && clean(confirmCode) === to && !pending;

  async function submit() {
    if (!canSubmit) return;
    setPending(true);
    setError(null);
    let res;
    try {
      res = await renamePrivateCourse({ id: privateId, newCode: to });
    } catch (err) {
      res = { ok: false, error: err?.message ?? 'เปลี่ยนรหัสไม่สำเร็จ' };
    }
    if (res?.ok) {
      window.location.reload();
      return; // stay "pending" until the page goes away
    }
    // Keep what the admin typed; show why.
    setError(res?.error ?? 'เปลี่ยนรหัสไม่สำเร็จ');
    setPending(false);
  }

  const onEnter = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="private-rename-title"
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4"
    >
      <div className="w-full max-w-md rounded-9e-md bg-white p-5 shadow-9e-md dark:bg-[#111d2c]">
        <h2 id="private-rename-title" className="text-base font-bold text-9e-navy dark:text-white">
          เปลี่ยนรหัสหลักสูตร (Private Course)
        </h2>

        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[var(--text-secondary)]">
          {hasExtension ? (
            <li>ลิงก์หน้าหลักสูตร (alias), SEO และแกลเลอรีจะยังเหมือนเดิมทุกอย่าง</li>
          ) : (
            <li className="font-medium text-amber-700 dark:text-amber-300">
              หลักสูตรนี้ยังไม่มีข้อมูล SEO/แกลเลอรี — ลิงก์เดิมที่ใช้รหัสเก่าจะใช้ไม่ได้อีกต่อไป
            </li>
          )}
          {hasExtension && (
            <li>ลิงก์เดิมที่ใช้รหัสเก่า (/{String(currentCode ?? '').toLowerCase()}-training-course) จะพาไปยังหลักสูตรนี้อัตโนมัติ</li>
          )}
          <li>ไฟล์ Outline ที่อัปโหลดไว้ยังใช้ลิงก์เดิมได้</li>
        </ul>

        <div className="mt-4 space-y-3">
          <label className="block text-xs font-semibold text-[var(--text-secondary)]">
            รหัสปัจจุบัน
            <input type="text" value={currentCode ?? ''} readOnly className={`${inputCls} mt-1 cursor-not-allowed opacity-70`} />
          </label>
          <label className="block text-xs font-semibold text-[var(--text-secondary)]">
            รหัสใหม่
            <input
              type="text"
              value={newCode}
              onChange={(e) => setNewCode(e.target.value.toUpperCase())}
              onKeyDown={onEnter}
              autoFocus
              disabled={pending}
              placeholder="NEW-CODE"
              className={`${inputCls} mt-1`}
              aria-invalid={unchanged ? 'true' : undefined}
            />
          </label>
          <label className="block text-xs font-semibold text-[var(--text-secondary)]">
            พิมพ์รหัสใหม่อีกครั้ง
            <input
              type="text"
              value={confirmCode}
              onChange={(e) => setConfirmCode(e.target.value.toUpperCase())}
              onKeyDown={onEnter}
              disabled={pending}
              className={`${inputCls} mt-1`}
              aria-invalid={mismatch ? 'true' : undefined}
            />
          </label>
          {unchanged && <p className="text-xs text-red-600">รหัสใหม่เหมือนรหัสเดิม</p>}
          {mismatch && <p className="text-xs text-red-600">รหัสที่พิมพ์สองช่องไม่ตรงกัน</p>}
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
            {pending ? 'กำลังเปลี่ยนรหัส…' : 'เปลี่ยนรหัส'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
