import { useState } from 'react';
import { isManualPaymentMethod } from '@shared/paymentMethods';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { WhatsAppButton } from '@/components/ui/whatsapp-button';
import { formatDueDate, statusBadgeVariant, statusI18nKey } from '../lib/jobPaymentFormat';
import { JobPaymentService, type JobPaymentRequest } from '../services/jobPaymentService';
import { formatCurrency } from '@shared/format';
import { isCollectable } from '@shared/jobPaymentRequestState';
import { PaymentReceiptBox, useReceiptBoxOn } from '@/features/receipts/PaymentReceiptBox';

interface Props {
  request: JobPaymentRequest;
  language: string;
  clientPhone: string | null;
  studioName: string;
  busy: boolean;
  onSendLink: () => void;
  onMarkPaid: () => void;
  onRefund: () => void;
  onCancel: () => void;
  onReopen: () => void;
}

export function JobPaymentRequestRow({
  request, language, clientPhone, studioName, busy,
  onSendLink, onMarkPaid, onRefund, onCancel, onReopen,
}: Props) {
  const { t } = useTranslation();
  const receiptBoxOn = useReceiptBoxOn();
  const [copied, setCopied] = useState(false);
  const payUrl = JobPaymentService.payUrlFor(request.public_token);
  const collectable = isCollectable(request.status);
  const amount = formatCurrency(request.amount_minor, request.currency, language);
  // Cash / bank money gets a receipt (קבלה) issued standalone; card charges carry the provider's invoice.
  const offline = isManualPaymentMethod(request.payment?.payment_method);
  // A partial refund keeps the request paid; refunds stay possible while money is left.
  const partlyRefundedMinor = request.payment?.refund_amount_minor ?? 0;
  const refundableMinor = Math.max((request.payment?.total_amount_minor ?? request.amount_minor) - partlyRefundedMinor, 0);
  const documentKey = offline ? 'pages.jobs.payments.receipt' : 'pages.jobs.payments.invoice';
  const documentPendingKey = offline ? 'pages.jobs.payments.receiptPending' : 'pages.jobs.payments.invoicePending';
  const waMessage = t('pages.jobs.payments.whatsappMessage', { studio: studioName, label: request.label, amount, url: payUrl });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(payUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable — the link is still shown below.
    }
  };

  return (
    <li className="flex flex-col gap-2 border-b py-3 last:border-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-medium">
            <bdi>{request.rest_of_request_id ? t('pages.jobs.payments.rest_of', { label: request.label }) : request.label}</bdi> ·{' '}
            <bdi dir="ltr">{amount}</bdi>
          </p>
          {request.original_amount_minor != null && request.original_amount_minor > request.amount_minor && (
            <p className="text-sm text-muted-foreground">
              {t('pages.jobs.payments.paid_part_of', {
                paid: amount,
                original: formatCurrency(request.original_amount_minor, request.currency, language),
              })}
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            {request.due_date
              ? t('pages.jobs.payments.dueOn', { date: formatDueDate(request.due_date, language) })
              : t('pages.jobs.payments.noDueDate')}
            {request.max_installments > 1 && ` · ${t('pages.jobs.payments.installments', { count: request.max_installments })}`}
            {request.paid_at && ` · ${t('pages.jobs.payments.paidOn', { date: formatDueDate(request.paid_at, language) })}`}
          </p>
        </div>
        <Badge variant={statusBadgeVariant(request.status)}>{t(statusI18nKey(request.status))}</Badge>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {collectable && (
          <>
            <Button size="sm" variant="primary" disabled={busy} onClick={onSendLink}>
              {request.status === 'sent' ? t('pages.jobs.payments.resendLink') : t('pages.jobs.payments.sendLink')}
            </Button>
            {clientPhone && <WhatsAppButton phoneNumber={clientPhone} message={waMessage} variant="compact" />}
            <Button size="sm" variant="outline" onClick={copy}>
              {copied ? t('pages.crm.leads.copied') : t('pages.jobs.payments.copyLink')}
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={onMarkPaid}>
              {t('finance.record_payment.open')}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
              {t('common.cancel')}
            </Button>
          </>
        )}
        {request.status === 'cancelled' && (
          <Button size="sm" variant="outline" disabled={busy} onClick={onReopen}>
            {t('pages.jobs.payments.reopen')}
          </Button>
        )}
        {request.status === 'paid' && (
          <>
            {receiptBoxOn && offline && request.payment?.id ? (
              <PaymentReceiptBox paymentId={request.payment.id} />
            ) : request.payment?.invoice_url ? (
              <a className="text-sm underline text-primary" href={request.payment.invoice_url} target="_blank" rel="noreferrer">
                {t(documentKey, { number: request.payment.external_document_number ?? '' })}
              </a>
            ) : (
              <span className="text-sm text-muted-foreground">{t(documentPendingKey)}</span>
            )}
            {partlyRefundedMinor > 0 && (
              <span className="text-sm text-muted-foreground">
                {t('pages.jobs.payments.partlyRefunded', {
                  amount: formatCurrency(partlyRefundedMinor, request.currency, language),
                })}
              </span>
            )}
            {refundableMinor > 0 && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={onRefund}>
                {t('pages.jobs.payments.recordRefund')}
              </Button>
            )}
          </>
        )}
        {request.status === 'refunded_manual' && request.payment?.invoice_url && (
          <a className="text-sm underline text-primary" href={request.payment.invoice_url} target="_blank" rel="noreferrer">
            {t(documentKey, { number: request.payment.external_document_number ?? '' })}
          </a>
        )}
      </div>
      {/* The link itself stays behind "Copy link" (audit C6). */}
      <span aria-live="polite" className="sr-only">{copied ? t('pages.crm.leads.copied') : ''}</span>
    </li>
  );
}
