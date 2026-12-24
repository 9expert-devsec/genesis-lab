import Link from 'next/link';
import { X } from 'lucide-react';
import { referralChannelChipLabel } from '@/lib/registrations/referralChannelFilter';

/**
 * The visible, removable chip for a list's ช่องทางที่รู้จัก filter. Renders
 * nothing when no channel is set. Stateless: the value comes from the URL
 * (read by the page) and removal is a plain link to the same URL without it.
 */
export function ReferralChannelChip({ channel, removeHref }) {
  const label = referralChannelChipLabel(channel);
  if (!label) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" data-filter-chip="channel">
      <span className="inline-flex items-center gap-1.5 rounded-full border border-9e-action/30 bg-9e-action/10 py-1 pl-3 pr-1 text-xs font-medium text-9e-action dark:border-9e-air/30 dark:bg-9e-air/10 dark:text-9e-air">
        {label}
        <Link
          href={removeHref}
          scroll={false}
          aria-label={`ล้างตัวกรอง ${label}`}
          className="inline-flex h-5 w-5 items-center justify-center rounded-full hover:bg-9e-action/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-9e-action dark:hover:bg-9e-air/20"
        >
          <X className="h-3 w-3" aria-hidden="true" />
        </Link>
      </span>
    </div>
  );
}
