import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';

/** Where a studio downloads its receipts. */
export const RECEIPTS_PATH = '/admin/finance';

/**
 * "Cancel your plan?" for a studio with a card account OpalSwift pays for (owner, 29 Dec 2026):
 * what stops, what stays the studio's, and what to do to keep or close the account.
 */
export function CardAccountPlanEnd({
  day,
  cardsUntil,
  busy,
  onCancelPlan,
  onKeep,
}: {
  /** The plan's last day, in the admin's language. */
  day: string;
  /** The last day clients can pay by card: the last day of new online bookings (TRIAL_GRACE_DAYS). */
  cardsUntil: string;
  busy: boolean;
  onCancelPlan: () => void;
  onKeep: () => void;
}) {
  const { t } = useTranslation();
  return (
    <section className="space-y-3" aria-labelledby="plan-end-title">
      <h3 id="plan-end-title" className="text-base font-semibold">{t('card_payments.plan_end.title')}</h3>
      <p className="text-sm text-muted-foreground">{t('card_payments.plan_end.until', { date: day })}</p>
      <div className="space-y-2 rounded-xl border border-border p-4 text-sm">
        <h4 className="font-semibold">{t('card_payments.plan_end.account')}</h4>
        <p>{t('card_payments.plan_end.stops', { date: cardsUntil })}</p>
        <p>{t('card_payments.plan_end.yours')}</p>
        <p>{t('card_payments.plan_end.keep_or_close')}</p>
        <p className="text-muted-foreground">{t('card_payments.plan_end.receipts_first')}</p>
        <Link className="inline-flex min-h-11 items-center font-medium underline" to={RECEIPTS_PATH}>
          {t('card_payments.plan_end.receipts')}
        </Link>
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="primary" disabled={busy} onClick={onKeep}>{t('settings.platform_plan.keep')}</Button>
        <Button type="button" variant="outline" disabled={busy} isLoading={busy} onClick={onCancelPlan}>{t('settings.platform_plan.cancel')}</Button>
      </div>
    </section>
  );
}
