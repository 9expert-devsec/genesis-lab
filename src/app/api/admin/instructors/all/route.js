/**
 * GET /api/admin/instructors/all
 * Returns the instructors the Masterclass course form may pick
 * (MasterclassCourseFormClient, the only caller): shown-everywhere ones AND
 * Masterclass-only guest instructors, with the flag so the form can badge
 * them. Never the unpublished ones. ADMIN ONLY: the middleware covers /admin
 * pages, not /api/admin, so the session check has to be here.
 */
import { NextResponse } from 'next/server';
import { dbConnect } from '@/lib/db/connect';
import Instructor from '@/models/Instructor';
import { getActiveSession } from '@/lib/auth/assertActiveAdmin';
import { masterclassPickerFilter } from '@/lib/instructors/instructorVisibility';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await getActiveSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    await dbConnect();
    const docs = await Instructor.find(masterclassPickerFilter())
      .select('name title image_url specialties is_active masterclass_only')
      .sort({ display_order: 1 })
      .lean();
    return NextResponse.json(JSON.parse(JSON.stringify(docs)));
  } catch (err) {
    console.error('[GET /api/admin/instructors/all]', err);
    return NextResponse.json([], { status: 200 });
  }
}
