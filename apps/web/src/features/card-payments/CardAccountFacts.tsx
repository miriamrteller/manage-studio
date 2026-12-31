import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CARD_ACCOUNT_COSTS } from '@shared/cardOnboarding';
import { TRIAL_GRACE_DAYS } from '@shared/platformPlan';

function Fact({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="border-t border-border py-3 first:border-t-0">
      <dt className="font-medium">{title}</dt>
      <dd className="text-muted-foreground">{children}</dd>
    </div>
  );
}

const FEE = { fee: CARD_ACCOUNT_COSTS.studioFeePercent };

/** A studio on its free trial: what card payments will cost it, once it is on a plan. */
export function CardAccountTrialCosts() {
  const { t } = useTranslation();
  return (
    <div className="rounded-xl border border-border px-4 text-sm">
      <h3 className="pt-3 font-semibold">{t('card_payments.trial.cost_title')}</h3>
      <dl>
        <Fact title={t('card_payments.trial.cost_opening')}>{t('card_payments.trial.cost_opening_value')}</Fact>
        <Fact title={t('card_payments.trial.cost_month')}>{t('card_payments.trial.cost_month_value')}</Fact>
        <Fact title={t('card_payments.trial.cost_payment')}>{t('card_payments.trial.cost_payment_value', FEE)}</Fact>
      </dl>
    </div>
  );
}

/**
 * Before a paying studio opens its account (owner, 29 Dec 2026: "with transparency"): whose it is,
 * who pays what, who approves, and what happens if the studio leaves.
 */
export function CardAccountFacts() {
  const { t } = useTranslation();
  return (
    <dl className="text-sm">
      {(['whose', 'opalswift_pays', 'you_pay', 'receipts', 'approval', 'leaving'] as const).map((k) => (
        <Fact key={k} title={t(`card_payments.before.${k}`)}>{t(`card_payments.before.${k}_text`, { ...FEE, days: TRIAL_GRACE_DAYS })}</Fact>
      ))}
    </dl>
  );
}
