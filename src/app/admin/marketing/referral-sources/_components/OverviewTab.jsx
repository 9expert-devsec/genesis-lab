import { pctLabel } from '@/lib/marketing/referralReport';
import { SERIES_CLASS, card, cardFlush, muted, nf, strong, thead } from './styles';

/** Tab ภาพรวม — server component, renders `buildReport` output only. */
export function OverviewTab({ report }) {
  const maxCount = Math.max(1, ...report.channels.map((c) => c.count));
  const maxMonth = Math.max(1, ...report.monthly.months.map((m) => m.total));

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
      {/* ── ยอดสมัครตามช่องทาง ─────────────────────────────────────────── */}
      <section className={card} aria-labelledby="by-channel-h">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="by-channel-h" className={`text-base font-semibold ${strong}`}>ยอดสมัครตามช่องทาง</h2>
          <span className={`text-xs ${muted}`}>รวม {nf(report.total)} รายการ · จำนวน · สัดส่วน</span>
        </div>
        <ul className="mt-4 space-y-3">
          {report.channels.map((c) => (
            <li key={c.key} className="grid grid-cols-[minmax(7rem,10rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm" data-channel={c.key}>
              <span className={`truncate ${strong}`}>{c.label}</span>
              <span className="block h-3.5 rounded-sm bg-9e-ice dark:bg-[#111d2c]" aria-hidden="true">
                <span className="block h-3.5 rounded-sm bg-blue-700 dark:bg-blue-400" style={{ width: `${(c.count / maxCount) * 100}%` }} />
              </span>
              <span className={`whitespace-nowrap tabular-nums ${strong}`}>{nf(c.count)} · {pctLabel(c.share)}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* ── แนวโน้มรายเดือน ───────────────────────────────────────────── */}
      <section className={card} aria-labelledby="monthly-h">
        <h2 id="monthly-h" className={`text-base font-semibold ${strong}`}>แนวโน้มรายเดือน</h2>
        <p className={`mt-0.5 text-xs ${muted}`}>จำนวนการลงทะเบียนแยกตามช่องทาง</p>
        <div className="mt-4 overflow-x-auto">
          <div className="flex h-56 min-w-max items-end gap-3 border-b border-[var(--surface-border)] px-1" role="list" aria-label="จำนวนการลงทะเบียนรายเดือน">
            {report.monthly.months.map((m) => (
              <div
                key={m.month}
                role="listitem"
                className="flex h-full w-12 flex-col items-center justify-end"
                aria-label={`${m.label}: รวม ${m.total} — ${m.segments.map((s, i) => `${report.monthly.series[i].label} ${s.count}`).join(', ')}`}
              >
                <span className={`mb-1 text-xs tabular-nums ${muted}`}>{nf(m.total)}</span>
                <div className="flex w-full flex-col-reverse overflow-hidden rounded-t-sm" style={{ height: `${(m.total / maxMonth) * 85}%` }}>
                  {m.segments.map((s, i) => (
                    <span
                      key={s.key}
                      className={`block w-full ${seriesClass(s.key, i)}`}
                      style={{ height: m.total ? `${(s.count / m.total) * 100}%` : 0 }}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="flex min-w-max gap-3 px-1 pt-1.5">
            {report.monthly.months.map((m) => (
              <span key={m.month} className={`w-12 text-center text-[11px] ${muted}`}>{m.label}</span>
            ))}
          </div>
        </div>
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {report.monthly.series.map((s, i) => (
            <li key={s.key} className={`inline-flex items-center gap-1.5 ${strong}`}>
              <span className={`h-2.5 w-2.5 rounded-sm ${seriesClass(s.key, i)}`} aria-hidden="true" />
              {s.label}
            </li>
          ))}
        </ul>
      </section>

      {/* ── สรุปตามช่องทาง ────────────────────────────────────────────── */}
      <section className={`${cardFlush} min-w-0`} aria-labelledby="summary-h">
        <h2 id="summary-h" className={`px-4 pb-3 pt-4 text-base font-semibold ${strong}`}>สรุปตามช่องทาง</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead className={thead}>
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">ช่องทาง</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">สมัคร</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">สัดส่วน</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">เทียบช่วงก่อน</th>
              </tr>
            </thead>
            <tbody>
              {report.channels.map((c) => (
                <tr key={c.key} className={`border-t border-[var(--surface-border)] ${strong}`}>
                  <td className="px-4 py-2.5">{c.label}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{nf(c.count)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{pctLabel(c.share)}</td>
                  <td className={`px-4 py-2.5 text-right tabular-nums ${changeClass(c.change)}`} data-change="">{c.change}</td>
                </tr>
              ))}
              <tr className={`border-t border-[var(--surface-border)] font-semibold ${strong}`}>
                <td className="px-4 py-2.5">รวม</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{nf(report.total)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{report.total ? '100%' : '0%'}</td>
                <td className={`px-4 py-2.5 text-right ${muted}`}>—</td>
              </tr>
            </tbody>
          </table>
        </div>
        {!report.previous.available && (
          <p className={`border-t border-[var(--surface-border)] px-4 py-2.5 text-xs ${muted}`}>
            ช่วงก่อนหน้า ({report.range.days} วัน) เริ่มก่อนมีคำตอบแรก หรือยังไม่มีการลงทะเบียน — จึงไม่แสดงการเปลี่ยนแปลง
          </p>
        )}
      </section>

      <div className="space-y-6">
        {/* ── คำตอบในช่อง "อื่น ๆ" ────────────────────────────────────── */}
        <section className={card} aria-labelledby="others-h">
          <h2 id="others-h" className={`text-base font-semibold ${strong}`}>คำตอบในช่อง &quot;อื่น ๆ&quot;</h2>
          <p className={`mt-0.5 text-xs ${muted}`}>ข้อความที่ลูกค้าพิมพ์ จัดกลุ่มตามคำที่ตรงกัน</p>
          {report.others.groups.length === 0 ? (
            <p className={`mt-3 text-sm ${muted}`}>ไม่มีคำตอบ &quot;อื่น ๆ&quot; ในช่วงนี้</p>
          ) : (
            <>
              <AnswerList groups={report.others.top} />
              {report.others.suggestion && (
                <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:bg-amber-950/50 dark:text-amber-200" data-suggestion="">
                  {report.others.suggestion.label} ถูกพิมพ์ {report.others.suggestion.count} ครั้งในช่วงนี้
                  <br />
                  ควรพิจารณาเพิ่มเป็นตัวเลือกในฟอร์ม
                </p>
              )}
              {report.others.groups.length > report.others.top.length && (
                <details className="mt-3 group">
                  <summary className="cursor-pointer text-sm font-medium text-9e-action hover:underline dark:text-9e-air">
                    ดูคำตอบทั้งหมด {report.others.groups.length} รายการ
                  </summary>
                  <div className="mt-2 max-h-80 overflow-y-auto">
                    <AnswerList groups={report.others.groups} />
                  </div>
                </details>
              )}
            </>
          )}
        </section>

        {/* ── ลักษณะการใช้บริการเดิม ─────────────────────────────────────── */}
        <section className={card} aria-labelledby="past-h">
          <h2 id="past-h" className={`text-base font-semibold ${strong}`}>ลักษณะการใช้บริการเดิม</h2>
          <p className={`mt-0.5 text-xs ${muted}`}>ผู้ที่ตอบว่าเคยใช้บริการกับ 9Expert มาก่อน</p>
          <ul className="mt-2 divide-y divide-[var(--surface-border)] text-sm">
            {report.pastCustomer.map((t) => (
              <li key={t.key} className={`flex items-baseline justify-between gap-3 py-2.5 ${strong}`}>
                <span>{t.label}</span>
                <span className="tabular-nums">{nf(t.count)}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

function AnswerList({ groups }) {
  return (
    <ul className="mt-2 divide-y divide-[var(--surface-border)] text-sm">
      {groups.map((g) => (
        <li key={g.key} className="flex items-baseline justify-between gap-3 py-2.5 text-9e-navy dark:text-white">
          <span className="min-w-0 break-words">{g.label}</span>
          <span className="tabular-nums">{nf(g.count)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Top channel, second channel, then the folded rest — by key, so the rest keeps its grey with one top channel. */
const seriesClass = (key, i) => (key === 'rest' ? SERIES_CLASS[2] : SERIES_CLASS[i]);

function changeClass(label) {
  if (label.startsWith('+')) return 'text-green-700 dark:text-green-400';
  if (label.startsWith('−')) return 'text-orange-700 dark:text-orange-400';
  return 'text-9e-slate-dp-50 dark:text-[#94a3b8]';
}
