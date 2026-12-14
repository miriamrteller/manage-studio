import { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useDebounce } from '@/hooks/useDebounce';
import { useTenant } from '@/hooks/useTenant';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/shared';
import { PaymentsLogFiltersBar, usePaymentsLogFilterState } from './PaymentsLogFilters';
import { PaymentsLogTable } from './PaymentsLogTable';
import { PaymentDetailDrawer } from './PaymentDetailDrawer';
import { usePaymentsLog } from '../hooks/usePaymentsLog';
import { PaymentsLogService } from '../services/paymentsLogService';
import type { PaymentLogRow } from '@shared/schemas';
import { exportPaymentsCsv } from '../lib/csvExport';
import { datedCsvFilename } from '../lib/financeAdminUtils';
import { fetchAllPages } from '../lib/pagedFetch';
import { AccountantExportCard } from './AccountantExportCard';
import { CsvLanguageSelect } from './CsvLanguageSelect';
import { RecordAnyPaymentForm } from '@/features/finance/components/RecordAnyPaymentForm';
import { csvT, useCsvLanguage } from '../lib/csvLanguage';
import { CashToConfirm } from './CashToConfirm';
import { PaymentScreenshots } from '@/features/pay-direct/PaymentScreenshots';
import { friendlyError } from '@/lib/userError';

export function PaymentsLog() {
  const { t, i18n } = useTranslation();
  const { language: csvLanguage, setLanguage: setCsvLanguage } = useCsvLanguage(i18n.language);
  const tenant = useTenant();
  const {
    filters,
    setFilters,
    payerSearch,
    setPayerSearch,
    page,
    setPage,
  } = usePaymentsLogFilterState();
  const debouncedPayerSearch = useDebounce(payerSearch, 300);
  const [selectedRow, setSelectedRow] = useState<PaymentLogRow | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const queryClient = useQueryClient();

  const payerIdsQuery = useQuery({
    queryKey: ['payments-payer-search', tenant?.id, debouncedPayerSearch],
    queryFn: async () => {
      if (!tenant) throw new Error('Tenant not initialized');
      return PaymentsLogService.searchPayerPersonIds(tenant, debouncedPayerSearch);
    },
    enabled: !!tenant?.id && debouncedPayerSearch.trim().length > 0,
  });

  const effectiveFilters = useMemo(() => {
    if (!debouncedPayerSearch.trim()) return filters;
    const ids = payerIdsQuery.data ?? [];
    if (ids.length === 0) {
      return { ...filters, personIds: ['00000000-0000-0000-0000-000000000000'] };
    }
    return { ...filters, personIds: ids };
  }, [filters, debouncedPayerSearch, payerIdsQuery.data]);

  const { rows, totalCount, pageSize, isLoading, error } = usePaymentsLog({
    page,
    filters: effectiveFilters,
    enabled: !debouncedPayerSearch.trim() || payerIdsQuery.isFetched,
  });

  const handleExport = async () => {
    if (!tenant) return;
    setExportError(null);
    try {
      // Every matching row, page by page: no row cap.
      const exportRows = await fetchAllPages((p, pageSize) =>
        PaymentsLogService.list(tenant, { page: p, pageSize, filters: effectiveFilters }),
      );
      exportPaymentsCsv(exportRows, datedCsvFilename('payments', tenant.subdomain), csvT(i18n, csvLanguage));
    } catch (err) {
      setExportError(friendlyError(err, t));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">{t('finance.payments.title')}</h1>
        <Button variant="primary" data-tour="payments-record" aria-expanded={recording} onClick={() => setRecording((v) => !v)}>
          {t('finance.record_payment.open')}
        </Button>
      </div>

      {recording && (
        <RecordAnyPaymentForm
          onRecorded={() => {
            void queryClient.invalidateQueries({ queryKey: ['payments-log'] });
          }}
        />
      )}

      <CashToConfirm />

      <PaymentScreenshots />

      <AccountantExportCard />

      <PaymentsLogFiltersBar
        filters={filters}
        onChange={setFilters}
        payerSearch={payerSearch}
        onPayerSearchChange={setPayerSearch}
      />

      <div className="flex flex-wrap items-end gap-3">
        <CsvLanguageSelect value={csvLanguage} onChange={setCsvLanguage} />
        <Button variant="outline" onClick={handleExport}>
          {t('finance.payments.export')}
        </Button>
      </div>

      {exportError && (
        <div className="alert-error" role="alert">{exportError}</div>
      )}

      {isLoading && (
        <p role="status">{t('finance.payments.loading')}</p>
      )}

      {error && (
        <div className="alert-error" role="alert">{friendlyError(error, t)}</div>
      )}

      {!isLoading && rows.length === 0 && (
        <EmptyState title={t('finance.payments.empty')} message="" />
      )}

      {rows.length > 0 && (
        <>
          <PaymentsLogTable rows={rows} onRowClick={setSelectedRow} />
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm text-gray-600">
              {t('common.page_n', { page })}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                {t('common.previous')}
              </Button>
              <Button
                variant="outline"
                disabled={page * pageSize >= totalCount}
                onClick={() => setPage(page + 1)}
              >
                {t('common.next')}
              </Button>
            </div>
          </div>
        </>
      )}

      {selectedRow && (
        <PaymentDetailDrawer row={selectedRow} onClose={() => setSelectedRow(null)} />
      )}
    </div>
  );
}
