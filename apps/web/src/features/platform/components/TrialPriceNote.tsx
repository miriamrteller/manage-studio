import { useTranslation } from 'react-i18next';
import {
  FOUNDING_ANNUAL_AGOROT,
  PLAN_PRICE_AGOROT,
  PLAN_YEARLY_PER_MONTH_AGOROT,
  studioJoiningPrice,
} from '@shared/platformPlan';
import { studioDate } from '@shared/studioTime';
import { formatCalendarDay, formatCurrency, localeFor } from '@shared/format';

/**
 * What sign-up costs after the free trial: the January launch offer while one runs, otherwise
 * the normal prices. The one sign-up price line: the start page (CreateStudioPage) and the
 * set-up wizard both show this, so the two can't drift apart again (signup-page-old-price).
 * Every amount and date comes from packages/shared/src/platformPlan.ts.
 */
export function TrialPriceNote() {
  const { t, i18n } = useTranslation();
  const money = (agorot: number) => formatCurrency(agorot, 'ILS', i18n.language);
  const joining = studioJoiningPrice({ today: studioDate(), trialEndsAt: null, hadPlanBefore: false, monthlyAmountAgorot: null, joiningPriceUntil: null });
  if (!joining) {
    return (
      <>
        {t('self_serve.free_beta_note', {
          perMonth: money(PLAN_YEARLY_PER_MONTH_AGOROT),
          year: money(PLAN_PRICE_AGOROT.year),
          month: money(PLAN_PRICE_AGOROT.month),
        })}
      </>
    );
  }
  return (
    <>
      {t('self_serve.trial_joining_note', {
        date: formatCalendarDay(joining.lastDay, localeFor(i18n.language)),
        price: money(joining.monthlyAgorot),
        founding: money(FOUNDING_ANNUAL_AGOROT),
        year: money(PLAN_PRICE_AGOROT.year),
        normal: money(PLAN_PRICE_AGOROT.month),
      })}
    </>
  );
}
