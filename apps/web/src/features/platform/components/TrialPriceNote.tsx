import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  FOUNDING_ANNUAL_AGOROT,
  PLAN_PRICE_AGOROT,
  PLAN_YEARLY_PER_MONTH_AGOROT,
  studioJoiningPrice,
} from '@shared/platformPlan';
import { studioDate } from '@shared/studioTime';
import { formatCalendarDay, formatCurrency, localeFor } from '@shared/format';
import { queryKeys } from '@/lib/queryKeys';
import { fetchPrivateOfferByCode } from '@/services/platformPlan';
import { rememberedPrivateCode } from '@/features/self-serve/privateOfferCode';

/**
 * What sign-up costs after the free trial: the January launch offer while one runs, otherwise
 * the normal prices. Someone who came with a private code sees that code's price. The one sign-up
 * price line: the start page (CreateStudioPage) and the set-up wizard both show this, so the two
 * can't drift apart again (signup-page-old-price). Every public amount and date comes from
 * packages/shared/src/platformPlan.ts.
 */
export function TrialPriceNote() {
  const code = rememberedPrivateCode();
  return code ? <PrivatePriceNote code={code} /> : <PublicPriceNote />;
}

function useMoney() {
  const { i18n } = useTranslation();
  return (agorot: number) => formatCurrency(agorot, 'ILS', i18n.language);
}

function PrivatePriceNote({ code }: { code: string }) {
  const { t } = useTranslation();
  const money = useMoney();
  const offer = useQuery({ queryKey: queryKeys.privateOfferByCode(code), queryFn: () => fetchPrivateOfferByCode(code) });
  if (offer.isLoading) return <>{t('common.loading')}</>;
  if (!offer.data) {
    return (
      <>
        {offer.isError ? null : <>{t('self_serve.offer_ended')} </>}
        <PublicPriceNote />
      </>
    );
  }
  return (
    <>
      {t('self_serve.offer_note', { price: money(offer.data.monthly_agorot), normal: money(PLAN_PRICE_AGOROT.month) })}
      {offer.data.yearly_agorot ? <> {t('self_serve.offer_year_note', { total: money(offer.data.yearly_agorot), year: money(PLAN_PRICE_AGOROT.year) })}</> : null}
      {offer.data.setup_agorot ? <> {t('self_serve.offer_setup_note', { price: money(offer.data.setup_agorot) })}</> : null}
    </>
  );
}

function PublicPriceNote() {
  const { t, i18n } = useTranslation();
  const money = useMoney();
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
