import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { PaymentReceiptBox } from './PaymentReceiptBox';
import { dismissReceiptLater, useJustRecorded } from './justRecorded';

/**
 * Straight after a payment is recorded with "Make it later" (owner, 29 Dec 2026): its receipt box,
 * so Make receipt is one press now, or close it and the payment waits in Finance > Payments >
 * Needs a receipt. In the page, never over it, and it never blocks anything.
 */
export function JustRecordedReceipt() {
  const { t } = useTranslation();
  const paymentId = useJustRecorded();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (paymentId) ref.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [paymentId]);
  if (!paymentId) return null;
  return (
    <section
      ref={ref}
      aria-label={t('finance.receipt_later.title')}
      data-testid="just-recorded-receipt"
      className="mb-4 space-y-2 rounded-lg border border-border bg-card p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-medium">{t('finance.receipt_later.title')}</p>
          <p className="text-sm text-muted-foreground">{t('finance.receipt_later.waits')}</p>
        </div>
        <button
          type="button"
          className="rounded p-1 text-muted-foreground hover:bg-muted"
          aria-label={t('finance.receipt_later.close')}
          onClick={dismissReceiptLater}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <PaymentReceiptBox key={paymentId} paymentId={paymentId} />
    </section>
  );
}
