import { useTranslation } from 'react-i18next';
import { useTenant } from '@/hooks/useTenant';
import { ClientBookingChange } from '@/features/jobs/components/ClientBookingChange';
import { formatAppointmentWhen } from '@/features/scheduling/lib/formatAppointmentWhen';
import { DEFAULT_LATE_CANCEL_HOURS } from '@shared/bookingChange';
import type { AppointmentCalendarDetails } from '@shared/checkout';

/** What the client needs to change this booking from its own page. */
export interface ManageBooking {
  engagementId: string;
  offeringId: string;
  status: string;
  token: string;
  onChanged: (result: 'moved' | 'cancelled') => void | Promise<unknown>;
}

/**
 * A confirmed booking (owner, 29 Dec 2026, drawing 5): when, where, the video call, what they
 * picked, and "Change the time" / "Cancel booking" with no sign-in.
 */
export function BookedDetails({ appointment, manage }: { appointment: AppointmentCalendarDetails; manage?: ManageBooking | null }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const line = 'space-y-0.5';
  // The server says until when; the panel works in hours before the start.
  const hoursBefore = appointment.changeUntil
    ? Math.max(0, (new Date(appointment.startsAt).getTime() - new Date(appointment.changeUntil).getTime()) / 3_600_000)
    : DEFAULT_LATE_CANCEL_HOURS;

  return (
    <div className="space-y-4 text-start" data-testid="booked-details">
      <dl className="space-y-3 rounded-lg border border-gray-200 bg-white p-4 text-sm">
        <div className={line}>
          <dt className="font-semibold">{t('pages.enrol_pay.booked_when')}</dt>
          <dd>{formatAppointmentWhen(appointment.startsAt, i18n.language)}</dd>
        </div>
        {(appointment.location || appointment.videoLink) && (
          <div className={line}>
            <dt className="font-semibold">{t('pages.enrol_pay.booked_where')}</dt>
            {appointment.location && <dd dir="auto">{appointment.location}</dd>}
            {appointment.videoLink && (
              <dd>
                <a className="font-medium underline" href={appointment.videoLink} target="_blank" rel="noreferrer">
                  {t('pages.enrol_pay.booked_video')}
                </a>
              </dd>
            )}
          </div>
        )}
        {appointment.answer && (
          <div className={line}>
            <dt className="font-semibold" dir="auto">{appointment.answer.question}</dt>
            <dd dir="auto">{appointment.answer.answer}</dd>
          </div>
        )}
      </dl>
      {appointment.prepare && (
        <div className="space-y-0.5 rounded-lg bg-muted p-4 text-sm">
          <p className="font-semibold">{t('pages.enrol_pay.booked_prepare')}</p>
          <p dir="auto">{appointment.prepare}</p>
        </div>
      )}
      {manage && appointment.changeUntil && tenant?.subdomain && (
        <div className="text-sm">
          <ClientBookingChange
            booking={{
              engagementId: manage.engagementId,
              offeringId: manage.offeringId,
              status: manage.status,
              startsAt: appointment.startsAt,
            }}
            subdomain={tenant.subdomain}
            lateCancelHours={hoursBefore}
            refundOnCancel={appointment.refundOnCancel === true}
            token={manage.token}
            onChanged={manage.onChanged}
          />
        </div>
      )}
    </div>
  );
}
