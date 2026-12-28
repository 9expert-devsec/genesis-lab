import mongoose from 'mongoose';

/**
 * One row per PRIVATE course that was (or is being) turned into a normal
 * course. Two jobs, deliberately in one row:
 *
 *   · THE ARCHIVE. `snapshot` is a full copy of the private_courses document —
 *     written before anything is sent to MSDB, and refreshed inside the same
 *     transaction that removes the document, so it is exactly what was
 *     removed. No other store fits: admin_audit_logs caps each field at 2 KB,
 *     and course_versions holds MSDB-shaped snapshots keyed by code.
 *
 *   · THE RESUME MARKER. `status` + `msdbId` are how a rerun knows that the
 *     MSDB course with this code was created BY THIS CONVERSION, so it resumes
 *     at the genesis step instead of creating again — and never adopts an MSDB
 *     course it did not make. See lib/courses/privateConvertPlan.
 *
 * TO RESTORE a converted course to private (by hand; there is no tool):
 * insert `snapshot` back into `private_courses` (it carries its original
 * `_id`), set the extension row's `upstreamId` back to `extensionBefore`'s
 * value, and delete the MSDB course. Order matters: resolveCourse asks
 * private_courses first, so re-inserting the private document is what moves
 * the public URLs back.
 */
const PrivateCourseConversionSchema = new mongoose.Schema(
  {
    privateId: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true },
    courseId: { type: String, required: true, trim: true, index: true },
    status: {
      type: String,
      enum: ['creating', 'created', 'converted', 'refused'],
      required: true,
    },
    msdbId: { type: String, default: '' },
    /** The MSDB body that was sent (course refs still codes). */
    payload: { type: mongoose.Schema.Types.Mixed, default: null },
    /** The admin's choices: isPublic, isInhouse, program, skills, publish. */
    choices: { type: mongoose.Schema.Types.Mixed, default: null },
    /** The full private_courses document. */
    snapshot: { type: mongoose.Schema.Types.Mixed, default: null },
    /** The extension row's `upstreamId` / `isPublished` before step 3, or null when there was no row. */
    extensionBefore: { type: mongoose.Schema.Types.Mixed, default: null },
    attemptAt: { type: Date, default: null },
    convertedAt: { type: Date, default: null },
    lastError: { type: String, default: '' },
    actor: {
      id: { type: String, default: '' },
      name: { type: String, default: '' },
    },
  },
  { timestamps: true, collection: 'private_course_conversions', minimize: false }
);

export const PrivateCourseConversion =
  mongoose.models.PrivateCourseConversion
  || mongoose.model('PrivateCourseConversion', PrivateCourseConversionSchema);

export default PrivateCourseConversion;
