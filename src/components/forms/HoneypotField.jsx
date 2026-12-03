'use client';

import { HONEYPOT_FIELD } from '@/lib/security/honeypot';

/**
 * The honeypot input (security round 2). Invisible AND unreachable for people:
 * positioned off-screen (not display:none, which some bots skip), hidden from
 * assistive technology, out of the tab order, autocomplete off, and named with
 * a meaningless key that autofill and password managers do not target.
 *
 * Uncontrolled on purpose: the form's submit reads it with readHoneypot(), so
 * no form state, validation or draft storage changes.
 */
export function HoneypotField() {
  return (
    <div
      aria-hidden="true"
      style={{ position: 'absolute', left: '-10000px', top: 'auto', width: 1, height: 1, overflow: 'hidden' }}
    >
      <input
        type="text"
        name={HONEYPOT_FIELD}
        tabIndex={-1}
        autoComplete="off"
        defaultValue=""
      />
    </div>
  );
}

/** The honeypot's current value as `{ qz_tag: string }` for the JSON payload. */
export function readHoneypot() {
  if (typeof document === 'undefined') return { [HONEYPOT_FIELD]: '' };
  const el = document.querySelector(`input[name="${HONEYPOT_FIELD}"]`);
  return { [HONEYPOT_FIELD]: el?.value ?? '' };
}
