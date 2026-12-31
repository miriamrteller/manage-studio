import { useRef, useState } from 'react';
import { useDialogBox } from '@/components/ui/dialog-box';
import { Link } from 'react-router-dom';
import { personPagePath } from '@/features/people/lib/personPagePath';
import { RefundPaymentModal } from '@/features/finance/components/RefundPaymentModal';
import { useTranslation } from 'react-i18next';
import { chargeTypeKey } from './PaymentsLogTable';
import { useWorkModes } from '@/hooks/useWorkModes';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTenant } from '@/hooks/useTenant';
import { formatCurrency } from '@shared/format';
import { Button } from '@/components/ui/button';
import type { PaymentLogRow } from '@shared/schemas';
import {
  getCaptureSourceLabelKey,
  getPayerDisplay,
  getPaymentCaptureSource,
} from '../lib/paymentsLogDisplay';
import { OWED_QUERY_KEY } from '../hooks/useOwed';
import { paymentDocumentStatus } from '../lib/paymentDocuments';
import { vatSplitFromDocument } from '@shared/vat';
import { getProviderLabelKey, PaymentsLogService } from '../services/paymentsLogService';
import { PaidForLink, paidForPath } from './PaidForLink';
import { PaymentDocumentCell } from './PaymentDocumentCell';
import { PaymentReceiptBox } from '@/features/receipts/PaymentReceiptBox';

import { queryKeys } from '@/lib/queryKeys';
interface PaymentDetailDrawerProps {
  row: PaymentLogRow;
  onClose: () => void;
}

export function PaymentDetailDrawer({ row, onClose }: PaymentDetailDrawerProps) {
  const { t, i18n } = useTranslation();
  // Wording for studios without classes (owner, 24 Dec 2026: no class words where there are none).
  const { classes } = useWorkModes();
  const boxRef = useRef<HTMLDivElement>(null);
  useDialogBox(boxRef, { open: true, onClose });
  const [refunding, setRefunding] = useState(false);
  const payer = getPayerDisplay(row, t('finance.payments.family_payment'));
  const captureSource = getPaymentCaptureSource(row.provider);
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const refreshLog = () => void queryClient.invalidateQueries({ queryKey: queryKeys.paymentsLog() });
  const doc = paymentDocumentStatus(row, tenant);
  // VAT from the document issued, never from business status.
  const split = vatSplitFromDocument(
    row.total_amount_minor,
    doc.issued ? doc.kind : null,
    row.paid_at ?? row.created_at,
  );
  const refundable = row.charge_type !== 'refund' && (row.status === 'succeeded' || row.status === 'partially_refunded');
  const originalQuery = useQuery({
    queryKey: queryKeys.paymentOriginalDocument(tenant?.id, row.refunds_payment_id),
    queryFn: async () => {
      const map = await PaymentsLogService.documentNumbersByPaymentIds(tenant!, [row.refunds_payment_id!]);
      return map.get(row.refunds_payment_id!) ?? null;
    },
    enabled: !!tenant?.id && !!row.refunds_payment_id,
  });

  return (
  <>
    <div
      className="fixed inset-0 bg-black bg-opacity-40 z-40"
      onClick={onClose}
      aria-hidden="true"
    />
    <div
      ref={boxRef}
      tabIndex={-1}
      className="fixed top-0 bottom-0 end-0 w-full max-w-md bg-white shadow-lg z-50 p-6 space-y-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-detail-title"
    >
      <div className="flex items-center justify-between gap-4">
        <h2 id="payment-detail-title" className="text-xl font-semibold">
          {t('finance.payments.detail_title')}
        </h2>
        <Button type="button" variant="ghost" size="sm" onClick={onClose} aria-label={t('common.close')}>
          ✕
        </Button>
      </div>

      <dl className="space-y-3 text-sm">
        <div>
          <dt className="font-medium">{t('finance.payments.col_payer')}</dt>
          <dd>
            {payer.kind === 'person' && row.person_id ? (
              <Link to={personPagePath(row.person_id)} className="font-medium underline underline-offset-2">
                {payer.label}
              </Link>
            ) : (
              (payer.label ?? '—')
            )}
          </dd>
        </div>
        <div>
          <dt className="font-medium">{t(classes ? 'finance.payments.col_class' : 'finance.payments.col_class_general')}</dt>
          <dd>{row.offering?.name ?? '—'}</dd>
        </div>
        <div>
          <dt className="font-medium">{t('finance.payments.col_total')}</dt>
          <dd>{formatCurrency(row.total_amount_minor, row.currency, i18n.language)}</dd>
        </div>
        <div>
          <dt className="font-medium">{t('finance.payments.col_status')}</dt>
          <dd>{t(`finance.payment_status.${row.status}`, { defaultValue: row.status })}</dd>
        </div>
        <div>
          <dt className="font-medium">{t('finance.payments.col_charge_type')}</dt>
          <dd>{t(chargeTypeKey(row.charge_type, classes), { defaultValue: row.charge_type })}</dd>
        </div>
        <div>
          <dt className="font-medium">{t('finance.payments.col_capture_source')}</dt>
          <dd>
            {t(getCaptureSourceLabelKey(captureSource))}
            {captureSource === 'online' && (
              <span className="block text-muted-foreground">
                {t(getProviderLabelKey(row.provider), { defaultValue: row.provider })}
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt className="font-medium">{t('finance.payments.col_method')}</dt>
          <dd>
            {row.payment_method
              ? row.payment_method_name ?? t(`finance.payment_method.${row.payment_method}`, { defaultValue: row.payment_method })
              : '—'}
          </dd>
        </div>
        <div>
          <dt className="font-medium">{t('finance.payments.col_document')}</dt>
          <dd>
            <PaymentDocumentCell row={row} />
            <PaymentReceiptBox paymentId={row.id} onChanged={refreshLog} />
            {refundable && !refunding && (
              <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => setRefunding(true)}>
                {t('finance.refund_payment.open')}
              </Button>
            )}
            {refunding && (
              <RefundPaymentModal
                paymentId={row.id}
                totalMinor={row.total_amount_minor}
                alreadyRefundedMinor={row.refund_amount_minor ?? 0}
                currency={row.currency}
                provider={row.provider}
                onRefunded={() => {
                  refreshLog();
                  void queryClient.invalidateQueries({ queryKey: queryKeys.financeSummary(tenant?.id) });
                  void queryClient.invalidateQueries({ queryKey: [OWED_QUERY_KEY] });
                  setRefunding(false);
                }}
                onCancel={() => setRefunding(false)}
              />
            )}
          </dd>
        </div>
        {split.vatMinor !== null && (
          <div>
            <dt className="font-medium">{t('finance.payments.col_vat_split')}</dt>
            <dd>
              {t('finance.payments.vat_split_value', {
                pretax: formatCurrency(split.pretaxMinor ?? 0, row.currency, i18n.language),
                vat: formatCurrency(split.vatMinor, row.currency, i18n.language),
                rate: Math.round((split.vatRate ?? 0) * 100),
              })}
              <span className="block text-muted-foreground">{t('finance.payments.vat_split_note')}</span>
            </dd>
          </div>
        )}
        {row.refunds_payment_id && (
          <div>
            <dt className="font-medium">{t('finance.accountant_export.col.refund_of_document')}</dt>
            <dd>
              {originalQuery.data === undefined
                ? '…'
                : (originalQuery.data ?? t('finance.accountant_export.refund_of_unknown'))}
            </dd>
          </div>
        )}
        {/* What it was for opens with one press; codes nobody reads stay out (owner, 29 Dec 2026).
            The payment's own code is still in the export for the accountant. */}
        {paidForPath(row.engagement) && (
          <div>
            <dt className="font-medium">{t('finance.payments.col_engagement_general')}</dt>
            <dd>
              <PaidForLink engagement={row.engagement} />
            </dd>
          </div>
        )}
      </dl>
    </div>
  </>
  );
}
