/**
 * GET /api/admin/instructors?ids=id1,id2,id3
 *
 * Returns instructor docs for the given comma-separated ObjectId list.
 *
 * ADMIN ONLY (active admin session). It used to be a public read for
 * MasterclassDetailClient, but that client fetch was removed in 499186ba: the
 * public masterclass page now loads instructors server-side
 * (getInstructorsByIds in masterclass/[slug]/page.jsx). Nothing public calls
 * this route; the middleware covers /admin pages only, not /api/admin, so the
 * guard has to be here.
 */
import { NextResponse } from 'next/server';
import { dbConnect } from '@/lib/db/connect';
import Instructor from '@/models/Instructor';
import { getActiveSession } from '@/lib/auth/assertActiveAdmin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req) {
  const session = await getActiveSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const { searchParams } = new URL(req.url);
    const raw = searchParams.get('ids') ?? '';
    const ids = raw.split(',').map((s) => s.trim()).filter(Boolean);
    if (!ids.length) return NextResponse.json([]);

    await dbConnect();
    const docs = await Instructor.find({ _id: { $in: ids }, is_active: true })
      .select('name title image_url specialties bio')
      .lean();
    return NextResponse.json(JSON.parse(JSON.stringify(docs)));
  } catch (err) {
    console.error('[GET /api/admin/instructors]', err);
    return NextResponse.json({ error: 'Failed' }, { status: 500 });
  }
}
