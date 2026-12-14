import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { buildMasterclassSnapshot } from '@/lib/masterclass/msdbSnapshot';
import { msdbPutMasterclassSnapshot, MsdbSyncError } from '@/lib/api/msdb-write';

/**
 * Vercel Cron (vercel.json: minute 40 of every 3rd hour, offset from the
 * article sync at :20): send the active masterclass-course snapshot to MSDB.
 * Same contract as /api/cron/articles-msdb-sync.
 *
 * FAILS CLOSED: with CRON_SECRET unset every request gets a 503, because a
 * real call REPLACES MSDB's masterclass set.
 *
 *   GET ?dry=1  build only, send nothing
 *               → { dry, count, published, unpublished, sample, bytes }
 *   GET         build and send → MSDB's answer; MSDB non-2xx → 502
 *   0 items     → 200 { skipped } without calling MSDB (it refuses an empty
 *               snapshot with 409)
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function authorized(req, secret) {
  const got = Buffer.from(req.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function GET(req) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json({ error: 'CRON_SECRET is not configured' }, { status: 503 });
  }
  if (!authorized(req, cronSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const dry = new URL(req.url).searchParams.get('dry') === '1';

  let snapshot;
  try {
    snapshot = await buildMasterclassSnapshot();
  } catch (err) {
    console.error('[/api/cron/masterclass-msdb-sync] build failed', err);
    return NextResponse.json(
      { error: 'Snapshot build failed', message: err?.message ?? String(err) },
      { status: 500 }
    );
  }

  const count = snapshot.items.length;
  const bytes = Buffer.byteLength(JSON.stringify(snapshot), 'utf8');
  const published = snapshot.items.filter((it) => it.is_published).length;
  const unpublished = count - published;

  if (dry) {
    return NextResponse.json({ dry: true, count, published, unpublished, sample: snapshot.items[0] ?? null, bytes });
  }

  if (count === 0) {
    return NextResponse.json({ skipped: 'no active masterclass courses' });
  }

  try {
    const msdb = await msdbPutMasterclassSnapshot(snapshot);
    return NextResponse.json({ ok: true, count, published, unpublished, bytes, msdb_status: msdb.status, msdb: msdb.body });
  } catch (err) {
    console.error('[/api/cron/masterclass-msdb-sync] send failed', err);
    if (err instanceof MsdbSyncError) {
      return NextResponse.json(
        { error: 'MSDB rejected the snapshot', message: err.message, msdb_status: err.status, msdb: err.body },
        { status: 502 }
      );
    }
    return NextResponse.json(
      { error: 'Sync failed', message: err?.message ?? String(err) },
      { status: 502 }
    );
  }
}
