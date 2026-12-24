import { requirePage } from '@/lib/rbac/guard';
import { getCareerPathRegistrations } from '@/lib/actions/career-path-registrations';
import { ReferralChannelChip } from '@/components/admin/ReferralChannelChip';
import { normaliseReferralChannel, withoutParams } from '@/lib/registrations/referralChannelFilter';
import { CareerPathRegistrationsClient } from './_components/CareerPathRegistrationsClient';

export const metadata = { title: 'Career Path Registrations' };
export const dynamic = 'force-dynamic';

const PATH = '/admin/career-path-registrations';

export default async function CareerPathRegistrationsPage({ searchParams }) {
  await requirePage('career_path_registrations');

  // ช่องทางที่รู้จัก — the one URL filter this list reads, from the marketing
  // report's links. Applied in the query and shown as a removable chip.
  const sp = (await searchParams) ?? {};
  const channel = normaliseReferralChannel(sp.channel);

  const { items, total } = await getCareerPathRegistrations({ limit: 50, channel });
  return (
    <>
      {channel && (
        <div className="mx-auto mb-4 max-w-7xl">
          <ReferralChannelChip channel={channel} removeHref={withoutParams(PATH, sp, ['channel'])} />
        </div>
      )}
      {/* Keyed on the filter: the client seeds its rows from this prop once,
          so a different filter must mount a fresh list rather than keep the
          previous one's rows. */}
      <CareerPathRegistrationsClient key={channel || 'all'} registrations={items} total={total} />
    </>
  );
}
