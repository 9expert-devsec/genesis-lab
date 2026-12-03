/**
 * /api/admin/2fa/status
 *
 * "Does this admin have 2FA enabled?" Note: the actual login flow does NOT
 * depend on this endpoint; the credentials provider gates 2FA itself by
 * throwing a typed error when an OTP is missing (LoginForm resubmits with the
 * code).
 *
 * REQUIRES an active admin session and answers for THAT admin only; a
 * caller-supplied `email` is ignored. It used to answer for any email with no
 * session, which let anyone enumerate the admin table.
 */

import { NextResponse } from 'next/server';
import { dbConnect } from '@/lib/db/connect';
import Admin from '@/models/Admin';
import { getActiveSession } from '@/lib/auth/assertActiveAdmin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST() {
  const session = await getActiveSession();
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  await dbConnect();
  const admin = await Admin.findOne({ email: session.user.email }).select('totpEnabled').lean();
  return NextResponse.json({ totpEnabled: admin?.totpEnabled ?? false });
}
