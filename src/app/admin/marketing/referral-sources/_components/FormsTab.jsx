import Link from 'next/link';
import { HEAT_BANDS, REPORT_FORMS, pctLabel } from '@/lib/marketing/referralReport';
import { HEAT_CLASS, card, cardFlush, muted, nf, strong, thead } from './styles';

/**
 * Tab ตามประเภทฟอร์ม — five form cards, then channel × form with heat bands.
 * A cell links to the matching registration list only where that list can
 * show the same number (`listLink` returns null otherwise).
 */
export function FormsTab({ report, listLink }) {
  let anyLink = false;
  const cellHref = (form, channel) => {
    const h = listLink({ form, channel });
    if (h) anyLink = true;
    return h;
  };

  const rows = report.matrix.rows.map((r) => ({
    ...r,
    hrefs: Object.fromEntries(REPORT_FORMS.map((f) => [f.key, r.cells[f.key].count ? cellHref(f.key, r.key) : null])),
  }));

  return (
    <div className="space-y-6">
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
        {report.forms.map((f) => (
          <li key={f.key} className={card} data-form-card={f.key}>
            <p className={`text-xs ${muted}`}>{f.label}</p>
            <p className={`mt-1 text-2xl font-bold ${strong}`}>
              {nf(f.count)} <span className={`text-sm font-normal ${muted}`}>รายการ</span>
            </p>
            <p className={`mt-1 text-xs ${muted}`}>
              ช่องทางหลัก:{' '}
              {f.leading ? (
                <span className={`font-semibold ${strong}`}>{f.leading.label} {pctLabel(f.leading.share)}</span>
              ) : (
                '–'
              )}
            </p>
          </li>
        ))}
      </ul>

      <section className={`${cardFlush} min-w-0`} aria-labelledby="matrix-h">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-3 pt-4">
          <h2 id="matrix-h" className={`text-base font-semibold ${strong}`}>ช่องทาง × ประเภทฟอร์ม</h2>
          <ul className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs ${muted}`} aria-label="สัดส่วนภายในแต่ละฟอร์ม">
            <li>สัดส่วนภายในแต่ละฟอร์ม</li>
            {HEAT_BANDS.map((b) => (
              <li key={b.band} className="inline-flex items-center gap-1.5">
                <span className={`h-3 w-4 rounded-sm border border-[var(--surface-border)] ${HEAT_CLASS[b.band]}`} aria-hidden="true" />
                {b.label}
              </li>
            ))}
          </ul>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className={thead}>
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">ช่องทาง</th>
                {REPORT_FORMS.map((f) => (
                  <th key={f.key} scope="col" className="px-3 py-2.5 text-center font-medium">{f.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-t border-[var(--surface-border)]">
                  <th scope="row" className={`px-4 py-2.5 text-left font-normal ${strong}`}>{r.label}</th>
                  {REPORT_FORMS.map((f) => {
                    const c = r.cells[f.key];
                    const text = c.count ? `${nf(c.count)} · ${pctLabel(c.share)}` : '–';
                    const href = r.hrefs[f.key];
                    return (
                      <td
                        key={f.key}
                        className={`px-3 py-2.5 text-center tabular-nums ${HEAT_CLASS[c.band]} ${c.top ? 'font-bold' : ''}`}
                        data-band={c.band}
                        data-top={c.top ? '' : undefined}
                      >
                        {href ? (
                          <Link href={href} className="underline decoration-dotted underline-offset-2 hover:decoration-solid focus-visible:outline focus-visible:outline-2 focus-visible:outline-current">
                            {text}
                          </Link>
                        ) : (
                          text
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr className={`border-t border-[var(--surface-border)] font-semibold ${strong}`}>
                <th scope="row" className="px-4 py-2.5 text-left">รวม</th>
                {REPORT_FORMS.map((f) => (
                  <td key={f.key} className="px-3 py-2.5 text-center tabular-nums">{nf(report.matrix.totals[f.key])}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <p className={`border-t border-[var(--surface-border)] px-4 py-3 text-xs ${muted}`}>
          ตัวเลข = จำนวน · % = สัดส่วนในคอลัมน์นั้น · ตัวหนา = ช่องทางอันดับ 1 ของฟอร์มนั้น
          {anyLink ? ' · กดตัวเลขที่ขีดเส้นใต้เพื่อเปิดรายการลงทะเบียนที่กรองไว้' : ''}
          <br />
          ลิงก์ไปยังรายการลงทะเบียนมีเฉพาะที่รายการนั้นแสดงตัวเลขเดียวกันได้: รายการ Public/Bundle แยกสองประเภทไม่ได้
          และรายการ Masterclass / Career Path ยังกรองตามช่วงวันที่ไม่ได้
        </p>
      </section>
    </div>
  );
}
