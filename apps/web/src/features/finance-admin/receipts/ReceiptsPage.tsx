import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { formatCurrency, localeFor } from '@shared/format';
import { studioDate } from '@shared/studioTime';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { PaymentReceiptService } from '@/features/receipts/paymentReceiptService';
import { PaymentsLogService } from '../services/paymentsLogService';
import { fetchAllPages } from '../lib/pagedFetch';
import { ACCOUNTANT_EXPORT_STATUSES } from '../lib/accountantExport';
import { usePaymentsTodo } from '../todo/usePaymentsTodo';
import { receiptsMonths, receiptsYears, summariseReceipts } from './receiptsDownload';
import {
  filterReceipts,
  periodRange,
  receiptsOnly,
  sentState,
  toDownload,
  type KindFilter,
  type ReceiptsPeriod,
  type SentFilter,
} from './receiptsList';
import { ReceiptsZipResult, useReceiptsZip } from './useReceiptsZip';

/** Where "To make" opens: the payments that still need a receipt (Finance > Payments > Receipts). */
export const RECEIPTS_TO_MAKE_PATH = '/admin/finance/payments?todo=receipts';

/**
 * Finance > Receipts (owner, 29 Dec 2026, choice B): every receipt made, in one list. Last month
 * is filled in. Search by name, choose dates, sent or not, receipt or refund. Download takes what
 * the list shows, or only the ticked ones (owner: "we only want to download a filtered set"), and
 * says before the press what can't go in. "To make" opens the payments still needing a receipt.
 */
export function ReceiptsPage() {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const ids = useId();
  const k = (key: string, opts?: Record<string, unknown>) => t(`finance.receipts_page.${key}`, opts ?? {});
  const d = (key: string, opts?: Record<string, unknown>) => t(`finance.receipts_download.${key}`, opts ?? {});
  const locale = localeFor(i18n.language);

  const today = studioDate();
  const months = useMemo(() => receiptsMonths(today), [today]);
  const years = useMemo(() => receiptsYears(today), [today]);
  const [period, setPeriod] = useState<ReceiptsPeriod>({ mode: 'month', value: months[0] });
  const range = periodRange(period);

  const [search, setSearch] = useState('');
  const [sent, setSent] = useState<SentFilter>('all');
  const [kind, setKind] = useState<KindFilter>('all');
  const [ticked, setTicked] = useState<Set<string>>(new Set());

  const monthName = (ym: string) =>
    new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ym}-15T12:00:00Z`));
  const dayName = (iso: string | null | undefined) =>
    iso ? new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'Asia/Jerusalem' }).format(new Date(iso)) : '';
  const periodLabel =
    period.mode === 'month' ? monthName(period.value) : period.mode === 'year' ? period.value : `${period.from} – ${period.to}`;

  const rowsQuery = useQuery({
    queryKey: queryKeys.receiptsPage(tenant?.id, range.from, range.to),
    enabled: !!tenant && !!range.from && !!range.to && range.from <= range.to,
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
  // Newest first on screen; the file keeps the same receipts.
  const receipts = useMemo(() => receiptsOnly(rowsQuery.data ?? [], tenant).reverse(), [rowsQuery.data, tenant]);
  const shown = useMemo(() => filterReceipts(receipts, { search, sent, kind }), [receipts, search, sent, kind]);
  const chosen = toDownload(shown, ticked);
  const tickedShown = shown.filter((r) => ticked.has(r.id)).length;
  const summary = summariseReceipts(chosen, tenant);
  const todo = usePaymentsTodo();
  const zip = useReceiptsZip();
  const download = () => zip.download(chosen, periodLabel);

  const toggle = (id: string) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allTicked = shown.length > 0 && tickedShown === shown.length;
  const tickAll = () => setTicked(allTicked ? new Set() : new Set(shown.map((r) => r.id)));

  const [opening, setOpening] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const open = async (paymentId: string) => {
    setOpenError(null);
    setOpening(paymentId);
    // Opened at once (before the wait), so the phone doesn't block it as a pop-up.
    const win = window.open('', '_blank');
    const url = await PaymentReceiptService.fileUrl(paymentId).catch(() => null);
    setOpening(null);
    if (url && win) {
      win.opener = null;
      win.location.href = url;
    } else {
      win?.close();
      setOpenError(k('open_failed'));
    }
  };

  const setMode = (mode: ReceiptsPeriod['mode']) => {
    setTicked(new Set());
    if (mode === 'month') setPeriod({ mode, value: months[0] });
    else if (mode === 'year') setPeriod({ mode, value: years[0] });
    else setPeriod({ mode, ...periodRange(period) });
  };

  const sentLabel = (state: ReturnType<typeof sentState>) =>
    state === 'sent' ? (
      <span className="text-primary">✓ {k('sent')}</span>
    ) : state === 'not_sent' ? (
      <span className="rounded-full bg-amber-100 px-2 text-amber-900">{k('not_sent')}</span>
    ) : null;
  const noCopy = (r: (typeof shown)[number]) => !r.document_pdf_path && !r.invoice_url;

  const select = 'rounded border bg-background px-3 py-2 text-sm';

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-3xl font-bold">{k('title')}</h1>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label={k('show')}>
        <span className="inline-flex items-center rounded-full border border-primary bg-primary px-3 py-1.5 text-sm text-primary-foreground" aria-current="page">
          {k('all')}
        </span>
        <Link
          to={RECEIPTS_TO_MAKE_PATH}
          data-testid="receipts-to-make"
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1.5 text-sm hover:bg-muted"
        >
          {k('to_make')}
          {todo.receiptCount > 0 && (
            <span className="rounded-full bg-primary/10 px-2 text-xs font-semibold text-primary">{todo.receiptCount}</span>
          )}
        </Link>
      </div>

      <div className="relative w-full max-w-md">
        <label htmlFor={`${ids}-search`} className="sr-only">{k('search')}</label>
        <Search aria-hidden className="pointer-events-none absolute start-3 top-3 h-4 w-4 text-gray-500" />
        <input
          id={`${ids}-search`}
          className="form-input w-full"
          style={{ paddingInlineStart: '2.25rem' }}
          dir="auto"
          placeholder={k('search')}
          autoComplete="off"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm">
          <span className="block text-muted-foreground">{k('dates')}</span>
          <select className={select} value={period.mode} onChange={(e) => setMode(e.target.value as ReceiptsPeriod['mode'])}>
            <option value="month">{d('month')}</option>
            <option value="year">{d('year')}</option>
            <option value="dates">{k('own_dates')}</option>
          </select>
        </label>
        {period.mode === 'month' && (
          <label className="text-sm">
            <span className="sr-only">{d('month')}</span>
            <select className={select} value={period.value} onChange={(e) => setPeriod({ mode: 'month', value: e.target.value })}>
              {months.map((m) => (
                <option key={m} value={m}>{monthName(m)}</option>
              ))}
            </select>
          </label>
        )}
        {period.mode === 'year' && (
          <label className="text-sm">
            <span className="sr-only">{d('year')}</span>
            <select className={select} value={period.value} onChange={(e) => setPeriod({ mode: 'year', value: e.target.value })}>
              {years.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </label>
        )}
        {period.mode === 'dates' && (
          <>
            <label className="text-sm">
              <span className="block text-muted-foreground">{k('from')}</span>
              <input type="date" className={select} value={period.from} max={period.to} onChange={(e) => setPeriod({ ...period, from: e.target.value })} />
            </label>
            <label className="text-sm">
              <span className="block text-muted-foreground">{k('to')}</span>
              <input type="date" className={select} value={period.to} min={period.from} onChange={(e) => setPeriod({ ...period, to: e.target.value })} />
            </label>
          </>
        )}
        <label className="text-sm">
          <span className="block text-muted-foreground">{k('sent_or_not')}</span>
          <select className={select} value={sent} onChange={(e) => setSent(e.target.value as SentFilter)} data-testid="receipts-sent-filter">
            <option value="all">{k('any')}</option>
            <option value="sent">{k('sent')}</option>
            <option value="not_sent">{k('not_sent')}</option>
          </select>
        </label>
        <label className="text-sm">
          <span className="block text-muted-foreground">{k('kind')}</span>
          <select className={select} value={kind} onChange={(e) => setKind(e.target.value as KindFilter)}>
            <option value="all">{k('any')}</option>
            <option value="receipt">{k('kind_receipt')}</option>
            <option value="refund">{k('kind_refund')}</option>
          </select>
        </label>
      </div>

      <div aria-live="polite">
        {rowsQuery.isLoading && <p role="status" className="text-sm text-muted-foreground">{t('common.loading')}</p>}
        {rowsQuery.isError && <p className="alert-error">{k('load_failed')}</p>}
        {!rowsQuery.isLoading && !rowsQuery.isError && shown.length === 0 && (
          <p className="text-sm text-muted-foreground" data-testid="receipts-empty">
            {receipts.length === 0 ? k('none_in_period') : k('none_match')}
          </p>
        )}
      </div>

      {shown.length > 0 && (
        <>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={allTicked} onChange={tickAll} />
            {allTicked ? k('untick_all') : k('tick_all', { count: shown.length })}
          </label>
          <ul className="divide-y rounded border bg-background" data-testid="receipts-list">
            {shown.map((r) => {
              const state = sentState(r);
              return (
                <li key={r.id} className="flex items-center gap-3 px-3 py-2 text-sm" data-testid="receipts-row">
                  <input
                    type="checkbox"
                    aria-label={k('tick_one', { number: r.external_document_number ?? '' })}
                    checked={ticked.has(r.id)}
                    onChange={() => toggle(r.id)}
                  />
                  <div className="min-w-0 flex-1 sm:grid sm:grid-cols-[5rem_5rem_1fr_6rem_8rem] sm:items-center sm:gap-3">
                    <span className="font-semibold sm:font-normal">#{r.external_document_number ?? ''}</span>
                    <span className="text-muted-foreground sm:text-foreground"><span className="sm:hidden"> · </span>{dayName(r.paid_at)}</span>
                    <span className="block truncate font-semibold sm:font-normal" dir="auto">
                      {r.person?.name ?? ''}
                      {r.offering?.name ? <span className="text-muted-foreground"> · {r.offering.name}</span> : null}
                    </span>
                    <span>{formatCurrency(r.total_amount_minor, r.currency, i18n.language)}</span>
                    <span className="text-xs">
                      {noCopy(r) ? <span className="rounded-full bg-muted px-2 text-muted-foreground">{k('no_copy')}</span> : sentLabel(state)}
                    </span>
                  </div>
                  {!noCopy(r) && (
                    <button
                      type="button"
                      className="font-semibold text-primary underline disabled:opacity-50"
                      onClick={() => void open(r.id)}
                      disabled={opening === r.id}
                    >
                      {k('open')}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {openError && <p className="alert-error text-sm">{openError}</p>}

          {(summary.listedOnly > 0 || todo.receiptCount > 0) && (
            <div className="space-y-1 rounded bg-muted/50 p-3 text-sm" data-testid="receipts-before-download">
              {summary.listedOnly > 0 && <p>{k('cant_go_in', { count: summary.listedOnly })}</p>}
              {todo.receiptCount > 0 && (
                <p>
                  {k('still_to_make', { count: todo.receiptCount })}{' '}
                  <Link to={RECEIPTS_TO_MAKE_PATH} className="font-semibold text-primary underline">{d('make_them')}</Link>
                </p>
              )}
            </div>
          )}

          <Button
            variant="primary"
            className="w-full"
            onClick={download}
            disabled={zip.busy || summary.inFile.length === 0}
            isLoading={zip.busy}
            data-testid="receipts-download"
          >
            {k('download', { count: summary.inFile.length })}
          </Button>
          <p className="text-center text-xs text-muted-foreground">
            {tickedShown > 0 ? k('download_ticked_hint') : k('download_shown_hint')}
          </p>
          <div aria-live="polite">
            {zip.progress && <p role="status" className="text-sm">{d('preparing', { done: zip.progress.done, of: zip.progress.of })}</p>}
            {zip.error && <p className="alert-error">{zip.error}</p>}
          </div>
          {zip.done && <ReceiptsZipResult done={zip.done} busy={zip.busy} onTryAgain={download} />}
        </>
      )}
    </div>
  );
}
