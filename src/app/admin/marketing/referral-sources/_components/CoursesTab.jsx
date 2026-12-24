import Link from 'next/link';
import { Search } from 'lucide-react';
import {
  COURSE_FOOTNOTE,
  COURSE_SEGMENTS,
  FORM_BADGE_LABELS,
  REPORT_PATH,
  paginate,
  pctLabel,
  searchCourses,
} from '@/lib/marketing/referralReport';
import { FORM_BADGE_CLASS, SEGMENT_CLASS, cardFlush, field, muted, nf, strong, thead } from './styles';

/**
 * Tab ตามหลักสูตร — one row per course CODE; a Bundle or Career Path counts
 * under each of its courses, and a Career Path also has its own row.
 * Search and page are URL state (`q`, `page`).
 */
export function CoursesTab({ report, query, href, listLink }) {
  const matched = searchCourses(report.courses, query.q);
  const pageData = paginate(matched, query.page);

  return (
    <div className="space-y-4">
      <section className={`${cardFlush} min-w-0`} aria-labelledby="courses-h">
        <div className="flex flex-wrap items-end justify-between gap-4 px-4 pb-3 pt-4">
          <div>
            <h2 id="courses-h" className={`text-base font-semibold ${strong}`}>ช่องทางตามหลักสูตร</h2>
            <p className={`mt-0.5 text-xs ${muted}`}>เรียงตามยอดสมัครมากไปน้อย</p>
          </div>
          {/* A plain GET form: the search lands in the URL with every filter kept. */}
          <form method="get" action={REPORT_PATH} role="search" className="w-full sm:w-72">
            <label className={`flex flex-col gap-1 text-xs ${muted}`}>
              ค้นหาหลักสูตร
              <span className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-9e-slate-dp-50" aria-hidden="true" />
                <input key={`q:${query.q}`} type="search" name="q" defaultValue={query.q} placeholder="ชื่อหรือรหัสหลักสูตร" className={`${field} w-full pl-8`} />
              </span>
            </label>
            {hiddenFilters(href)}
          </form>
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 px-4 pb-3 text-xs" aria-label="สีของช่องทาง">
          {COURSE_SEGMENTS.map((s) => (
            <li key={s.key} className={`inline-flex items-center gap-1.5 ${strong}`}>
              <span className={`h-2.5 w-2.5 rounded-sm ${SEGMENT_CLASS[s.key]}`} aria-hidden="true" />
              {s.label}
            </li>
          ))}
        </ul>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className={thead}>
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">หลักสูตร</th>
                <th scope="col" className="px-3 py-2.5 font-medium">ประเภทฟอร์ม</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">สมัคร</th>
                <th scope="col" className="px-3 py-2.5 font-medium">ช่องทางหลัก</th>
                <th scope="col" className="px-3 py-2.5 font-medium">สัดส่วนช่องทาง</th>
              </tr>
            </thead>
            <tbody>
              {pageData.total === 0 ? (
                <tr>
                  <td colSpan={5} className={`px-4 py-10 text-center ${muted}`} data-state="no-match">
                    ไม่พบหลักสูตรที่ตรงกับ “{query.q}” — ลองค้นด้วยชื่อหรือรหัสอื่น
                  </td>
                </tr>
              ) : (
                pageData.rows.map((c) => (
                  <tr key={c.code} className={`border-t border-[var(--surface-border)] align-middle ${strong}`}>
                    <td className="min-w-[220px] px-4 py-2.5 font-medium">
                      <CourseName course={c} listLink={listLink} />
                      {!c.isCareerPathRow && c.code !== c.name && (
                        <span className={`block text-[11px] font-normal ${muted}`}>{c.code}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="flex flex-wrap gap-1">
                        {c.forms.map((f) => (
                          <span key={f} className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${FORM_BADGE_CLASS[f]}`}>{FORM_BADGE_LABELS[f]}</span>
                        ))}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{nf(c.count)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">{c.top ? `${c.top.label} ${pctLabel(c.top.share)}` : '–'}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className="flex h-3.5 w-full min-w-[200px] overflow-hidden rounded-sm bg-9e-ice dark:bg-[#111d2c]"
                        role="img"
                        aria-label={c.segments.filter((s) => s.count).map((s) => `${s.label} ${s.count}`).join(', ')}
                      >
                        {c.segments.map((s) => s.count > 0 && (
                          <span key={s.key} className={`block h-full border-r border-white last:border-r-0 dark:border-[#0D1B2A] ${SEGMENT_CLASS[s.key]}`} style={{ width: `${s.share}%` }} title={`${s.label} ${s.count}`} />
                        ))}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className={`flex flex-wrap items-center justify-between gap-2 border-t border-[var(--surface-border)] px-4 py-3 text-xs ${muted}`}>
          <span data-range-footer="">
            แสดง {nf(pageData.a)}–{nf(pageData.b)} จาก {nf(pageData.total)} หลักสูตร
          </span>
          {pageData.pageCount > 1 && (
            <nav aria-label="แบ่งหน้า" className="flex items-center gap-2">
              {pageData.page > 1 && (
                <Link href={href({ page: pageData.page - 1 })} className="rounded-9e-md border border-[var(--surface-border)] px-2 py-1 text-9e-navy hover:border-9e-action dark:text-white">หน้าก่อน</Link>
              )}
              <span>หน้า {pageData.page} / {pageData.pageCount}</span>
              {pageData.page < pageData.pageCount && (
                <Link href={href({ page: pageData.page + 1 })} className="rounded-9e-md border border-[var(--surface-border)] px-2 py-1 text-9e-navy hover:border-9e-action dark:text-white">หน้าถัดไป</Link>
              )}
            </nav>
          )}
        </div>
      </section>
      <p className={`text-xs ${muted}`}>{COURSE_FOOTNOTE}</p>
    </div>
  );
}

/** Every current filter except the search itself, as hidden inputs. */
function hiddenFilters(href) {
  const url = new URL(href({ q: '', page: 1 }), 'http://x');
  return [...url.searchParams].map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
}

/**
 * The course name: a link when exactly one form type can be opened as a list,
 * a small menu with one entry per form type when the course spans several,
 * plain text when none can.
 */
function CourseName({ course, listLink }) {
  const entries = course.isCareerPathRow
    ? []
    : course.forms.map((form) => ({ form, href: listLink({ form, channel: 'any', course: course.code }) }));
  const linkable = entries.filter((e) => e.href);
  if (linkable.length === 0) return <span>{course.name}</span>;
  if (entries.length === 1) {
    return <Link href={linkable[0].href} className="hover:text-9e-action hover:underline">{course.name}</Link>;
  }
  return (
    <details className="relative inline-block">
      <summary className="cursor-pointer list-none hover:text-9e-action hover:underline [&::-webkit-details-marker]:hidden">
        {course.name} <span aria-hidden="true" className="text-[10px]">▾</span>
      </summary>
      <ul className="absolute left-0 z-10 mt-1 min-w-[12rem] rounded-lg border border-[var(--surface-border)] bg-white py-1 text-sm shadow-lg dark:bg-[#0D1B2A]">
        {entries.map((e) => (
          <li key={e.form}>
            {e.href ? (
              <Link href={e.href} className="block px-3 py-1.5 font-normal text-9e-navy hover:bg-9e-ice dark:text-white dark:hover:bg-[#111d2c]">
                ดูรายการ {FORM_BADGE_LABELS[e.form]}
              </Link>
            ) : (
              <span className={`block px-3 py-1.5 font-normal ${muted}`}>{FORM_BADGE_LABELS[e.form]} — เปิดรายการที่ตรงกันไม่ได้</span>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
