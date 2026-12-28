/**
 * The Excel export's sheets, as plain rows — PURE. The route
 * (src/app/api/admin/marketing/referral-sources/export/route.js) only writes
 * these rows with exceljs; it decides nothing. Every number here is read off
 * the same `buildReport` result the page renders, with the page's rounding
 * (whole percent, whole pp), so the file and the screen agree.
 *
 * Cells are strings or numbers only. A string is written as a TEXT cell,
 * never a formula: customer-typed answers ("อื่น ๆ") can begin with `=`.
 */
import {
  COURSE_FOOTNOTE,
  FORM_BADGE_LABELS,
  REPORT_FOOTNOTE,
  REPORT_FORMS,
  REPORT_STATUSES,
  REPORT_TITLE,
  thaiDate,
} from '@/lib/marketing/referralReport';

const pct = (p) => Math.round(p);

export const EXPORT_SHEET_NAMES = Object.freeze([
  'ภาพรวม', 'แนวโน้มรายเดือน', 'ตามประเภทฟอร์ม', 'ตามหลักสูตร', 'คำตอบอื่น ๆ', 'ลักษณะการใช้บริการเดิม',
]);

/** `referral-sources_<from>_<to>.xlsx`. */
export function exportFileName(report) {
  return `referral-sources_${report.range.from}_${report.range.to}.xlsx`;
}

/**
 * @param {ReturnType<import('./referralReport').buildReport>} report
 * @param {{ exportedAt: string }} meta  a display string, Bangkok time
 * @returns {Array<{ name: string, rows: Array<Array<string|number|null>>, widths: number[] }>}
 */
export function exportSheets(report, { exportedAt }) {
  const formLabel = report.filters.form === 'all'
    ? 'ทุกประเภท'
    : REPORT_FORMS.find((f) => f.key === report.filters.form)?.label ?? report.filters.form;
  const statusLabel = report.filters.status === 'all'
    ? 'ทุกสถานะ'
    : REPORT_STATUSES.find((s) => s.key === report.filters.status)?.label ?? report.filters.status;

  const overview = [
    [REPORT_TITLE],
    ['ช่วงเวลา', `${thaiDate(report.range.from)} – ${thaiDate(report.range.to)} (${report.range.days} วัน)`],
    ['ช่วงก่อนหน้า', report.previous.available ? `${thaiDate(report.previous.from)} – ${thaiDate(report.previous.to)}` : '— (ยังไม่มีข้อมูลช่วงก่อนหน้า)'],
    ['ประเภทฟอร์ม', formLabel],
    ['สถานะ', statusLabel],
    ['ส่งออกเมื่อ', exportedAt],
    [],
    ['ช่องทาง', 'สมัคร', 'สัดส่วน (%)', 'เทียบช่วงก่อน'],
    ...report.channels.map((c) => [c.label, c.count, pct(c.share), c.change]),
    ['รวม', report.total, report.total ? 100 : 0, '—'],
    [],
    [REPORT_FOOTNOTE],
  ];

  const monthly = [
    ['เดือน', ...report.monthly.series.map((s) => s.label), 'รวม'],
    ...report.monthly.months.map((m) => [m.label, ...m.segments.map((s) => s.count), m.total]),
  ];

  const byForm = [
    ['ประเภทฟอร์ม', 'สมัคร', 'ช่องทางหลัก', 'สัดส่วนช่องทางหลัก (%)'],
    ...report.forms.map((f) => [f.label, f.count, f.leading?.label ?? '–', f.leading ? pct(f.leading.share) : '–']),
    [],
    ['ช่องทาง', ...REPORT_FORMS.flatMap((f) => [f.label, `${f.label} (%)`])],
    ...report.matrix.rows.map((r) => [
      r.label,
      ...REPORT_FORMS.flatMap((f) => {
        const c = r.cells[f.key];
        return c.count ? [c.count, pct(c.share)] : ['–', '–'];
      }),
    ]),
    ['รวม', ...REPORT_FORMS.flatMap((f) => [report.matrix.totals[f.key], report.matrix.totals[f.key] ? 100 : 0])],
  ];

  const segLabels = report.courses[0]?.segments.map((s) => s.label) ?? [];
  const byCourse = [
    ['รหัสหลักสูตร', 'หลักสูตร', 'ประเภทฟอร์ม', 'สมัคร', 'ช่องทางหลัก', 'สัดส่วนช่องทางหลัก (%)', ...segLabels],
    ...report.courses.map((c) => [
      c.isCareerPathRow ? '' : c.code,
      c.name,
      c.forms.map((f) => FORM_BADGE_LABELS[f]).join(', '),
      c.count,
      c.top?.label ?? '–',
      c.top ? pct(c.top.share) : '–',
      ...c.segments.map((s) => s.count),
    ]),
    [],
    [COURSE_FOOTNOTE],
  ];

  const others = [
    ['คำตอบในช่อง "อื่น ๆ" (จัดกลุ่มตามคำที่ตรงกัน)', 'จำนวน'],
    ...report.others.groups.map((g) => [g.label, g.count]),
  ];

  const past = [
    ['ลักษณะการใช้บริการเดิม', 'จำนวน'],
    ...report.pastCustomer.map((t) => [t.label, t.count]),
  ];

  return [
    { name: EXPORT_SHEET_NAMES[0], rows: overview, widths: [34, 16, 14, 16] },
    { name: EXPORT_SHEET_NAMES[1], rows: monthly, widths: [14, 22, 22, 18, 10] },
    { name: EXPORT_SHEET_NAMES[2], rows: byForm, widths: [24, ...REPORT_FORMS.flatMap(() => [16, 14])] },
    { name: EXPORT_SHEET_NAMES[3], rows: byCourse, widths: [18, 44, 26, 10, 22, 20, ...segLabels.map(() => 14)] },
    { name: EXPORT_SHEET_NAMES[4], rows: others, widths: [50, 10] },
    { name: EXPORT_SHEET_NAMES[5], rows: past, widths: [56, 10] },
  ];
}

/**
 * A cell value as exceljs should store it: numbers as numbers, everything else
 * as a plain string. exceljs makes a formula only from a `{ formula }` object,
 * which this never returns — so text beginning with `=`, `+`, `-` or `@` stays
 * text.
 */
export function toCellValue(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (v == null) return null;
  return String(v);
}
