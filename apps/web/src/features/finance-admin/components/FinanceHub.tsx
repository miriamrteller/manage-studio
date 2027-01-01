import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClientMoneyButtons } from '@/features/client-actions/ClientMoneyButtons';
import { personPagePath } from '@/features/people/lib/personPagePath';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { formatCurrency } from '@shared/format';
import { useTenant } from '@/hooks/useTenant';
import { useHasFeature } from '@/hooks/useHasFeature';
import { FEATURES } from '@shared/index';
import { supabase } from '@/lib/supabase';
import { useFinanceSummary, useOutstandingEngagements } from '../hooks/useFinanceSummary';
import { computeNetProfitMinor } from '../lib/netProfit';
import { resolvePeriodDateRange } from '../lib/periods';
import { FinancePeriodSelector, useFinancePeriodFromUrl } from './FinancePeriodSelector';
import { DocumentsNotIssuedCard } from './DocumentsNotIssuedCard';
import { PaymentsTodoTile } from '../todo/PaymentsTodo';
import { FinanceCharts } from './FinanceCharts';
import { VatPeriodSummaryCard } from './VatPeriodSummaryCard';
import { AgentLinkCard, useAgentLinkOn } from '../agent/AgentLinkCard';
import { OsekPaturCard } from '../osek-patur/OsekPaturCard';
import { useOsekPatur } from '../osek-patur/useOsekPatur';
import { ReceiptsForAccountant, useReceiptsForAccountantOn } from '../receipts/ReceiptsForAccountant';
import { friendlyError } from '@/lib/userError';
import { currencyOf } from '@shared/currency';

import { queryKeys } from '@/lib/queryKeys';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { CALMER_LOOK_RELEASE } from '@/lib/calmerLook';
export function FinanceHub() {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const period = useFinancePeriodFromUrl();
  // Seasons and class enrolments follow the feature set: no "Levels, terms and sessions", no season notes.
  const { hasFeature } = useHasFeature();
  const usesSeasons = hasFeature(FEATURES.offerings.structure);
  const receiptsOn = useReceiptsForAccountantOn();
  // Calmer look (owner, 26 Dec 2026): two figures to a row on a phone, so they fit on one screen.
  const calmerLook = useIsReleased()(CALMER_LOOK_RELEASE);
  const agentLinkOn = useAgentLinkOn();
  // The yearly osek patur limit: a warning at the top, otherwise a quiet box under the figures.
  const { osekPatur, error: osekPaturError, refetch: loadOsekPatur } = useOsekPatur();
  // Its place is chosen once, when it opens, so it never jumps while someone is typing in it. Only
  // hiding it moves it down.
  const [osekPaturPlace, setOsekPaturPlace] = useState<'top' | 'under' | null>(null);
  const [osekPaturJustHidden, setOsekPaturJustHidden] = useState(false);
  if (osekPatur && osekPaturPlace === null) {
    setOsekPaturPlace(osekPatur.state.step !== 'calm' && !osekPatur.hidden ? 'top' : 'under');
  }
  const osekPaturCard = osekPatur && (
    <OsekPaturCard
      osekPatur={osekPatur}
      focusHeading={osekPaturJustHidden}
      onHidden={() => {
        setOsekPaturPlace('under');
        setOsekPaturJustHidden(true);
      }}
    />
  );

  const activeSeasonQuery = useQuery({
    queryKey: queryKeys.activeSeasonRange(tenant?.id),
    queryFn: async () => {
      if (!tenant) throw new Error('Tenant not initialized');
      const { data, error } = await supabase
        .from('seasons')
        .select('id, start_date, end_date')
        .eq('tenant_id', tenant.id)
        .eq('status', 'active')
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!tenant?.id,
  });

  const effectivePeriod = useMemo(() => {
    if (period === 'season_active' && !activeSeasonQuery.data) {
      return 'month_current' as const;
    }
    return period;
  }, [period, activeSeasonQuery.data]);

  const dateRange = useMemo(
    () => resolvePeriodDateRange(effectivePeriod, activeSeasonQuery.data),
    [effectivePeriod, activeSeasonQuery.data],
  );

  const { summary, isLoading: summaryLoading, error: summaryError } = useFinanceSummary({
    startDate: dateRange.startDate,
    endDate: dateRange.endDate,
  });

  const {
    engagements,
    hasActiveSeason,
    isLoading: outstandingLoading,
  } = useOutstandingEngagements();

  const netProfit = summary ? computeNetProfitMinor(summary) : 0;
  const currency = currencyOf(tenant?.currency);
  const showNoSeasonMessage = usesSeasons && period === 'season_active' && !activeSeasonQuery.data;

  return (
    <div className="space-y-8">
      {/* The tabs' own line already says what this page is: the heading is for screen readers only. */}
      <h1 className="sr-only">{t('finance.hub.title')}</h1>

      {osekPaturPlace === 'top' && osekPaturCard}

      <FinancePeriodSelector />

      {showNoSeasonMessage && (
        <p className="text-sm text-gray-600" role="status">
          {t('finance.hub.no_active_season')}
        </p>
      )}

      {summaryError && (
        <div className="alert-error" role="alert">{friendlyError(summaryError, t)}</div>
      )}

      {summaryLoading && (
        <p role="status">{t('common.loading')}</p>
      )}

      {summary && !summaryLoading && (
        <section className={`grid ${calmerLook ? 'grid-cols-2 gap-3' : 'grid-cols-1 gap-4'} md:grid-cols-2 md:gap-4 lg:grid-cols-3`}>
          <MetricCard
            label={t('finance.hub.metric_revenue')}
            value={formatCurrency(summary.net_revenue_minor, currency, i18n.language)}
          />
          <MetricCard
            label={t('finance.hub.metric_expenses')}
            value={formatCurrency(summary.net_expenses_minor, currency, i18n.language)}
          />
          <MetricCard
            label={t('finance.hub.metric_profit')}
            value={formatCurrency(netProfit, currency, i18n.language)}
          />
          <MetricCard label={t('finance.hub.metric_payment_count')} value={String(summary.payment_count)} />
          {/* Counts class enrolments waiting for payment. Studios without classes would always read 0,
              next to the real figure under "Waiting for payment" below, so they don't get it. */}
          {usesSeasons && (
            <MetricCard
              label={t('finance.hub.metric_outstanding')}
              value={String(summary.outstanding_engagements)}
            />
          )}
          <MetricCard
            label={t('finance.hub.metric_failed')}
            value={String(summary.failed_payments_7d)}
          />
        </section>
      )}

      {osekPaturPlace === 'under' && osekPaturCard}
      {osekPaturError && (
        <div className="alert-error flex flex-wrap items-center gap-x-4 gap-y-2" role="alert">
          {t('osek_patur.load_failed')}
          <button type="button" className="font-medium underline underline-offset-2" onClick={() => void loadOsekPatur()}>
            {t('common.try_again')}
          </button>
        </div>
      )}

      {/* What's waiting: receipts to send and money to record (owner, 28 Dec 2026). */}
      <PaymentsTodoTile />

      {receiptsOn && <ReceiptsForAccountant />}

      <DocumentsNotIssuedCard />

      <VatPeriodSummaryCard />

      {/* Use your own AI assistant: a private, read-only link (owner yes, 28 Dec 2026). */}
      {agentLinkOn && <AgentLinkCard />}

      <FinanceCharts />

      {usesSeasons && (
      <section className="space-y-4">
        <h2 className="text-lg font-semibold">{t('finance.hub.outstanding_title')}</h2>
        {!hasActiveSeason && (
          <p className="text-sm text-gray-600">{t('finance.hub.no_active_season')}</p>
        )}
        {outstandingLoading && <p role="status">{t('common.loading')}</p>}
        {hasActiveSeason && engagements.length === 0 && (
          <p className="text-sm text-gray-600">{t('finance.payments.empty')}</p>
        )}
        {engagements.length > 0 && (
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="px-3 py-2 text-start">{t('finance.payments.col_payer')}</th>
                  <th className="px-3 py-2 text-start">{t('finance.payments.col_class')}</th>
                  <th className="px-3 py-2 text-start">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {engagements.map((row) => (
                  <tr key={row.id}>
                    <td className="px-3 py-2">
                      {row.person ? (
                        <Link to={personPagePath(row.person.id)} className="underline underline-offset-2">{row.person.name}</Link>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2">{row.offering?.name ?? '—'}</td>
                    <td className="px-3 py-2 space-x-2">
                      <Link to={`/enrol/pay/${row.id}`} className="inline-flex min-h-6 items-center">{t('finance.hub.link_pay')}</Link>
                      {row.person && <ClientMoneyButtons person={row.person} engagementId={row.id} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}

      {/* One short note for the accountant, at the end rather than before the figures. */}
      <p className="text-xs text-muted-foreground">
        {t('finance.disclaimer.management_pl')} {t('finance.disclaimer.input_vat')}
      </p>
    </div>
  );
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="card min-w-0 border border-gray-200 p-3 sm:p-4">
      <p className="text-sm text-gray-600">{label}</p>
      <p className="break-words text-xl font-semibold text-gray-900 sm:text-2xl">{value}</p>
    </div>
  );
}
