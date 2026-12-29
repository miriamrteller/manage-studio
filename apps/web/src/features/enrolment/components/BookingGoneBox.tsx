import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';

/** The booking's time was let go, or the booking was cancelled: pick another time, never an error. */
export function BookingGoneBox({ why }: { why: 'gone' | 'cancelled' }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <div className="mx-auto max-w-lg space-y-4 p-6 text-center" role="status" data-testid="booking-gone">
      <h1 className="text-2xl font-bold">{t(`pages.enrol_pay.${why}_title`)}</h1>
      <p className="text-gray-600">{t(`pages.enrol_pay.${why}_body`)}</p>
      <Button variant="primary" className="w-full" onClick={() => navigate('/book')}>
        {t('scheduling.book.back_to_times')}
      </Button>
    </div>
  );
}
