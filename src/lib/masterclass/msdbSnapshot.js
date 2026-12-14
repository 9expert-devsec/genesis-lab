import 'server-only';
import { dbConnect } from '@/lib/db/connect';
import MasterclassCourse from '@/models/MasterclassCourse';
import { masterclassCanonicalUrl } from '@/lib/masterclass/masterclassUrl';

/**
 * The masterclass-course snapshot genesis sends to MSDB
 * (PUT /api/ai/masterclass-courses/sync, see msdbPutMasterclassSnapshot in
 * lib/api/msdb-write.js). Mirrors lib/articles/msdbSnapshot.js.
 *
 * A FULL SNAPSHOT, not a diff: MSDB replaces its set with `items` (a course
 * missing here is deleted there), and refuses an empty snapshot with 409 — the
 * cron route skips the send when there is nothing to send.
 *
 * EVERY ACTIVE COURSE, PUBLISHED OR NOT. The media team prepares content for a
 * masterclass before it goes public, so MSDB needs the unpublished ones too;
 * `is_published` tells consumers which is which. `url` is the course's
 * canonical public address either way — for an unpublished course it 404s
 * until the course is published (the public page serves `is_published: true`
 * only, lib/masterclass/getMasterclass.js).
 *
 * Split in two on purpose, like the article snapshot: `toMasterclassSnapshotItem`
 * / `assembleMasterclassSnapshot` are pure (documents in, JSON out);
 * `buildMasterclassSnapshot` is the only part that reads the database.
 */

/** The course fields the snapshot reads. Nothing else is fetched. */
export const MASTERCLASS_SNAPSHOT_FIELDS =
  '_id slug course_code title_th subtitle_th cover_image_url level duration_days duration_hours is_published display_order updatedAt';

/** Which courses go to MSDB: every active one, published or not. */
export const MASTERCLASS_SNAPSHOT_FILTER = Object.freeze({ is_active: true });

const iso = (d) => (d ? new Date(d).toISOString() : null);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * One course document (lean) → one snapshot item, in the shape MSDB validates.
 * `url` comes from the SAME helper the site's canonical tag and JSON-LD use
 * (masterclassCanonicalUrl → lib/seo/siteUrl's SITE_URL, the origin the
 * article snapshot also uses), with the slug percent-encoded as the article
 * snapshot does so the stored URL is byte-safe.
 */
export function toMasterclassSnapshotItem(doc) {
  const slug = String(doc.slug ?? '');
  return {
    masterclass_id: String(doc._id),
    title: doc.title_th ?? '',
    slug,
    course_code: doc.course_code ?? '',
    subtitle: doc.subtitle_th ?? '',
    url: masterclassCanonicalUrl(encodeURIComponent(slug)),
    cover_url: doc.cover_image_url ?? '',
    level: doc.level ?? '',
    duration_days: num(doc.duration_days),
    duration_hours: num(doc.duration_hours),
    is_published: doc.is_published === true,
    display_order: num(doc.display_order) ?? 0,
    content_updated_at: iso(doc.updatedAt),
  };
}

/** Course documents → `{ synced_at, items }`. */
export function assembleMasterclassSnapshot(courses, now = new Date()) {
  return {
    synced_at: now.toISOString(),
    items: courses.map((c) => toMasterclassSnapshotItem(c)),
  };
}

/**
 * The snapshot, read from the database. READ-ONLY.
 * @param {{ now?: Date }} [opts]
 * @returns {Promise<{ synced_at: string, items: object[] }>}
 */
export async function buildMasterclassSnapshot({ now = new Date() } = {}) {
  await dbConnect();
  const courses = await MasterclassCourse.find(MASTERCLASS_SNAPSHOT_FILTER)
    .select(MASTERCLASS_SNAPSHOT_FIELDS)
    .sort({ display_order: 1, _id: 1 })
    .lean();
  return assembleMasterclassSnapshot(courses, now);
}
