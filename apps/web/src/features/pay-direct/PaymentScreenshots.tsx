import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { formatCurrency, localeFor } from '@shared/format';
import { formatDueDate } from '@/features/jobs/lib/jobPaymentFormat';
import { payByText } from '@/features/jobs/lib/payDirectLabel';
import { PayDirectService } from './payDirectService';
import { useStudioPayDirectWays } from './useStudioPayWays';
import { currencyOf } from '@shared/currency';

import { queryKeys } from '@/lib/queryKeys';
/**
 * Finance › Payments: what clients told the studio on a payment page (owner, 23 Nov 2026):
 * the way they picked (Bit, bank transfer, cash, cheque) and, for Bit / bank transfer, the
 * screenshot of the payment. An enrolment still waiting for payment has "Confirm payment",
 * which opens the studio's confirm page (screenshot, then one button).
 * The studio's email about a new screenshot links here. Hidden when there is none.
 */
export function PaymentScreenshots() {
  const { t, i18n } = useTranslation();
  const id = useId();
  const list = useQuery({ queryKey: queryKeys.clientPaymentProofs(), queryFn: () => PayDirectService.listProofs(30) });
  const studioWays = useStudioPayDirectWays();
  const rows = list.data ?? [];
  if (rows.length === 0) return null;
  const locale = localeFor(i18n.language);

  return (
    <section className="space-y-3 rounded-lg border border-border p-4" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-lg font-semibold">{t('pay_direct.studio.title')}</h2>
      <p className="text-sm text-muted-foreground">{t('pay_direct.studio.description')}</p>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
            <div>
              <p className="font-medium">
                {r.client_name ?? '—'}
                {r.amount_minor ? ` · ${formatCurrency(r.amount_minor, currencyOf(r.currency), locale)}` : ''}
              </p>
              <p className="text-muted-foreground">
                {[
                  r.what,
                  r.pay_method ? payByText(t, r.pay_method, studioWays) : null,
                  formatDueDate(r.proof_sent_at ?? r.updated_at, i18n.language),
                ].filter(Boolean).join(' · ')}
              </p>
              {r.proof_source === 'email' && (
                <p className="mt-1 flex flex-wrap gap-1.5">
                  <Badge variant="secondary">{t('pay_direct.studio.by_email')}</Badge>
                  {r.proof_from_other_address && (
                    <Badge variant="secondary" className="bg-amber-100 text-amber-950">{t('pay_direct.studio.other_address')}</Badge>
                  )}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {r.image_url ? (
                <a href={r.image_url} target="_blank" rel="noreferrer" className="font-medium underline">
                  {t('pay_direct.studio.open_screenshot')}
                </a>
              ) : (
                <span className="text-muted-foreground">{t('pay_direct.studio.no_screenshot')}</span>
              )}
              {r.engagement_id && r.engagement_status === 'pending_payment' && (
                <Link
                  to={`/enrol/pay/${r.engagement_id}`}
                  className="rounded-md bg-primary px-3 py-1.5 font-medium text-primary-foreground"
                >
                  {t('finance.record_payment.confirm_title')}
                </Link>
              )}
              {r.engagement_id && r.engagement_status === 'active' && (
                <span className="text-green-800">{t('pay_direct.studio.confirmed')}</span>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
