/**
 * Every training day of a Masterclass batch, as one label.
 *
 * A batch stores its days in `MasterclassBatch.dates[]`, but surfaces used to
 * read `dates[0]` only, so a two-day batch was advertised, registered and
 * emailed as one day. Every surface now goes through this module.
 *
 *   English (detail card, emails): short month, Gregorian year
 *     `23 - 24 Jan 2027`, `30 Jan - 1 Feb 2027`, `23, 30 Jan 2027`
 *   Thai (registration, stored `batch_date_label`, admin table): full month,
 *   Buddhist year
 *     `23 - 24 มกราคม 2570`, `31 ธันวาคม 2569 - 1 มกราคม 2570`
 *
 * Consecutive days are a range; non-consecutive days are listed with commas
 * and never shown as a range. Days are sorted and de-duplicated, so the order
 * the admin typed them does not matter. Days are Asia/Bangkok calendar days
 * (via `siteDateParts`), so a UTC server and a Bangkok browser agree.
 *
 * Separate from lib/schedule/roundDateLabel.js (Public rounds: short month,
 * 2-digit year) on purpose.
 *
 * Pure: no React, db, models or next/*. Safe to import from client components.
 */

import { siteDateParts } from '@/lib/articlePublishTime';

const MS_PER_DAY = 86_400_000;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Thai month and Buddhist year come from locale data, never from `+ 543`.
const TH_MONTH = new Intl.DateTimeFormat('th-TH', { month: 'long', timeZone: 'UTC' });
const TH_YEAR = new Intl.DateTimeFormat('th-TH', { year: 'numeric', timeZone: 'UTC' });

const TEXT = {
  en: { month: (day) => MONTHS[day.m - 1], year: (day) => String(day.y) },
  th: {
    month: (day) => TH_MONTH.format(day.utc),
    year: (day) => TH_YEAR.formatToParts(day.utc).find((p) => p.type === 'year')?.value ?? '',
  },
};
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const pad2 = (n) => String(n).padStart(2, '0');

/** Batch `dates` -> ascending, de-duplicated Bangkok calendar days. */
export function batchDays(dates) {
  const keys = new Set();
  for (const entry of dates ?? []) {
    if (!entry?.date) continue; // new Date(null) is the epoch, not invalid
    // `new Date` first: siteDateParts stringifies non-Date input, which would
    // turn a numeric timestamp into an invalid date.
    const p = siteDateParts(new Date(entry.date));
    if (p) keys.add(`${p.year}-${pad2(p.month)}-${pad2(p.day)}`);
  }
  return [...keys].sort().map((key) => {
    const [y, m, d] = key.split('-').map(Number);
    const utc = Date.UTC(y, m - 1, d);
    return { y, m, d, utc, index: utc / MS_PER_DAY, weekday: new Date(utc).getUTCDay() };
  });
}

/**
 * Label in `locale` ('en' | 'th'); '' when there is no day.
 * `weekday` only affects a single-day English label.
 */
export function formatBatchDays(dates, { locale = 'en', weekday = false } = {}) {
  const days = batchDays(dates);
  if (days.length === 0) return '';

  const names = TEXT[locale];
  const runs = [];
  for (const day of days) {
    const run = runs[runs.length - 1];
    if (run && day.index === run[run.length - 1].index + 1) run.push(day);
    else runs.push([day]);
  }

  // Only a run's endpoints are printed.
  const tokens = runs.flatMap((run) =>
    run.length === 1
      ? [{ day: run[0] }]
      : [{ day: run[0] }, { day: run[run.length - 1], start: run[0] }],
  );

  const text = tokens
    .map(({ day, start }, i) => {
      const next = tokens[i + 1]?.day;
      const year = !next || next.y !== day.y || (start && start.y !== day.y);
      const month =
        year || next.m !== day.m || (start && start.m !== day.m);
      const sep = i === 0 ? '' : start ? ' - ' : ', ';
      return `${sep}${day.d}${month ? ` ${names.month(day)}` : ''}${year ? ` ${names.year(day)}` : ''}`;
    })
    .join('');

  return weekday && locale === 'en' && days.length === 1 ? `${WEEKDAYS[days[0].weekday]}, ${text}` : text;
}

/** True only when there is at least one day and every day is Sat or Sun. */
export function isWeekendOnly(dates) {
  const days = batchDays(dates);
  return days.length > 0 && days.every((d) => d.weekday === 0 || d.weekday === 6);
}

/**
 * Label for registration, admin and the stored `batch_date_label`.
 * One day keeps the admin's own Thai `day_label`; two or more use the
 * same pattern in Thai.
 */
export function batchDateText(dates) {
  if (batchDays(dates).length > 1) return formatBatchDays(dates, { locale: 'th' });
  const only = (dates ?? []).find((entry) => entry?.date);
  return only?.day_label || formatBatchDays(dates, { locale: 'th' });
}
