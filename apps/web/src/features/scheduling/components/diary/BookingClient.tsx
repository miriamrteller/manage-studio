import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { Tenant } from '@shared/schemas';
import { useWorkModes } from '@/hooks/useWorkModes';
import { ClientMoneyButtons } from '@/features/client-actions/ClientMoneyButtons';
import { ContactButtons } from '@/features/client-actions/ContactButtons';
import { personPagePath } from '@/features/people/lib/personPagePath';
import { PaymentReceiptBox } from '@/features/receipts/PaymentReceiptBox';
import { AppointmentsService, type AppointmentRow } from '@/features/scheduling/appointmentsService';
import { queryKeys } from '@/lib/queryKeys';

/**
 * Who a booking in the Diary is for, and what can be done for them right there (owner, 29 Dec
 * 2026): their name opens their page, then Call, WhatsApp and Email; waiting for payment, Ask for
 * a payment; paid, the receipt. A project opens with one press.
 */
export function BookingClient({ tenant, row }: { tenant: Tenant; row: AppointmentRow }) {
  const { t } = useTranslation();
  const { projects } = useWorkModes();
  const name = row.client_name ?? '';
  const { data: paid = [] } = useQuery({
    queryKey: queryKeys.bookingPayments(tenant.id, row.id),
    queryFn: () => AppointmentsService.receivedPayments(tenant, row.id),
  });
  return (
    <div className="space-y-2" data-testid="booking-client">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {row.person_id && name ? (
          <Link to={personPagePath(row.person_id)} className="font-medium underline underline-offset-2" dir="auto">
            {name}
          </Link>
        ) : (
          <span dir="auto">{name || '—'}</span>
        )}
        {projects && (
          <Link to={`/admin/projects/${row.id}`} className="underline underline-offset-2">
            {t('scheduling.diary2.open_project')}
          </Link>
        )}
      </p>
      <ContactButtons name={name} phone={row.client_phone} email={row.client_email} personIds={row.person_id ? [row.person_id] : undefined} />
      {row.status === 'pending_payment' && row.person_id && (
        <ClientMoneyButtons person={{ id: row.person_id, name }} engagementId={row.id} record={false} askVariant="primary" />
      )}
      {paid.map((id) => (
        <PaymentReceiptBox key={id} paymentId={id} />
      ))}
    </div>
  );
}
