import { useTranslation } from 'react-i18next';
import { formatCurrency, formatDate, localeFor } from '@shared/format';

/**
 * A booking paid by deposit (owner, 22 Dec 2026): under the amount due, what is left and when
 * it is due. Shows nothing when the full price is paid now.
 */
export function BookingLaterNote({
  later,
  laterMinor,
  currency,
}: {
  later: { amountMinor: number; dueDate: string } | null | undefined;
  /** The rest after a coupon, from the latest charge; else later.amountMinor. */
  laterMinor?: number | null;
  currency: string;
}) {
  const { t, i18n } = useTranslation();
  if (!later) return null;
  const amountMinor = laterMinor ?? later.amountMinor;
  if (!(amountMinor > 0)) return null;
  return (
    <p className="text-sm text-gray-600" data-testid="booking-later">
      {t('enrolment.booking_later', {
        amount: formatCurrency(amountMinor, currency, i18n.language),
        date: formatDate(`${later.dueDate}T12:00:00Z`, localeFor(i18n.language), { timeZone: 'UTC' }),
      })}
    </p>
  );
}
