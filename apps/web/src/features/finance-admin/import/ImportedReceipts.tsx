import { useCallback, useId, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatCurrency } from '@shared/format';
import { currencyOf } from '@shared/currency';
import { receiptForManualPaymentPossible, receiptNotSentIsKnown } from '@shared/paymentReceipt';
import { Button } from '@/components/ui/button';
import { RememberedFold } from '@/components/ui/fold';
import { useTenant } from '@/hooks/useTenant';
import { friendlyError } from '@/lib/userError';
import { queryKeys } from '@/lib/queryKeys';
import { PaymentReceiptBox } from '@/features/receipts/PaymentReceiptBox';
import { MadeNotSent } from '@/features/receipts/MadeNotSent';
import { ImportedReceiptRow, type RowState } from './ImportedReceiptRow';
import { IncomeClientSelect } from './IncomeClientSelect';
import {
  ImportedReceiptsService,
  importedRowNoReceipts,
  matchesName,
  rowState,
  type ImportedIncome,
  type SendRefusal,
  type SendResult,
} from './importedReceipts';

/** Finance > Payments > Needs a receipt. */
export const RECEIPTS_IN_FINANCE_PATH = '/admin/finance/payments?todo=receipts';

/**
 * Finance -> Import: receipts for imported payments (owner, 29 Dec 2026). Emails save by
 * themselves; "Make receipt" turns the row into a payment recorded by hand and the studio's
 * invoicing service issues the receipt, with everything from the row; nothing is sent. The made
 * ones wait below for "Send receipt". Search by name finds a payment in every part of the list. Rows with a receipt from the old system are never offered one.
 * One line on the Import page until it is wanted, with a link to the same receipts in Finance.
 */
export function ImportedReceipts() {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const currency = currencyOf(tenant?.currency);
  const receiptsOff = (tenant?.invoicing_provider ?? 'none') === 'none';

  const rowsQuery = useQuery({
    queryKey: queryKeys.importedIncome(tenant?.id),
    queryFn: () => ImportedReceiptsService.list(tenant!.id),
    enabled: !!tenant?.id,
  });
  const clientsQuery = useQuery({
    queryKey: queryKeys.importedIncomeClients(tenant?.id),
    queryFn: () => ImportedReceiptsService.clients(tenant!.id),
    enabled: !!tenant?.id,
  });

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [states, setStates] = useState<Record<string, RowState>>({});
  const [refusals, setRefusals] = useState<Record<string, SendRefusal>>({});
  const [summary, setSummary] = useState<{ made: number; failed: number } | null>(null);
  /** Made on this visit: a client who gets no receipts stays in view, so it can be opened. */
  const [madeNow, setMadeNow] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const searchId = useId();

  const onState = useCallback((id: string, state: RowState) => {
    setStates((prev) => (prev[id]?.ready === state.ready && prev[id]?.save === state.save ? prev : { ...prev, [id]: state }));
  }, []);

  const allRows = useMemo(() => rowsQuery.data ?? [], [rowsQuery.data]);
  const clients = useMemo(() => clientsQuery.data ?? [], [clientsQuery.data]);
  const searching = search.trim() !== '';
  const rows = useMemo(() => allRows.filter((r) => matchesName(r, clients, search)), [allRows, clients, search]);
  const open = rows.filter((r) => rowState(r) === 'needs_receipt');
  const receipted = rows.filter((r) => rowState(r) === 'sent');
  const oldReceipts = rows.filter((r) => rowState(r) === 'old_receipt');
  // Made and waiting for the studio to send. A client who gets no receipts isn't waiting for one.
  const notSent = receipted.filter(
    (r) => !!r.payment && receiptNotSentIsKnown(r.payment) && (!importedRowNoReceipts(r) || madeNow.has(r.id)),
  );
  const done = receipted.filter((r) => !notSent.includes(r));

  const refresh = () =>
    Promise.all(
      [
        queryKeys.importedIncome(),
        queryKeys.importedIncomeClients(),
        queryKeys.paymentsTodoReceipts(),
        queryKeys.paymentsLog(),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );

  const make = useMutation({
    mutationFn: async (list: ImportedIncome[]) => {
      const failed: Record<string, SendRefusal> = {};
      const go: ImportedIncome[] = [];
      // An email still being typed is saved first; the receipt is made with what is saved.
      for (const r of list) {
        if ((await states[r.id]?.save()) === false) failed[r.id] = 'no_email';
        else go.push(r);
      }
      const results: SendResult[] = go.length ? await ImportedReceiptsService.make(go.map((r) => ({ income_id: r.id }))) : [];
      for (const r of results) if (!r.ok) failed[r.income_id] = r.reason;
      return { made: results.filter((r) => r.ok).map((r) => r.income_id), failed, asked: list.map((r) => r.id) };
    },
    onSuccess: ({ made, failed, asked }) => {
      setRefusals((prev) => {
        const next = { ...prev };
        for (const id of asked) delete next[id];
        return { ...next, ...failed };
      });
      setMadeNow((prev) => new Set([...prev, ...made]));
      setSummary({ made: made.length, failed: Object.keys(failed).length });
      setSelected(new Set());
    },
    // Also after a failure part of the way: some receipts may have been made.
    onSettled: () => refresh(),
  });

  if (!rowsQuery.data || allRows.length === 0) return null;

  const money = (minor: number) => formatCurrency(minor, currency, i18n.language);
  const date = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(i18n.language);
  const ready = (r: ImportedIncome) => states[r.id]?.ready === true;
  const selectable = open.filter(ready);
  const chosen = selectable.filter((r) => selected.has(r.id));
  const allSelected = selectable.length > 0 && chosen.length === selectable.length;
  const busy = make.isPending;

  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <RememberedFold
      id="import.receipts"
      titleId="imported-receipts-title"
      title={t('finance.import.receipts.title')}
      link={
        receiptForManualPaymentPossible(tenant?.invoicing_provider) && (
          <Link to={RECEIPTS_IN_FINANCE_PATH} className="font-medium text-primary underline underline-offset-2">
            {t('import_page.in_finance')}
          </Link>
        )
      }
    >
      <p className="text-sm text-gray-600">{t('finance.import.receipts.intro')}</p>

      {receiptsOff && (
        <p className="rounded border border-border bg-muted/40 px-3 py-2 text-sm" role="note">
          {t('finance.import.receipts.off_note')}{' '}
          <Link to="/admin/settings?tab=invoicing" className="font-medium text-primary underline">
            {t('finance.import.receipts.off_link')}
          </Link>
        </p>
      )}

      {make.error && (
        <div className="alert-error" role="alert">
          {make.error.message === 'receipts_unavailable'
            ? t('finance.import.receipts.unavailable')
            : friendlyError(make.error, t)}
        </div>
      )}
      {summary && (
        <p className="text-sm" role="status">
          {summary.made > 0 && t('finance.import.receipts.summary_made', { count: summary.made })}
          {summary.failed > 0 && ` ${t('finance.import.receipts.summary_failed', { count: summary.failed })}`}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-sm">
          <label htmlFor={searchId} className="sr-only">
            {t('finance.import.receipts.search')}
          </label>
          <Search aria-hidden className="pointer-events-none absolute start-3 top-3 h-4 w-4 text-gray-500" />
          <input
            id={searchId}
            className="form-input w-full"
            style={{ paddingInlineStart: '2.25rem' }}
            dir="auto"
            placeholder={t('finance.import.receipts.search')}
            autoComplete="off"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {searching && (
          <>
            <span className="text-sm text-gray-600" role="status">
              {t('finance.import.receipts.found', { shown: rows.length, count: allRows.length })}
            </span>
            <button type="button" className="text-sm text-primary underline" onClick={() => setSearch('')}>
              {t('common.clear')}
            </button>
          </>
        )}
      </div>

      {searching && open.length === 0 ? null : open.length === 0 ? (
        <p className="text-sm text-gray-600">{t('finance.import.receipts.none_open')}</p>
      ) : (
        <>
          {!receiptsOff && (
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={allSelected}
                  disabled={selectable.length === 0 || busy}
                  onChange={(e) => setSelected(e.target.checked ? new Set(selectable.map((r) => r.id)) : new Set())}
                />
                {t('finance.import.receipts.select_all', { count: selectable.length })}
              </label>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={chosen.length === 0 || busy}
                isLoading={busy && (make.variables?.length ?? 0) > 1}
                onClick={() => make.mutate(chosen)}
              >
                {t('finance.import.receipts.make_selected', { count: chosen.length })}
              </Button>
            </div>
          )}

          <ul className="space-y-2 text-sm">
            {open.map((r) => (
              <ImportedReceiptRow
                key={r.id}
                row={r}
                clients={clients}
                facts={[date(r.income_date), money(r.amount_minor), r.job_name].filter(Boolean).join(' · ')}
                receiptsOff={receiptsOff}
                selected={selected.has(r.id)}
                busy={busy}
                making={busy && make.variables?.length === 1 && make.variables[0].id === r.id}
                refusal={refusals[r.id] ? t(`finance.import.receipts.refusal.${refusals[r.id]}`) : null}
                onSelect={(on) => toggle(r.id, on)}
                onMake={() => make.mutate([r])}
                onState={onState}
              />
            ))}
          </ul>
        </>
      )}

      <MadeNotSent
        items={notSent.map((r) => ({
          paymentId: r.payment_id!,
          name: r.payer_name ?? t('finance.import.receipts.no_name'),
          facts: [date(r.income_date), money(r.amount_minor)].join(' · '),
        }))}
        onChanged={() => void queryClient.invalidateQueries({ queryKey: queryKeys.importedIncome() })}
      />

      {done.length > 0 && (
        <details className="text-sm" {...(searching ? { open: true } : {})}>
          <summary className="cursor-pointer font-medium">{t('finance.import.receipts.made_title', { count: done.length })}</summary>
          <ul className="mt-2 space-y-1">
            {done.map((r) => (
              <li key={r.id} dir="auto">
                {[date(r.income_date), r.payer_name, money(r.amount_minor)].filter(Boolean).join(' · ')} ·{' '}
                <IncomeClientSelect row={r} clients={clients} />
                {r.payment_id && (
                  <PaymentReceiptBox
                    paymentId={r.payment_id}
                    onChanged={() => void queryClient.invalidateQueries({ queryKey: queryKeys.importedIncome() })}
                  />
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      {oldReceipts.length > 0 && (
        <details className="text-sm" {...(searching ? { open: true } : {})}>
          <summary className="cursor-pointer font-medium">
            {t('finance.import.receipts.old_title', { count: oldReceipts.length })}
          </summary>
          <ul className="mt-2 space-y-1">
            {oldReceipts.map((r) => (
              <li key={r.id} dir="auto">
                {[date(r.income_date), r.payer_name, money(r.amount_minor)].filter(Boolean).join(' · ')} ·{' '}
                <IncomeClientSelect row={r} clients={clients} /> ·{' '}
                {t('finance.import.receipts.old_number', {
                  number: [r.receipt_book, r.receipt_number].filter(Boolean).join('/'),
                })}
              </li>
            ))}
          </ul>
        </details>
      )}
    </RememberedFold>
  );
}
