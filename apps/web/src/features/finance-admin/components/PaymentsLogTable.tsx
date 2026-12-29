import { useTranslation } from 'react-i18next';
import { PhoneList } from '@/components/shared/table';
import { Link } from 'react-router-dom';
import { useWorkModes } from '@/hooks/useWorkModes';
import { formatCurrency, localeFor } from '@shared/format';
import type { PaymentLogRow } from '@shared/schemas';
import {
  getCaptureSourceLabelKey,
  getPayerDisplay,
  getPaymentCaptureSource,
} from '../lib/paymentsLogDisplay';
import { personPagePath } from '@/features/people/lib/personPagePath';
import { PaidForLink, paidForPath } from './PaidForLink';
import { PaymentDocumentCell } from './PaymentDocumentCell';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';

interface PaymentsLogTableProps {
  rows: PaymentLogRow[];
  onRowClick?: (row: PaymentLogRow) => void;
}

export function PaymentsLogTable({ rows, onRowClick }: PaymentsLogTableProps) {
  const { t, i18n } = useTranslation();
  const { classes } = useWorkModes();

  return (
    <PhoneList>
      <table className="w-full text-sm" aria-label={t('finance.payments.table_label')}>
        <thead className="border-b" style={{ borderColor: 'var(--color-border-default)' }}>
          <tr>
            <th className="px-3 py-2 text-start font-medium">{t('finance.payments.col_date')}</th>
            <th data-phone="title" className="px-3 py-2 text-start font-medium">{t('finance.payments.col_payer')}</th>
            <th className="px-3 py-2 text-start font-medium">{t(classes ? 'finance.payments.col_class' : 'finance.payments.col_class_general')}</th>
            <th className="px-3 py-2 text-start font-medium">{t('finance.payments.col_total')}</th>
            <th className="px-3 py-2 text-start font-medium">{t('finance.payments.col_status')}</th>
            <th data-phone="hide" className="px-3 py-2 text-start font-medium">{t('finance.payments.col_charge_type')}</th>
            <th data-phone="hide" className="px-3 py-2 text-start font-medium">{t('finance.payments.col_capture_source')}</th>
            <th data-phone="hide" className="px-3 py-2 text-start font-medium">{t('finance.payments.col_method')}</th>
            <th className="px-3 py-2 text-start font-medium">{t('finance.payments.col_document')}</th>
            <th className="px-3 py-2 text-start font-medium">{t(classes ? 'finance.payments.col_engagement' : 'finance.payments.col_engagement_general')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const payer = getPayerDisplay(row, t('finance.payments.family_payment'));
            const dateLabel = formatPaymentDate(row.paid_at ?? row.created_at, i18n.language);

            return (
              <tr
                key={row.id}
                className={onRowClick ? 'cursor-pointer hover:bg-gray-50' : undefined}
                onClick={() => onRowClick?.(row)}
              >
                <td className="px-3 py-2">{dateLabel}</td>
                <td className="px-3 py-2">
                  {payer.kind === 'person' && row.person_id ? (
                    <Link to={personPagePath(row.person_id)} className="underline underline-offset-2" onClick={(e) => e.stopPropagation()}>
                      {payer.label}
                    </Link>
                  ) : (
                    (payer.label ?? '—')
                  )}
                </td>
                <td className="px-3 py-2">{row.offering?.name ?? '—'}</td>
                <td className="px-3 py-2">
                  {formatCurrency(row.total_amount_minor, row.currency, i18n.language)}
                </td>
                <td className="px-3 py-2">
                  {t(`finance.payment_status.${row.status}`, { defaultValue: row.status })}
                </td>
                <td className="px-3 py-2">
                  {t(chargeTypeKey(row.charge_type, classes), { defaultValue: row.charge_type })}
                </td>
                <td className="px-3 py-2">
                  {t(getCaptureSourceLabelKey(getPaymentCaptureSource(row.provider)))}
                </td>
                <td className="px-3 py-2">
                  {row.payment_method
                    ? row.payment_method_name ?? t(`finance.payment_method.${row.payment_method}`, { defaultValue: row.payment_method })
                    : '—'}
                </td>
                <td className="px-3 py-2">
                  <PaymentDocumentCell row={row} />
                </td>
                <td className="px-3 py-2">
                  <EngagementCell engagement={row.engagement} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </PhoneList>
  );
}

/** "24 Nov 2026" / "24 בנוב׳ 2026", not 2026-11-24 (24 Nov 2026 audit). */
/** Payment reason; the first payment says "enrolment" only where there are classes. */
export function chargeTypeKey(chargeType: string | null | undefined, classes: boolean): string {
  return chargeType === 'initial' && !classes ? 'finance.charge_type.initial_general' : `finance.charge_type.${chargeType}`;
}

export function formatPaymentDate(value: string, language: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  return date.toLocaleDateString(localeFor(language), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: STUDIO_TIME_ZONE,
  });
}

/** A project or a booking opens; a class shows where the enrolment stands. */
function EngagementCell({ engagement }: { engagement: PaymentLogRow['engagement'] }) {
  const { t } = useTranslation();
  if (!engagement) return <>—</>;
  if (paidForPath(engagement)) return <PaidForLink engagement={engagement} />;
  return <>{t(`pages.portal.enrolment_status.${engagement.status}`, { defaultValue: engagement.status })}</>;
}
