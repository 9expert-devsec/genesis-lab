import ExcelJS from 'exceljs';
import { requirePageAction } from '@/lib/rbac/guard';
import { bangkokDate } from '@/lib/consentStats';
import { parseDateRange } from '@/lib/admin/dateRange';
import { REPORT_PAGE_KEY, parseReportQuery } from '@/lib/marketing/referralReport';
import { loadReferralReport } from '@/lib/marketing/referralQueries';
import { exportFileName, exportSheets, toCellValue } from '@/lib/marketing/referralExport';

/**
 * GET — the marketing referral-source report as a real .xlsx, under the same
 * filters as the page (?range|from&to, form, status). READ-ONLY.
 *
 * `exceljs` is imported HERE AND NOWHERE ELSE, so it never reaches a client
 * bundle. Every number comes from `loadReferralReport` → `buildReport`, the
 * same call the page makes, and the rows from the pure `exportSheets`.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const REFUSED = {
  UNAUTHENTICATED: { status: 401, message: 'กรุณาเข้าสู่ระบบ' },
  FORBIDDEN: { status: 403, message: 'ไม่มีสิทธิ์เข้าถึงรายงานนี้' },
};

export async function GET(request) {
  // FIRST: the permission check, on the server, before any read.
  try {
    await requirePageAction(REPORT_PAGE_KEY);
  } catch (err) {
    const refused = REFUSED[err?.message] ?? REFUSED.FORBIDDEN;
    return Response.json({ error: refused.message }, { status: refused.status });
  }

  const sp = Object.fromEntries(new URL(request.url).searchParams);
  const range = parseDateRange(sp, bangkokDate(), { defaultDays: 90 });
  const query = parseReportQuery(sp);

  let report;
  try {
    report = await loadReferralReport({ from: range.from, to: range.to, form: query.form, status: query.status });
  } catch (err) {
    console.error('[marketing/referral-sources/export]', err);
    return Response.json({ error: 'อ่านข้อมูลไม่สำเร็จ — ลองอีกครั้ง' }, { status: 500 });
  }

  const exportedAt = new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date());

  const workbook = new ExcelJS.Workbook();
  workbook.created = new Date();
  for (const sheet of exportSheets(report, { exportedAt })) {
    const ws = workbook.addWorksheet(sheet.name);
    sheet.widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    sheet.rows.forEach((row, r) => {
      row.forEach((value, c) => {
        const cell = ws.getCell(r + 1, c + 1);
        cell.value = toCellValue(value);
        // Text format on every string cell: typed answers stay text in Excel.
        if (typeof cell.value === 'string') cell.numFmt = '@';
      });
    });
    ws.getRow(1).font = { bold: true };
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const name = exportFileName(report);
  return new Response(buffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${name}"`,
      'Cache-Control': 'no-store',
    },
  });
}
