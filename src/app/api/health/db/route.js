/**
 * GET /api/health/db
 *
 * MongoDB health check for a status monitor (UptimeRobot or similar). PUBLIC on
 * purpose, so it says as little as possible:
 *   200 { status: 'ok' }     — connected and the ping answered
 *   503 { status: 'error' }  — anything else
 * No error message, stack, host, pool or timing in the body (it used to return
 * the raw error message and pool counts); the real error is logged server-side.
 * `Cache-Control: no-store` so a cached "ok" never masks an outage.
 */

import { dbConnect } from '@/lib/db/connect';
import mongoose from 'mongoose';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    await dbConnect();
    const ping = await mongoose.connection.db.admin().ping();
    if (ping?.ok !== 1) throw new Error(`ping returned ${JSON.stringify(ping)}`);
    return Response.json({ status: 'ok' }, { headers: NO_STORE });
  } catch (err) {
    console.error('[GET /api/health/db] database health check failed:', err?.message ?? err);
    return Response.json({ status: 'error' }, { status: 503, headers: NO_STORE });
  }
}
