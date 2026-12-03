/**
 * /api/admin/2fa/verify
 *
 * Generic OTP verification utility. NOT used by the login flow — the
 * login gate happens inside the credentials provider so no session is
 * granted before OTP is verified. This route is kept for future
 * sensitive-operation step-up flows (e.g., re-confirm before a
 * destructive admin action).
 *
 * Because it is a step-up check, it REQUIRES an active admin session and
 * verifies the code for THAT admin only — a caller-supplied `email` is
 * ignored. (It used to accept any email with no session: an unthrottled
 * TOTP oracle for every admin account.)
 *
 * Attempt limit: 5 attempts per admin per 15 minutes, stored on the Admin
 * document (lib/auth/totpAttemptLimit.js). The 6th attempt inside the window
 * is refused with 429 before the code is checked — even a correct code.
 */

import { NextResponse } from 'next/server';
import { dbConnect } from '@/lib/db/connect';
import Admin from '@/models/Admin';
import { verifyTotp } from '@/lib/totp';
import { getActiveSession } from '@/lib/auth/assertActiveAdmin';
import {
  clearedTotpAttempts,
  reserveTotpAttempt,
  totpAttemptFilter,
} from '@/lib/auth/totpAttemptLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req) {
  const session = await getActiveSession();
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const { token } = body ?? {};
  if (!token) {
    return NextResponse.json({ error: 'Missing token' }, { status: 400 });
  }

  await dbConnect();
  const email = session.user.email;
  const admin = await Admin.findOne({ email })
    .select('+totpSecret totpEnabled totpFailCount totpFailWindowStart')
    .lean();

  if (!admin || !admin.totpEnabled || !admin.totpSecret) {
    return NextResponse.json(
      { error: '2FA not configured' },
      { status: 400 }
    );
  }

  // Reserve the attempt BEFORE checking the code (compare-and-set on the
  // stored counter), so a burst of parallel requests cannot pass the cap.
  const attempt = await reserveTotpAttempt({
    read: async () => {
      const cur = await Admin.findById(admin._id)
        .select('totpFailCount totpFailWindowStart')
        .lean();
      return { count: cur?.totpFailCount ?? null, windowStart: cur?.totpFailWindowStart ?? null };
    },
    compareAndSet: async (prev, next) => {
      const r = await Admin.updateOne({ _id: admin._id, ...totpAttemptFilter(prev) }, { $set: next });
      return r.modifiedCount === 1;
    },
  });
  if (!attempt.allowed) {
    return NextResponse.json(
      { error: 'Too many attempts' },
      { status: 429, headers: { 'Retry-After': String(Math.ceil((attempt.retryAfterMs ?? 0) / 1000)) } }
    );
  }

  if (!verifyTotp(token, admin.totpSecret)) {
    return NextResponse.json({ error: 'Invalid OTP' }, { status: 401 });
  }

  await Admin.updateOne(
    { _id: admin._id },
    { $set: { totpVerifiedAt: new Date(), ...clearedTotpAttempts() } }
  );

  return NextResponse.json({ ok: true });
}
