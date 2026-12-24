import mongoose from 'mongoose';

/**
 * "รู้จัก 9Expert จากช่องทางใด" — the customer's own answer. ONE schema for all
 * four registration collections, so the field has one name and one shape.
 *
 * KEYS ONLY. Labels live in src/lib/registration/referralSource.js and are
 * applied at read time. Written once at create, by the server, after the same
 * module validated and cleaned it; no admin action writes it.
 *
 * No defaults and not required: a registration filed before the question
 * existed — or from a tab opened before it — has NO `referralSource` key, and
 * `referralSource == null` reads exactly that. Not `attribution` (automatic
 * UTM data, shown as "ที่มา") and not `source` (the system's channel marker).
 */
export const ReferralSourceSchema = new mongoose.Schema(
  {
    channel:          { type: String },
    otherText:        { type: String, trim: true, maxlength: 100 },
    pastCustomerType: { type: String },
  },
  { _id: false },
);
