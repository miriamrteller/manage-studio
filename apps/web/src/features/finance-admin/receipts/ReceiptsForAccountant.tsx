import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { zipSync, strToU8 } from 'fflate';
import type { PaymentLogRow } from '@shared/schemas';
import { localeFor } from '@shared/format';
import { studioDate } from '@shared/studioTime';
import { RECEIPTS_FOR_ACCOUNTANT_RELEASE_ID, RECEIPTS_FOR_ACCOUNTANT_YPAY_RELEASE_ID } from '@shared/receiptCopies';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { PaymentReceiptService } from '@/features/receipts/paymentReceiptService';
import { PaymentsLogService } from '../services/paymentsLogService';
import { fetchAllPages } from '../lib/pagedFetch';
import { ACCOUNTANT_EXPORT_STATUSES, buildAccountantCsv } from '../lib/accountantExport';
import { csvLanguageFromApp, csvT } from '../lib/csvLanguage';
import {
  fetchReceiptFile,
  missingFromFile,
  receiptFileNames,
  receiptsMonths,
  receiptsPeriodRange,
  receiptsYears,
  summariseReceipts,
  type ReceiptsPeriodMode,
} from './receiptsDownload';

/**
 * True when this studio has "Receipts for your accountant" (release list). YPay studios have it
 * through their own release: their receipts have links, so they don't wait for the Takbull proof.
 */
export function useReceiptsForAccountantOn(): boolean {
  const released = useIsReleased();
  return released(RECEIPTS_FOR_ACCOUNTANT_RELEASE_ID) || released(RECEIPTS_FOR_ACCOUNTANT_YPAY_RELEASE_ID);
}

/** Files fetched at once: enough to be quick, few enough for a phone. */
const AT_ONCE = 4;

/**
 * Receipts for your accountant (owner, 24 and 26 Dec 2026). A month or a year, last month filled
 * in; one button. The file holds every receipt we have a copy of, plus the list of all the
 * period's payments (the same list as "For your accountant"). Anything missing is said before the
 * press, never after. Then one next step: send it to the accountant (the phone's own sharing).
 * Finance's first page, and Finance > Payments > Export.
 */
export function ReceiptsForAccountant() {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const ids = useId();
  const k = (key: string, opts?: Record<string, unknown>) => t(`finance.receipts_download.${key}`, opts ?? {});

  const today = studioDate();
  const months = useMemo(() => receiptsMonths(today), [today]);
  const years = useMemo(() => receiptsYears(today), [today]);
  const [mode, setMode] = useState<ReceiptsPeriodMode>('month');
  const [month, setMonth] = useState(months[0]);
  const [year, setYear] = useState(months[0].slice(0, 4));
  const value = mode === 'month' ? month : year;
  const range = receiptsPeriodRange(mode, value);

  const locale = localeFor(i18n.language);
  const monthName = (ym: string, withYear = true) =>
    new Intl.DateTimeFormat(locale, {
      month: 'long',
      ...(withYear ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    }).format(new Date(`${ym}-15T12:00:00Z`));
  const periodLabel = mode === 'month' ? monthName(month) : year;
  const shortLabel = mode === 'month' ? monthName(month, false) : year;

  const rowsQuery = useQuery({
    queryKey: queryKeys.receiptsForAccountant(tenant?.id, range.from, range.to),
    enabled: !!tenant,
    queryFn: () =>
      fetchAllPages((page, pageSize) =>
        PaymentsLogService.list(tenant!, {
          page,
          pageSize,
          filters: { statuses: ACCOUNTANT_EXPORT_STATUSES, dateFrom: range.from, dateTo: range.to },
          forExport: true,
        }),
      ),
  });
  const rows = rowsQuery.data ?? [];
  const summary = summariseReceipts(rows, tenant);

  const zip = useReceiptsZip();
  const progress = zip.progress;
  const download = () => zip.download(rows, periodLabel);

  return (
    <section className="space-y-3 rounded border-2 border-primary/60 bg-white p-4" aria-labelledby={`${ids}-title`}>
      <h2 id={`${ids}-title`} className="text-lg font-semibold">{k('title')}</h2>

      <div className="inline-flex rounded border border-primary overflow-hidden" role="group" aria-label={k('period')}>
        {(['month', 'year'] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            className={`px-4 py-2 text-sm ${mode === m ? 'bg-primary text-primary-foreground' : ''}`}
            onClick={() => setMode(m)}
          >
            {k(m)}
          </button>
        ))}
      </div>

      <label className="block text-sm" htmlFor={`${ids}-when`}>
        <span className="sr-only">{k('period')}</span>
        {mode === 'month' ? (
          <select id={`${ids}-when`} className="w-full rounded border px-3 py-2" value={month} onChange={(e) => setMonth(e.target.value)}>
            {months.map((m) => (
              <option key={m} value={m}>{monthName(m)}</option>
            ))}
          </select>
        ) : (
          <select id={`${ids}-when`} className="w-full rounded border px-3 py-2" value={year} onChange={(e) => setYear(e.target.value)}>
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        )}
      </label>

      <Button
        variant="primary"
        className="w-full"
        onClick={download}
        disabled={progress !== null || rowsQuery.isLoading || rows.length === 0}
        isLoading={progress !== null}
      >
        {k('download', { period: shortLabel })}
      </Button>

      <div aria-live="polite" className="space-y-2 text-sm">
        {rowsQuery.isLoading && <p className="text-muted-foreground">{t('common.loading')}</p>}
        {!rowsQuery.isLoading && rows.length === 0 && <p className="text-muted-foreground">{k('empty')}</p>}
        {rows.length > 0 && (
          <p className="text-muted-foreground">{k('what', { receipts: summary.inFile.length, payments: summary.payments })}</p>
        )}
        {progress && <p role="status">{k('preparing', { done: progress.done, of: progress.of })}</p>}
        {zip.error && <p className="alert-error">{zip.error}</p>}
      </div>

      {summary.noReceiptYet > 0 && (
        <p className="border-t pt-2 text-sm">
          {k('no_receipt_yet', { count: summary.noReceiptYet })}{' '}
          <Link to="/admin/finance/payments" className="font-semibold text-primary underline">{k('make_them')}</Link>
        </p>
      )}
      {summary.listedOnly > 0 && (
        <p className="border-t pt-2 text-sm text-muted-foreground">{k('listed_only', { count: summary.listedOnly })}</p>
      )}

      {zip.done && <ReceiptsZipResult done={zip.done} busy={zip.busy} onTryAgain={download} />}
    </section>
  );
}
