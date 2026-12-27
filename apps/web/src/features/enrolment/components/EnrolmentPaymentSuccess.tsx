import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { AddToCalendarActions } from '@/features/scheduling/components/AddToCalendarActions';
import { formatAppointmentWhen } from '@/features/scheduling/lib/formatAppointmentWhen';
import { PaymentSuccessful, type PaidFacts } from '@/features/card-payments/PaymentSuccessful';
import type { AppointmentCalendarDetails } from '@shared/checkout';

interface EnrolmentPaymentSuccessProps {
  appointment?: AppointmentCalendarDetails | null;
  /** The class or service paid for. */
  what?: string | null;
  /**
   * The settled payment. With `paidAt` the page was opened after paying ("Paid on …");
   * without it the client has just paid ("Your payment has gone through").
   * Null: confirmed with nothing paid here (a free class, or the studio confirmed it).
   */
  paid: PaidFacts | null;
  onClose: () => void;
  closeLabel: string;
}

/**
 * The end of a class or booking payment. Bug 24 Dec 2026: this said "This enrolment has already
 * been paid" to someone who had just paid. It now uses the one shared "Payment successful" screen,
 * and only says a payment went through when there is one.
 */
export function EnrolmentPaymentSuccess({
  appointment,
  what,
  paid,
  onClose,
  closeLabel,
}: EnrolmentPaymentSuccessProps) {
  const { t, i18n } = useTranslation();

  const calendarEvent = appointment
    ? {
        title: appointment.serviceName,
        startsAt: appointment.startsAt,
        endsAt: appointment.endsAt,
        location: appointment.location,
        description: appointment.schoolName
          ? t('scheduling.book.calendar_event_description', { schoolName: appointment.schoolName })
          : undefined,
      }
    : null;

  const actions = (
    <>
      {appointment && (
        <p className="font-medium text-gray-800">{formatAppointmentWhen(appointment.startsAt, i18n.language)}</p>
      )}
      {calendarEvent && <AddToCalendarActions event={calendarEvent} />}
      <Button variant="primary" className="w-full" onClick={onClose}>
        {closeLabel}
      </Button>
    </>
  );

  // Nothing was paid here (free, or the studio confirmed it): no payment claim.
  if (!paid) {
    return (
      <div className="max-w-lg mx-auto p-6 space-y-4 text-center">
        <h1 className="text-2xl font-bold">{t('pages.enrol_pay.confirmed_title')}</h1>
        <p className="text-gray-600">
          {appointment ? t('pages.enrol_pay.appointment_confirmed') : t('pages.enrol_pay.confirmed_desc')}
        </p>
        {actions}
      </div>
    );
  }

  return (
    <div className="p-4">
      <PaymentSuccessful
        state="paid"
        what={what ?? appointment?.serviceName ?? null}
        paid={paid}
        note={appointment ? t('pages.enrol_pay.appointment_confirmed') : undefined}
      >
        {actions}
      </PaymentSuccessful>
    </div>
  );
}
