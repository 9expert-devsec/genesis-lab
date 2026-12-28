'use client';

import { useId } from 'react';
import { useController, useFormState } from 'react-hook-form';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
  REFERRAL_SOURCE_QUESTION,
  REFERRAL_SOURCE_HINT,
  REFERRAL_CHANNELS,
  REFERRAL_OTHER,
  REFERRAL_PAST_CUSTOMER,
  REFERRAL_OTHER_LABEL,
  REFERRAL_OTHER_PLACEHOLDER,
  REFERRAL_OTHER_MAX_LENGTH,
  PAST_CUSTOMER_QUESTION,
  PAST_CUSTOMER_TYPES,
  emptyReferralSource,
  referralSourceErrors,
  selectReferralChannel,
} from '@/lib/registration/referralSource';

/**
 * "รู้จัก 9Expert จากช่องทางใด" — the ONE control every registration form uses.
 *
 * CONTROLLED and presentation-only: `value` in, the next value out through
 * `onChange`, error messages in through `errors`. It owns no rule — the keys,
 * labels, the clear-on-change and the messages all come from
 * lib/registration/referralSource.js. Two ways in:
 *
 *   · react-hook-form forms (public, in-house, bundle, Career Path step 2)
 *     render `ReferralSourceFormField` below and wrap their resolver in
 *     `withReferralSourceRequired`;
 *   · Masterclass keeps its own state and renders this directly.
 *
 * The CARD is the caller's: each form wraps this in its own section so the
 * question sits in that form's card, heading and input styles. The class props
 * below exist only to carry those styles in.
 *
 * Native radios in a fieldset/legend: one tab stop, arrow keys move AND select
 * (native behaviour, so moving off อื่น ๆ clears its text exactly as a click
 * would), the whole label is the hit area, and every error is linked to its
 * controls with aria-describedby.
 */
export function ReferralSourceField({
  value,
  onChange,
  errors = {},
  /** RHF's field ref, so its focus-on-error lands on the group. */
  inputRef,
  className,
  legendClassName = 'text-base font-bold text-[var(--text-primary)]',
  /** Rendered before the heading text, e.g. the in-house icon tile. */
  legendPrefix = null,
  hintClassName = 'mt-1 mb-4 text-xs text-[var(--text-secondary)]',
  optionClassName = 'text-sm text-[var(--text-primary)]',
  detailLabelClassName = 'mb-1.5 block text-sm font-medium text-[var(--text-primary)]',
  /** A plain-input class; omitted → the shared ui <Input>. */
  inputClassName,
  errorClassName = 'mt-1 text-xs text-red-500',
}) {
  const baseId = useId();
  const current = value && typeof value === 'object' ? value : emptyReferralSource();
  const channel = current.channel || '';

  const hintId = `${baseId}-hint`;
  const channelErrorId = `${baseId}-channel-error`;
  const otherId = `${baseId}-other`;
  const otherErrorId = `${baseId}-other-error`;
  const pastErrorId = `${baseId}-past-error`;
  const pastLegendId = `${baseId}-past-legend`;

  const channelError = errors.channel;
  const otherError = errors.otherText;
  const pastError = errors.pastCustomerType;
  const hasError = Boolean(channelError || otherError || pastError);

  const pick = (key) => onChange(selectReferralChannel(current, key));

  // 16px native radios: the browser draws the selected dot in proportion and
  // centred, in the accent colour. Each sits in a one-line-tall wrapper (1lh of
  // the label's own font) so it centres on the label's FIRST line even when a
  // long label wraps; py-2 keeps a single-line row exactly 36px (min-h-9).
  const radioCls = cn(
    'h-4 w-4 shrink-0 cursor-pointer accent-9e-action dark:accent-9e-air',
    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-9e-action',
  );

  const otherInputProps = {
    id: otherId,
    type: 'text',
    value: current.otherText ?? '',
    maxLength: REFERRAL_OTHER_MAX_LENGTH,
    placeholder: REFERRAL_OTHER_PLACEHOLDER,
    onChange: (e) => onChange({ ...current, otherText: e.target.value }),
    'aria-invalid': otherError ? true : undefined,
    'aria-describedby': otherError ? otherErrorId : undefined,
    'aria-required': true,
  };

  return (
    <fieldset
      className={cn('min-w-0', className)}
      aria-describedby={[hintId, channelError ? channelErrorId : null].filter(Boolean).join(' ')}
      data-section="referral-source"
      data-error={hasError || undefined}
    >
      <legend className="w-full p-0">
        <span className={cn('flex items-center gap-3', legendClassName)}>
          {legendPrefix}
          <span>
            {REFERRAL_SOURCE_QUESTION}
            <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>
          </span>
        </span>
      </legend>
      <p id={hintId} className={hintClassName}>{REFERRAL_SOURCE_HINT}</p>

      <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
        {REFERRAL_CHANNELS.map((option, i) => (
          <label
            key={option.key}
            className={cn(
              'flex min-h-9 min-w-0 cursor-pointer items-start gap-2 py-2',
              option.key === REFERRAL_PAST_CUSTOMER && 'sm:col-span-2',
            )}
          >
            <span className={cn('flex h-[1lh] shrink-0 items-center', optionClassName)}>
              <input
                type="radio"
                name={`${baseId}-channel`}
                value={option.key}
                checked={channel === option.key}
                onChange={() => pick(option.key)}
                ref={i === 0 ? inputRef : undefined}
                aria-invalid={channelError ? true : undefined}
                aria-describedby={channelError ? channelErrorId : undefined}
                className={radioCls}
              />
            </span>
            <span className={cn('min-w-0', optionClassName)}>{option.label}</span>
          </label>
        ))}
      </div>

      {channelError && (
        <p id={channelErrorId} className={errorClassName}>{channelError}</p>
      )}

      {channel === REFERRAL_OTHER && (
        <div className="mt-3 rounded-[12px] bg-9e-brand/5 p-4 dark:bg-white/5">
          <label htmlFor={otherId} className={detailLabelClassName}>
            {REFERRAL_OTHER_LABEL}
            <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>
          </label>
          {inputClassName
            ? <input {...otherInputProps} className={inputClassName} />
            : <Input {...otherInputProps} />}
          {otherError && <p id={otherErrorId} className={errorClassName}>{otherError}</p>}
        </div>
      )}

      {channel === REFERRAL_PAST_CUSTOMER && (
        <div className="mt-3 rounded-[12px] bg-9e-brand/5 p-4 dark:bg-white/5">
          <fieldset className="min-w-0" aria-describedby={pastError ? pastErrorId : undefined}>
            <legend id={pastLegendId} className={cn('w-full p-0', detailLabelClassName)}>
              {PAST_CUSTOMER_QUESTION}
              <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>
            </legend>
            <div className="mt-1 space-y-1">
              {PAST_CUSTOMER_TYPES.map((option) => (
                <label key={option.key} className="flex min-h-9 cursor-pointer items-start gap-2 py-2">
                  <span className={cn('flex h-[1lh] shrink-0 items-center', optionClassName)}>
                    <input
                      type="radio"
                      name={`${baseId}-past`}
                      value={option.key}
                      checked={current.pastCustomerType === option.key}
                      onChange={() => onChange({ ...current, pastCustomerType: option.key })}
                      aria-invalid={pastError ? true : undefined}
                      aria-describedby={pastError ? pastErrorId : undefined}
                      className={radioCls}
                    />
                  </span>
                  <span className={cn('min-w-0', optionClassName)}>{option.label}</span>
                </label>
              ))}
            </div>
            {pastError && <p id={pastErrorId} className={errorClassName}>{pastError}</p>}
          </fieldset>
        </div>
      )}
    </fieldset>
  );
}

/** RHF's nested error object → the flat `{ channel, otherText, pastCustomerType }`. */
export function referralErrorsFromForm(error) {
  if (!error) return {};
  return {
    channel: error.channel?.message || error.message || undefined,
    otherText: error.otherText?.message || undefined,
    pastCustomerType: error.pastCustomerType?.message || undefined,
  };
}

/**
 * The react-hook-form adapter. Registers `referralSource` through
 * useController — so RHF's own focus-on-error reaches the first radio — and
 * writes through `setValue`, validating only once the form has been submitted
 * or an error is already showing (choosing อื่น ๆ must not shout "กรุณาระบุ"
 * before the customer can type, but answering must clear a shown error).
 */
export function ReferralSourceFormField({ control, setValue, name = 'referralSource', ...presentation }) {
  const { field, fieldState } = useController({ name, control });
  const { isSubmitted } = useFormState({ control });
  return (
    <ReferralSourceField
      {...presentation}
      value={field.value}
      inputRef={field.ref}
      errors={referralErrorsFromForm(fieldState.error)}
      onChange={(next) =>
        setValue(name, next, {
          shouldDirty: true,
          shouldTouch: true,
          // …or whenever an error is already showing, so answering clears it.
          shouldValidate: isSubmitted || Boolean(fieldState.error),
        })
      }
    />
  );
}

/**
 * Adds the FORM's half of the rule to any react-hook-form resolver: the
 * question must be answered. The server schemas accept a missing answer (see
 * lib/schemas/referralSource.js); the form does not. Errors land at
 * `referralSource.<field>`, so the form's existing error summary — which walks
 * the errors tree — lists them with every other message.
 */
export function withReferralSourceRequired(resolver, name = 'referralSource') {
  return async (values, context, options) => {
    const result = await resolver(values, context, options);
    const missing = referralSourceErrors(values?.[name], { required: true });
    if (!Object.keys(missing).length) return result;
    const own = Object.fromEntries(
      Object.entries(missing).map(([key, message]) => [key, { type: 'referralSource', message }]),
    );
    return {
      values: {},
      errors: { ...(result.errors ?? {}), [name]: { ...(result.errors?.[name] ?? {}), ...own } },
    };
  };
}
