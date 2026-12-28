import { Megaphone } from 'lucide-react';
import { SectionCard, DL, DLRow } from './detailShell';
import { NOT_SPECIFIED_LABEL } from '@/lib/orNotSpecified';
import {
  REFERRAL_CHANNEL_ROW_LABEL,
  REFERRAL_SOURCE_QUESTION,
  referralSourceRows,
} from '@/lib/registration/referralSource';

/**
 * "รู้จัก 9Expert จากช่องทางใด" — what the CUSTOMER said, on the public/bundle
 * and in-house detail screens. Read-only: no แก้ไข, and no admin action writes
 * the field, so editing any other card leaves it as it was.
 *
 * Deliberately a SectionCard beside the customer's note, not a row in the
 * muted "ที่มา" card: that card is the automatic UTM / click record, and the
 * two must not read as one thing. A registration filed before the question
 * existed shows NOT_SPECIFIED_LABEL, the shared render-time placeholder.
 */
export function ReferralSourceCard({ referralSource }) {
  const rows = referralSourceRows(referralSource);
  return (
    <SectionCard icon={Megaphone} title={REFERRAL_SOURCE_QUESTION}>
      <DL>
        {rows
          ? rows.map((row) => <DLRow key={row.label} label={row.label} value={row.value} />)
          : <DLRow label={REFERRAL_CHANNEL_ROW_LABEL} value="" emptyHint={NOT_SPECIFIED_LABEL} />}
      </DL>
    </SectionCard>
  );
}
