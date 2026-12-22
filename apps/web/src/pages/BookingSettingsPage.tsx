import { studioBooksTimes } from '@shared/packageBooking';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { FEATURES } from '@shared/index';
import { useTenant } from '@/hooks/useTenant';
import { useHasFeature } from '@/hooks/useHasFeature';
import { useWorkModes } from '@/hooks/useWorkModes';
import { BlockedTimesEditor } from '@/features/scheduling/components/BlockedTimesEditor';
import { BookingHoursSection } from '@/features/scheduling/components/BookingHoursSection';
import { GoogleCalendarSettings } from '@/features/scheduling/components/GoogleCalendarSettings';

/**
 * Bookings › Diary › Booking settings (owner, 21 Dec 2026: Diary and bookings plan, phase 2).
 * What used to sit at the bottom of the Diary: booking hours (when clients book time slots),
 * days off, and Google Calendar. All already filled in, so it is only opened to change something.
 */
export default function BookingSettingsPage() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const modes = useWorkModes();
  const { hasAnyFeature } = useHasFeature();
  const canView = hasAnyFeature([
    FEATURES.billing.quotes,
    FEATURES.scheduling.clientBooking,
    FEATURES.scheduling.adminBooking,
  ]);
  // The same rule as the Diary and the Book page: time slots without Projects.
  const isReleasedFn = useIsReleased();
  const showHours = studioBooksTimes(modes, isReleasedFn('package_booking_mode'));

  if (!canView) {
    return (
      <div className="max-w-4xl space-y-2 p-2">
        <h1 className="text-3xl font-bold">{t('scheduling.diary2.settings')}</h1>
        <p className="text-gray-600">{t('scheduling.diary.not_used')}</p>
      </div>
    );
  }

  return (
    <div className="max-w-4xl space-y-8 p-2">
      <div className="space-y-1">
        <Link to="/admin/bookings/diary" className="text-sm underline">
          {t('scheduling.diary2.back_to_diary')}
        </Link>
        <h1 className="text-3xl font-bold">{t('scheduling.diary2.settings')}</h1>
      </div>
      {showHours && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold">{t('scheduling.diary.hours_title')}</h2>
          <p className="text-sm text-gray-500">{t('scheduling.diary.hours_hint')}</p>
          <BookingHoursSection />
        </section>
      )}
      {tenant?.id && <BlockedTimesEditor tenant={tenant as never} takesRequests={modes.projects} />}
      <GoogleCalendarSettings />
    </div>
  );
}
