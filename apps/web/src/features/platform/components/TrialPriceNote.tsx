import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  founderYearAgorot,
  FOUNDING_ANNUAL_AGOROT,
  founderShownStep,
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
    <span className="block rounded-lg bg-green-50 p-3 text-start text-green-900">
      <strong className="block">✓ {t('self_serve.founder_saved')}</strong>
      {t(offer.data.free_call ? 'self_serve.founder_note_call' : 'self_serve.founder_note', {
        price: money(offer.data.monthly_agorot),
        year: money(founderYearAgorot(offer.data.monthly_agorot)),
        step: money(founderShownStep(offer.data).agorot ?? PLAN_PRICE_AGOROT.month),
        stepMonths: t('self_serve.months', { count: Number(founderShownStep(offer.data).months) || 0 }),
        normal: money(PLAN_PRICE_AGOROT.month),
        yearNormal: money(PLAN_PRICE_AGOROT.year),
      })}{' '}
      {t('self_serve.founder_same_email')}
    </span>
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
