import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { PaymentLogRow } from '@shared/schemas';
import { bookingDiaryLink } from '@/features/scheduling/lib/diaryLink';

/** Pure: the page of what a payment was for: a project's own page, or the booking in the Diary. */
export function paidForPath(engagement: PaymentLogRow['engagement']): { path: string; kind: 'project' | 'booking' } | null {
  if (!engagement) return null;
  if ([engagement.job_details].flat().some(Boolean)) return { path: `/admin/projects/${engagement.id}`, kind: 'project' };
  if (engagement.booked_starts_at) return { path: bookingDiaryLink(engagement.id, engagement.booked_starts_at), kind: 'booking' };
  return null;
}

/** "Open the shoot" or "Open the diary" for a payment; nothing for a class (the client's page has it). */
export function PaidForLink({ engagement }: { engagement: PaymentLogRow['engagement'] }) {
  const { t } = useTranslation();
  const to = paidForPath(engagement);
  if (!to) return null;
  return (
    <Link to={to.path} className="underline underline-offset-2" onClick={(e) => e.stopPropagation()}>
      {t(to.kind === 'project' ? 'scheduling.diary2.open_project' : 'home.coming_up.open_diary')}
    </Link>
  );
}
