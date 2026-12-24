import { z } from 'zod';
import { HONEYPOT_FIELD } from '@/lib/security/honeypot';

/**
 * POST /api/masterclass/register — the body ALLOW-LIST (security round 2, F8).
 *
 * STRIP mode (zod's default): any top-level key not listed here is dropped
 * before the route reads the body. The list is EXACTLY what
 * MasterclassRegisterClient sends today (its `payload`, plus `attribution`
 * from withAttribution) and the honeypot.
 *
 * Values are `z.any()` ON PURPOSE. This is a paying flow and the route already
 * checks what it needs (batchId + an email, the batch's status, the quote
 * gate), with Mongoose validating the nested shapes on create. Typing the
 * values here would add NEW refusals a real customer could hit; the job of
 * this schema is the key list only. test/pure/masterclassRegisterSchema runs
 * the real client payload through it and asserts nothing the model stores is
 * dropped.
 */
export const MASTERCLASS_REGISTER_KEYS = Object.freeze([
  'batchId',
  'coordinator',
  'attendee',
  'attendees',
  'attendeesCount',
  'attendeesListProvided',
  'license_scope',
  'license_choice',
  'license_level',
  'license_detail',
  'license_per_attendee',
  'request_invoice',
  'invoice',
  'notes',
  // รู้จัก 9Expert จากช่องทางใด. The ONE key the route does check: a present but
  // invalid answer is refused there, a missing one is accepted (old tabs).
  'referralSource',
  'method',
  'consent',
  'attribution',
  HONEYPOT_FIELD,
]);

export const masterclassRegisterSchema = z
  .object(Object.fromEntries(MASTERCLASS_REGISTER_KEYS.map((k) => [k, z.any().optional()])))
  .strip();
