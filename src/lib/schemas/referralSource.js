import { z } from 'zod';
import {
  checkSubmittedReferralSource,
  cleanReferralSource,
} from '@/lib/registration/referralSource';

/**
 * The `referralSource` key on the public, bundle and in-house zod schemas —
 * the rule itself lives in lib/registration/referralSource.js; this only
 * adapts it to zod.
 *
 * OPTIONAL on purpose: these schemas run on the SERVER, which accepts a
 * missing answer (an old tab cannot see the question). The forms add the
 * "required" half on top through `withReferralSourceRequired` in
 * components/registration/ReferralSourceField.jsx.
 *
 * Present-but-invalid is an issue at the offending sub-path, so the form
 * shows it under the right control and the route answers 400. The output is
 * the CLEANED value — keys only, detail for the chosen channel only — or
 * `undefined` for no answer, which the builders turn into no key at all.
 */
export const referralSourceSchema = z
  .any()
  .superRefine((value, ctx) => {
    const verdict = checkSubmittedReferralSource(value);
    if (verdict.ok) return;
    for (const [key, message] of Object.entries(verdict.errors)) {
      ctx.addIssue({ code: 'custom', path: [key], message });
    }
  })
  .transform((value) => cleanReferralSource(value))
  .optional();
