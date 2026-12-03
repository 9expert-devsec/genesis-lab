import mongoose from 'mongoose';

/**
 * One fixed-window rate-limit counter (lib/security/rateLimit.js).
 *
 * `_id` is `<bucket>:<sha256 of the key>:<window start ms>` — unique by
 * construction, so the atomic upsert needs no extra unique index, and no raw
 * IP or email is ever stored.
 *
 * TTL: MongoDB deletes the document once `expiresAt` (the window's end) has
 * passed. The index is declared here and built by Mongoose autoIndex (left at
 * its default — on — by lib/db/connect.js), the same way ArticleView's
 * indexes are.
 */
const RateLimitCounterSchema = new mongoose.Schema(
  {
    _id:       { type: String },
    count:     { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false, collection: 'rate_limits' }
);

RateLimitCounterSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.models.RateLimitCounter ||
  mongoose.model('RateLimitCounter', RateLimitCounterSchema);
