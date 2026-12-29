import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { formatCalendarDay, formatCurrency, formatDate, localeFor } from '@shared/format';
import { currencyOf } from '@shared/currency';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';
import { Button } from '@/components/ui/button';
import { ShowMore } from '@/components/ui/show-more';
import { useTenant } from '@/hooks/useTenant';
import { RefundPaymentModal } from '@/features/finance/components/RefundPaymentModal';
import { PaymentReceiptBox } from '@/features/receipts/PaymentReceiptBox';
import { NoReceiptsTick } from '@/features/receipts/NoReceiptsTick';
import { ClientReceiptEmailChoice } from '@/features/receipts/ClientReceiptEmailChoice';
import { ClientReceiptLanguage } from '@/features/receipts/ClientReceiptLanguage';
import { ImportedPaymentReceipt } from '@/features/finance-admin/import/ImportedPaymentReceipt';
import type { StudentImportedIncome, StudentPayment } from '@/features/students/hooks/useStudentDetail';
import { newestPaymentFirst, type PaidRow } from '../lib/newestPayment';

const PAID_IN = new Set(['succeeded', 'partially_refunded', 'disputed']);

type Row = PaidRow & { key: string } & (
    | { payment: StudentPayment; imported?: undefined }
    | { imported: StudentImportedIncome; payment?: undefined }
  );

/**
 * Payments and receipts, near the top of a client's page (owner, 29 Dec 2026): the newest payment
 * with its receipt (Make, Open, Send), and every other payment with one press, earlier ones from the
 * studio's own sheet included.
 */
export function PersonPayments({
  client,
  noReceipts,
  payments,
  importedIncome,
  loading,
  failed,
  onRefunded,
}: {
  client: { id: string; email: string | null };
  /** Whose "No receipts sent, and no sign-in" tick it is, and whether it is on. Null until that is known. */
  noReceipts: { personId: string; on: boolean } | null;
  payments: StudentPayment[];
  importedIncome: StudentImportedIncome[];
  loading: boolean;
  /** The list couldn't be read: say so, never "No payments yet". */
  failed: boolean;
  onRefunded: () => void;
}) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const locale = localeFor(i18n.language);
  const [refundingId, setRefundingId] = useState<string | null>(null);

  // An imported payment whose receipt was made is also a payment here: shown once, as that payment.
  const shownAsPayment = new Set(payments.map((p) => p.id));
  const fromSheet = new Set(importedIncome.map((r) => r.payment_id).filter(Boolean));
  const rows = newestPaymentFirst<Row>([
    ...payments.map((payment) => ({
      key: `p:${payment.id}`,
      date: payment.paid_at,
      paidIn: payment.charge_type !== 'refund' && PAID_IN.has(payment.status),
      payment,
    })),
    ...importedIncome.filter((r) => !r.payment_id || !shownAsPayment.has(r.payment_id)).map((imported) => ({ key: `i:${imported.id}`, date: imported.income_date, paidIn: true, imported })),
  ]);

  const line = (amount: string, status: string, about: Array<string | null | undefined>, below?: ReactNode, paid = false) => (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className="font-semibold">{amount}</span>
        <span
          className={`shrink-0 rounded px-2 py-0.5 text-xs font-medium ${paid ? 'bg-success-light text-success' : 'bg-gray-100 text-gray-600'}`}
        >
          {status}
        </span>
      </div>
      <p className="text-gray-500" dir="auto">
        {about.filter(Boolean).join(' · ')}
      </p>
      {below}
    </>
  );

  const paymentRow = (p: StudentPayment) => {
    const refundable = p.charge_type !== 'refund' && (p.status === 'succeeded' || p.status === 'partially_refunded');
    const refunding = refundingId === p.id;
    return line(
      formatCurrency(p.total_amount_minor, p.currency, i18n.language),
      t(`finance.payment_status.${p.status}`, { defaultValue: p.status }),
      [
        p.description,
        fromSheet.has(p.id) ? t('finance.payment_history.from_spreadsheet') : null,
        p.payment_method ? t(`finance.payment_method.${p.payment_method}`, { defaultValue: '' }) : null,
        p.paid_at ? formatDate(p.paid_at, locale, { month: 'short', timeZone: STUDIO_TIME_ZONE }) : null,
      ],
      <>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <PaymentReceiptBox paymentId={p.id} />
          {refundable && !refunding && (
            <Button variant="ghost" size="sm" className="ms-auto" onClick={() => setRefundingId(p.id)}>
              {t('finance.refund_payment.open', { defaultValue: 'Refund' })}
            </Button>
          )}
        </div>
        {refunding && (
          <RefundPaymentModal
            paymentId={p.id}
            totalMinor={p.total_amount_minor}
            alreadyRefundedMinor={p.refund_amount_minor ?? 0}
            currency={p.currency}
            provider={p.provider}
            onRefunded={() => {
              onRefunded();
              setRefundingId(null);
            }}
            onCancel={() => setRefundingId(null)}
          />
        )}
      </>,
      p.charge_type !== 'refund' && p.status === 'succeeded',
    );
  };

  const importedRow = (r: StudentImportedIncome) =>
    line(
      formatCurrency(r.amount_minor, currencyOf(tenant?.currency), i18n.language),
      t('finance.payment_status.succeeded'),
      [r.job_name ?? r.description, t('finance.payment_history.from_spreadsheet'), formatCalendarDay(r.income_date, locale)],
      <ImportedPaymentReceipt row={r} client={client} noReceipts={noReceipts?.on} onChanged={onRefunded} />,
      true,
    );

  const item = (row: Row) => (
    <li key={row.key} className="space-y-1 py-2 text-sm" data-testid={row.imported ? 'imported-income' : 'client-payment'}>
      {row.payment ? paymentRow(row.payment) : importedRow(row.imported)}
    </li>
  );

  return (
    <section className="space-y-2" data-testid="client-payments">
      <h3 className="font-semibold text-gray-700">{t('pages.people.payments_receipts')}</h3>
      {loading ? (
        <p className="text-sm text-gray-500">{t('common.loading')}</p>
      ) : failed ? (
        <p role="alert" className="text-sm text-destructive">{t('pages.people.load_failed')}</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-gray-400">{t('finance.payment_history.empty', { defaultValue: 'No payments yet.' })}</p>
      ) : (
        <div className="space-y-2 rounded border border-gray-100 bg-white px-3 py-1.5">
          <ul>{item(rows[0])}</ul>
          {rows.length > 1 && (
            <div className="pb-1.5">
              <ShowMore label={t('pages.people.all_payments', { count: rows.length })} lessLabel={t('pages.people.show_less')}>
                <ul className="divide-y border-t">{rows.slice(1).map(item)}</ul>
              </ShowMore>
            </div>
          )}
        </div>
      )}
      {/* Who gets them is chosen where they are made and sent (owner, 29 Dec 2026). */}
      {noReceipts && <NoReceiptsTick target={{ personId: noReceipts.personId }} on={noReceipts.on} />}
      {noReceipts && <ClientReceiptEmailChoice personId={noReceipts.personId} hidden={noReceipts.on} />}
      {noReceipts && <ClientReceiptLanguage personId={noReceipts.personId} />}
    </section>
  );
}
