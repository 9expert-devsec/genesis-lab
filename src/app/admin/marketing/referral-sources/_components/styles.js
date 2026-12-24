/**
 * The report's class strings — the admin tokens /admin/article-views uses, in
 * one place. Every class is written out whole (never assembled), so Tailwind
 * emits it.
 */
export const card = 'rounded-xl border border-[var(--surface-border)] bg-white p-4 dark:bg-[#0D1B2A]';
export const cardFlush = 'rounded-xl border border-[var(--surface-border)] bg-white dark:bg-[#0D1B2A]';
export const muted = 'text-9e-slate-dp-50 dark:text-[#94a3b8]';
export const strong = 'text-9e-navy dark:text-white';
export const field =
  'rounded-9e-md border border-[var(--surface-border)] bg-white px-2 py-1.5 text-sm text-9e-navy dark:bg-[#0D1B2A] dark:text-white';
export const thead = 'bg-9e-ice text-left text-xs text-9e-slate-dp-50 dark:bg-[#111d2c] dark:text-[#94a3b8]';
export const segClass = (active) =>
  'px-3 py-1.5 text-xs font-medium ' +
  (active ? 'bg-9e-action text-white' : 'text-9e-navy hover:bg-9e-ice dark:text-white dark:hover:bg-[#111d2c]');

/**
 * Heat bands for the channel × form table, by share within the form.
 * Each pair keeps the text readable on its own fill in light AND dark mode:
 * dark text on the two pale fills, white on the two deep ones.
 */
export const HEAT_CLASS = Object.freeze({
  0: 'text-9e-slate-dp-50 dark:text-[#94a3b8]',
  1: 'bg-blue-50 text-9e-navy dark:bg-blue-950/60 dark:text-blue-100',
  2: 'bg-blue-100 text-9e-navy dark:bg-blue-900/70 dark:text-blue-50',
  3: 'bg-blue-300 text-blue-950 dark:bg-blue-700 dark:text-white',
  4: 'bg-blue-700 text-white dark:bg-blue-500 dark:text-blue-950',
});

/** Course-mix segment fills, keyed by COURSE_SEGMENTS key. */
export const SEGMENT_CLASS = Object.freeze({
  facebook_instagram: 'bg-blue-700 dark:bg-blue-500',
  google: 'bg-sky-400 dark:bg-sky-300',
  friend: 'bg-teal-600 dark:bg-teal-400',
  line: 'bg-amber-500 dark:bg-amber-400',
  past_customer: 'bg-violet-600 dark:bg-violet-400',
  other: 'bg-slate-300 dark:bg-slate-500',
});

/** Monthly stacked bars: top channel, second channel, the rest. */
export const SERIES_CLASS = Object.freeze([
  'bg-blue-700 dark:bg-blue-500',
  'bg-sky-400 dark:bg-sky-300',
  'bg-slate-300 dark:bg-slate-500',
]);

/** Form-type badges in the course table. */
export const FORM_BADGE_CLASS = Object.freeze({
  public: 'bg-blue-50 text-blue-800 dark:bg-blue-950/60 dark:text-blue-200',
  inhouse: 'bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-200',
  career_path: 'bg-violet-50 text-violet-800 dark:bg-violet-950/60 dark:text-violet-200',
  masterclass: 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200',
  bundle: 'bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200',
});

export const nf = (n) => Math.round(n).toLocaleString('en-US');
