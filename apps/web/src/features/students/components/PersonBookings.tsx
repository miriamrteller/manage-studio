import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import type { BookFor } from '@/features/scheduling/components/BookForClientPanel';
import { bookingDiaryLink } from '@/features/scheduling/lib/diaryLink';
import type { AppointmentRow } from '@/features/scheduling/appointmentsService';
import { formatAppointmentWhen } from '@/features/scheduling/lib/formatAppointmentWhen';
import { ShowMore } from '@/components/ui/show-more';
import { ComingUpLabel } from '@/features/people/components/ComingUpLabel';
import { comingUp, type ComingUpFacts } from '@/features/people/lib/comingUp';

/** When a booking counts as coming up on the client's page. */
export const BOOKING_FACTS: ComingUpFacts<AppointmentRow> = {
  startsAt: (row) => row.booked_starts_at,
  over: () => false,
  cancelled: (row) => row.status === 'cancelled',
};

/**
 * A person's bookings (appointments): the next one, and the others with one press (owner, 29 Dec
 * 2026), with a link to the calendar.
 */
export function PersonBookings({
  bookings,
  failed,
  client,
}: {
  bookings: AppointmentRow[];
  failed: boolean;
  /** Filled in for them when Book is pressed. */
  client: BookFor;
}) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { first, ahead, rest, restIsPast } = comingUp(bookings, BOOKING_FACTS);

  const row = (booking: AppointmentRow) => (
    <li key={booking.id} className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 py-1.5">
      <Link to={bookingDiaryLink(booking.id, booking.booked_starts_at)} className="font-medium underline underline-offset-2">
        {booking.offering_name ?? '—'}
      </Link>
      <span className="text-gray-600">{formatAppointmentWhen(booking.booked_starts_at, i18n.language)}</span>
      <span className="text-gray-500">
        {t(`scheduling.appointments.status_${booking.status}`, { defaultValue: booking.status })}
      </span>
    </li>
  );

  return (
    <section className="space-y-2">
      <div className="flex justify-between items-center">
        <h3 className="font-semibold text-gray-700">{t('pages.people.bookings_section')}</h3>
        <span className="flex items-center gap-3">
          <Link to="/admin/bookings/diary" className="text-sm underline">
            {t('pages.people.open_calendar')}
          </Link>
          <Button variant="primary" size="sm" onClick={() => navigate('/admin/bookings/diary', { state: { bookFor: client } })}>
            {t('pages.people.book_button')}
          </Button>
        </span>
      </div>
      {failed ? (
        <p role="alert" className="text-sm text-destructive">{t('pages.people.load_failed')}</p>
      ) : !first ? (
        <p className="text-sm text-gray-500">{t('pages.people.no_bookings')}</p>
      ) : (
        <div className="space-y-2 rounded border border-gray-100 bg-white px-2 py-1.5">
          <ComingUpLabel ahead={ahead} dated />
          <ul className="text-sm">{row(first)}</ul>
          {rest.length > 0 && (
            <ShowMore
              label={restIsPast ? t('pages.people.past_bookings', { count: rest.length }) : t('pages.people.all_bookings', { count: bookings.length })}
              lessLabel={t('pages.people.show_less')}
            >
              <ul className="divide-y text-sm">{rest.map(row)}</ul>
            </ShowMore>
          )}
        </div>
      )}
    </section>
  );
}
