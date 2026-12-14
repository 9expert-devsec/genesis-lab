import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readSource } from '../sourceScan.mjs';
import {
  MASTERCLASS_SNAPSHOT_FILTER,
  assembleMasterclassSnapshot,
  toMasterclassSnapshotItem,
} from '@/lib/masterclass/msdbSnapshot';
import { SITE_URL } from '@/lib/seo/siteUrl';

/**
 * The masterclass-course snapshot genesis sends to MSDB
 * (src/lib/masterclass/msdbSnapshot.js): the field mapping, the URL, and
 * which courses are included.
 */

const DOC = {
  _id: { toString: () => '6a3212236f20c8488c24fa65' },
  slug: 'mas-ai-dmc',
  course_code: 'MAS-AI-DMC',
  title_th: 'AI สำหรับการตลาดดิจิทัล',
  subtitle_th: 'จากไอเดียสู่แคมเปญ',
  cover_image_url: 'https://res.cloudinary.com/x/image/upload/v1/cover.webp',
  level: 'intermediate',
  duration_days: 2,
  duration_hours: 14,
  is_published: true,
  display_order: 3,
  updatedAt: new Date('2026-12-01T03:04:05.000Z'),
  // Fields the snapshot must NOT carry:
  description_html: '<p>long</p>',
  license_options: { enabled: true },
  is_active: true,
};

test('field mapping matches the item shape MSDB validates, and nothing else', () => {
  const item = toMasterclassSnapshotItem(DOC);
  assert.deepEqual(item, {
    masterclass_id: '6a3212236f20c8488c24fa65',
    title: 'AI สำหรับการตลาดดิจิทัล',
    slug: 'mas-ai-dmc',
    course_code: 'MAS-AI-DMC',
    subtitle: 'จากไอเดียสู่แคมเปญ',
    url: `${SITE_URL.replace(/\/+$/, '')}/masterclass/mas-ai-dmc`,
    cover_url: 'https://res.cloudinary.com/x/image/upload/v1/cover.webp',
    level: 'intermediate',
    duration_days: 2,
    duration_hours: 14,
    is_published: true,
    display_order: 3,
    content_updated_at: '2026-12-01T03:04:05.000Z',
  });
});

test('url is the canonical public detail URL: absolute, /masterclass/<slug>, slug percent-encoded', () => {
  const { url } = toMasterclassSnapshotItem({ ...DOC, slug: 'มาสเตอร์ คลาส' });
  assert.match(url, /^https?:\/\/[^/]+\/masterclass\/[^/\s]+$/);
  assert.ok(url.endsWith(`/masterclass/${encodeURIComponent('มาสเตอร์ คลาส')}`));
  assert.doesNotMatch(url, /\s/);
});

test('unpublished courses are included and marked; missing values become safe defaults', () => {
  const item = toMasterclassSnapshotItem({ _id: 'abc', slug: 's', title_th: 'T', is_published: false });
  assert.equal(item.is_published, false);
  assert.equal(item.subtitle, '');
  assert.equal(item.cover_url, '');
  assert.equal(item.duration_days, null);
  assert.equal(item.display_order, 0);
  assert.equal(item.content_updated_at, null);
});

test('the query selects every ACTIVE course — published and unpublished, never inactive', () => {
  assert.deepEqual({ ...MASTERCLASS_SNAPSHOT_FILTER }, { is_active: true });
  assert.equal('is_published' in MASTERCLASS_SNAPSHOT_FILTER, false, 'unpublished courses would be dropped');
  const { code } = readSource('src/lib/masterclass/msdbSnapshot.js');
  assert.match(code, /MasterclassCourse\.find\(MASTERCLASS_SNAPSHOT_FILTER\)/);
});

test('assemble: { synced_at, items } with one item per course', () => {
  const now = new Date('2026-12-14T00:00:00.000Z');
  const snap = assembleMasterclassSnapshot([DOC, { ...DOC, _id: 'x2', is_published: false }], now);
  assert.equal(snap.synced_at, '2026-12-14T00:00:00.000Z');
  assert.equal(snap.items.length, 2);
  assert.deepEqual(snap.items.map((i) => i.is_published), [true, false]);
});

test('the cron route fails closed, skips an empty snapshot, and is scheduled at :40 every 3h', () => {
  const { code } = readSource('src/app/api/cron/masterclass-msdb-sync/route.js');
  assert.match(code, /if \(!cronSecret\) \{\s*return NextResponse\.json\(\{ error: 'CRON_SECRET is not configured' \}, \{ status: 503 \}\);/);
  const empty = code.indexOf('if (count === 0)');
  const send = code.indexOf('msdbPutMasterclassSnapshot(snapshot)');
  assert.ok(empty !== -1 && send !== -1 && empty < send, 'an empty snapshot would reach MSDB');
  assert.ok(code.indexOf('if (dry)') < send, 'dry run would send');
  const crons = JSON.parse(readFileSync('vercel.json', 'utf8')).crons;
  assert.deepEqual(crons.find((c) => c.path === '/api/cron/masterclass-msdb-sync'), { path: '/api/cron/masterclass-msdb-sync', schedule: '40 */3 * * *' });
  assert.deepEqual(crons.find((c) => c.path === '/api/cron/articles-msdb-sync'), { path: '/api/cron/articles-msdb-sync', schedule: '20 */3 * * *' });
});

test('the sender fails closed without its own key', () => {
  const { code } = readSource('src/lib/api/msdb-write.js');
  const at = code.indexOf('export async function msdbPutMasterclassSnapshot(');
  assert.notEqual(at, -1);
  const body = code.slice(at, at + 600);
  assert.match(body, /process\.env\.MSDB_MASTERCLASS_SYNC_KEY/);
  assert.match(body, /if \(!syncKey\) \{\s*throw new Error/);
  assert.match(code.slice(at), /'\/masterclass-courses\/sync'/);
});
