import { useTranslation } from 'react-i18next';
import { DEFAULT_LATE_CANCEL_HOURS } from '@shared/bookingChange';

/** "Cancel any time before it starts and you get everything back", only where the studio promises it. */
export function BookingCancelRule({ refunds, lateCancelHours }: { refunds: boolean; lateCancelHours?: number | null }) {
  const { t } = useTranslation();
  if (!refunds) return null;
  const hours = lateCancelHours ?? DEFAULT_LATE_CANCEL_HOURS;
  return (
    <p className="text-sm text-gray-600" data-testid="booking-cancel-rule">
      {hours === 0 ? t('scheduling.book.refund_any_time') : t('scheduling.book.refund_until', { count: hours })}
    </p>
  );
}
