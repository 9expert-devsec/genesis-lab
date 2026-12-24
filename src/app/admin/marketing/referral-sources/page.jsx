import Link from 'next/link';
import { Download } from 'lucide-react';
import { requirePage } from '@/lib/rbac/guard';
import { canAccess } from '@/lib/rbac/access';
import { bangkokDate } from '@/lib/consentStats';
import { MAX_RANGE_DAYS, RANGE_PRESETS, parseDateRange, rangeLabel } from '@/lib/admin/dateRange';
import {
  EXPORT_PATH,
  LIST_PAGE_KEYS,
  REPORT_FOOTNOTE,
  REPORT_FORMS,
  REPORT_PAGE_KEY,
  REPORT_PATH,
  REPORT_STATUSES,
  REPORT_TABS,
  REPORT_TITLE,
  listDatesAreBangkok,
  parseReportQuery,
  registrationListHref,
  reportHref,
  thaiDate,
} from '@/lib/marketing/referralReport';
import { loadReferralReport } from '@/lib/marketing/referralQueries';
import { AutoSubmitSelect, FilterForm } from '@/app/admin/article-views/_components/FilterForm';
import { OverviewTab } from './_components/OverviewTab';
import { FormsTab } from './_components/FormsTab';
import { CoursesTab } from './_components/CoursesTab';
import { card, field, muted, segClass } from './_components/styles';

export const metadata = {
  title: REPORT_TITLE,
  robots: { index: false, follow: false },
};
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * /admin/marketing/referral-sources — how customers say they know 9Expert,
 * across every registration form. READ-ONLY.
 *
 * ALL STATE IS IN THE URL: the date range (lib/admin/dateRange, default 90
 * days here), form, status, tab, the course search and its page. Links and a
 * GET form write it; this server component reads it on every request; nothing
 * copies it into client state.
 *
 * Every number comes from lib/marketing/referralReport.js `buildReport`, the
 * same call the Excel export makes.
 */
export default async function ReferralSourcesPage({ searchParams }) {
  const session = await requirePage(REPORT_PAGE_KEY);
  const sp = (await searchParams) ?? {};
  const range = parseDateRange(sp, bangkokDate(), { defaultDays: 90 });
  const query = parseReportQuery(sp);
  const { from, to } = range;
  const customOpen = range.mode === 'custom' || sp.custom === '1';

  const state = {
    ...query,
    range: range.mode === 'preset' ? range.days : undefined,
    from: range.mode === 'custom' ? from : undefined,
    to: range.mode === 'custom' ? to : undefined,
  };
  const href = (patch = {}) => reportHref(state, { page: 1, ...patch });
  const exportHref = reportHref(state, { tab: 'overview', q: '', page: 1 }, EXPORT_PATH);

  let report = null;
  try {
    report = await loadReferralReport({ from, to, form: query.form, status: query.status });
  } catch (err) {
    console.error('[admin/marketing/referral-sources]', err);
  }

  // A registration-list link is offered only where that list can show the
  // same number (see registrationListHref) and the viewer may open it.
  const bangkokDates = listDatesAreBangkok();
  const listLink = ({ form, channel, course }) => {
    if (!canAccess(session.user, LIST_PAGE_KEYS[form])) return null;
    return registrationListHref({ form, channel, course, from, to, status: query.status, bangkokDates });
  };

  return (
    <div className="space-y-6">
      {/* ── header ─────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className={`text-xs font-medium ${muted}`}>Marketing</p>
          <h1 className="mt-1 text-2xl font-bold text-9e-navy dark:text-white">{REPORT_TITLE}</h1>
        </div>
        <a
          href={exportHref}
          download
          className="inline-flex items-center gap-2 rounded-9e-md bg-9e-navy px-4 py-2 text-sm font-semibold text-white hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-9e-action dark:bg-9e-action"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Export Excel
        </a>
      </div>

      {/* ── filters ────────────────────────────────────────────────────── */}
      <FilterForm
        action={REPORT_PATH}
        defaults={{ form: 'all', status: 'all', tab: 'overview' }}
        className={`flex flex-wrap items-end gap-3 ${card}`}
      >
        <div className="flex flex-col gap-1">
          <span className={`text-xs ${muted}`}>ช่วงเวลา</span>
          <nav aria-label="ช่วงเวลา" className="inline-flex overflow-hidden rounded-9e-md border border-[var(--surface-border)]">
            {RANGE_PRESETS.map((d) => {
              const active = !customOpen && range.days === d;
              return (
                <Link key={d} href={href({ range: d, from: undefined, to: undefined })} aria-current={active ? 'page' : undefined} className={segClass(active)}>
                  {d} วัน
                </Link>
              );
            })}
            <Link
              href={href({ range: undefined, from: undefined, to: undefined, custom: true })}
              aria-current={customOpen ? 'page' : undefined}
              className={segClass(customOpen)}
            >
              กำหนดเอง
            </Link>
          </nav>
        </div>
        {customOpen ? (
          <>
            <label className={`flex flex-col gap-1 text-xs ${muted}`}>
              ตั้งแต่
              <input key={`f:${from}`} type="date" name="from" required defaultValue={range.input.from || from} className={field} />
            </label>
            <label className={`flex flex-col gap-1 text-xs ${muted}`}>
              ถึง
              <input key={`t:${to}`} type="date" name="to" required defaultValue={range.input.to || to} className={field} />
            </label>
          </>
        ) : (
          state.range && state.range !== 90 && <input type="hidden" name="range" value={state.range} />
        )}
        <label className={`flex flex-col gap-1 text-xs ${muted}`}>
          ประเภทฟอร์ม
          <AutoSubmitSelect key={`form:${query.form}`} name="form" defaultValue={query.form} className={field}>
            <option value="all">ทุกประเภท</option>
            {REPORT_FORMS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
          </AutoSubmitSelect>
        </label>
        <label className={`flex flex-col gap-1 text-xs ${muted}`}>
          สถานะ
          <AutoSubmitSelect key={`status:${query.status}`} name="status" defaultValue={query.status} className={field}>
            <option value="all">ทุกสถานะ</option>
            {REPORT_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </AutoSubmitSelect>
        </label>
        <input type="hidden" name="tab" value={query.tab} />
        {query.q && <input type="hidden" name="q" value={query.q} />}
        <button type="submit" className="rounded-9e-md bg-9e-action px-3 py-1.5 text-sm font-medium text-white hover:opacity-90">
          ใช้ตัวกรอง
        </button>
        <p className={`basis-full text-xs ${muted}`} data-range-label="">
          {rangeLabel(range)} ({thaiDate(from)} – {thaiDate(to)}) · กำหนดเองได้สูงสุด {MAX_RANGE_DAYS} วัน
        </p>
        {range.error && (
          <p role="alert" className="basis-full text-xs text-red-600 dark:text-red-400">{range.error}</p>
        )}
      </FilterForm>

      {/* ── tabs: changing tab keeps every filter ──────────────────────── */}
      <nav aria-label="มุมมองรายงาน" className="flex gap-1 overflow-x-auto border-b border-[var(--surface-border)]">
        {REPORT_TABS.map((t) => {
          const active = query.tab === t.key;
          return (
            <Link
              key={t.key}
              href={href({ tab: t.key, q: t.key === 'courses' ? query.q : '' })}
              aria-current={active ? 'page' : undefined}
              className={
                'whitespace-nowrap border-b-2 px-4 py-2.5 text-sm ' +
                (active
                  ? 'border-9e-action font-semibold text-9e-navy dark:border-9e-air dark:text-white'
                  : `border-transparent ${muted} hover:text-9e-navy dark:hover:text-white`)
              }
            >
              {t.label}
            </Link>
          );
        })}
      </nav>

      {!report ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          อ่านข้อมูลไม่สำเร็จ — ลองโหลดหน้าใหม่อีกครั้ง
        </p>
      ) : !report.hasAnyAnswer ? (
        <p className={`${card} text-sm text-9e-navy dark:text-white`} data-state="no-data">
          ยังไม่มีการลงทะเบียนที่ตอบคำถาม “รู้จัก 9Expert จากช่องทางใด” — ตัวเลขจะเริ่มแสดงเมื่อมีผู้ลงทะเบียนหลังเปิดใช้คำถามนี้
        </p>
      ) : report.total === 0 ? (
        <p className={`${card} text-sm text-9e-navy dark:text-white`} data-state="empty-range">
          ไม่มีการลงทะเบียนที่ตอบคำถามนี้ในช่วงเวลาและตัวกรองที่เลือก — ลองขยายช่วงเวลาหรือเปลี่ยนตัวกรอง
        </p>
      ) : query.tab === 'forms' ? (
        <FormsTab report={report} listLink={listLink} />
      ) : query.tab === 'courses' ? (
        <CoursesTab report={report} query={query} href={href} listLink={listLink} />
      ) : (
        <OverviewTab report={report} />
      )}

      <p className={`text-xs leading-relaxed ${muted}`}>{REPORT_FOOTNOTE}</p>
    </div>
  );
}
