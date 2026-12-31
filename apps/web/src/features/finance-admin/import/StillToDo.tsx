import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { formatCurrency } from '@shared/format';
import { majorToMinor } from '@shared/money';
import { currencyOf } from '@shared/currency';
import { studioDate } from '@shared/studioTime';
import { Button } from '@/components/ui/button';
import { FoldLine, StatePill } from '@/components/ui/fold';
import { useTenant } from '@/hooks/useTenant';
import { useFold } from '@/hooks/useFold';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { friendlyError } from '@/lib/userError';
import { queryKeys } from '@/lib/queryKeys';
import { FinanceImportService, type WaitingFill, type WaitingRow } from './financeImportService';
import { moneyRowFingerprint, moneyRowKey, parseAmount, type RowKind, type WaitingNeed } from './importRows';

interface Draft {
  kind?: RowKind;
  date?: string;
  amount?: string;
}

/** What a waiting row still needs, after what the studio has typed so far. */
export function missingAfterDraft(row: Pick<WaitingRow, 'needs'>, draft: Draft): WaitingNeed[] {
  return row.needs.filter((need) => {
    if (need === 'type') return !draft.kind;
    if (need === 'date') return !draft.date;
    const amount = parseAmount(draft.amount ?? '');
    return amount === null || majorToMinor(amount) === 0;
  });
}

/**
 * The fill-in for one row, with the fingerprint the row would have had if the sheet had held
 * these values, so importing the corrected sheet later doesn't add it twice.
 */
export function fillFor(row: WaitingRow, draft: Draft): WaitingFill {
  const kind = (row.needs.includes('type') ? draft.kind : row.row_data.kind) ?? 'income';
  const date = (row.needs.includes('date') ? draft.date : row.row_data.date) ?? '';
  let minor = row.needs.includes('amount')
    ? majorToMinor(parseAmount(draft.amount ?? '') ?? 0)
    : (row.row_data.amount_minor ?? 0);
  if (kind === 'expense') minor = Math.abs(minor);
  const fill: WaitingFill = {
    id: row.id,
    fingerprint: moneyRowFingerprint(
      moneyRowKey(kind, date, minor, row.row_data.name, row.row_data.receipt_book, row.row_data.receipt_number),
    ),
  };
  if (row.needs.includes('type')) fill.kind = kind;
  if (row.needs.includes('date')) fill.date = date;
  if (row.needs.includes('amount')) fill.amount_minor = minor;
  return fill;
}

/**
 * Finance -> Import: money rows from a sheet that still need a type, date or amount. They came in
 * with the import and wait here, with the full row from the sheet, until the studio fills them in
 * (one at a time, or the same answer for several ticked rows) or leaves them out. Until then they
 * count nowhere, so the money figures stay right.
 */
export function StillToDo() {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const currency = currencyOf(tenant?.currency);
  const today = studioDate();

  const rowsQuery = useQuery({
    queryKey: queryKeys.importWaitingRows(tenant?.id),
    queryFn: () => FinanceImportService.listWaiting(tenant!.id),
    enabled: !!tenant?.id,
  });
  const rows = useMemo(() => rowsQuery.data ?? [], [rowsQuery.data]);

  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<Draft>({});

  const kept = useKeptTyping({
    key: 'import-still-to-do',
    values: drafts,
    restore: setDrafts,
    ready: rowsQuery.isSuccess,
  });
  // One line until it is wanted; open when something typed earlier is still waiting to be saved.
  const [open, setOpen] = useFold('import.still-to-do', kept.shown);
  const forget = (ids: string[]) =>
    setDrafts((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.includes(id))));

  const refresh = () => {
    setTicked(new Set());
    void queryClient.invalidateQueries({ queryKey: queryKeys.importWaitingRows(tenant?.id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.financeImportBatches(tenant?.id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.expenseCategories(tenant?.id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.expenses(tenant?.id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.financeSummary() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.importedIncome(tenant?.id) });
  };

  const saveMutation = useMutation({
    mutationFn: (fills: WaitingFill[]) =>
      FinanceImportService.completeWaiting(
        fills.map((f) => (f.kind === 'expense' ? { ...f, category_name: t('finance.import.other_category') } : f)),
      ),
    onSuccess: (_, fills) => {
      forget(fills.map((f) => f.id));
      refresh();
    },
  });
  const leaveOutMutation = useMutation({
    mutationFn: (ids: string[]) => FinanceImportService.leaveOutWaiting(ids),
    onSuccess: (_, ids) => {
      forget(ids);
      refresh();
    },
  });

  if (rows.length === 0) return null;

  const draftOf = (id: string) => drafts[id] ?? {};
  const setDraft = (id: string, patch: Draft) => setDrafts((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  const toggle = (id: string) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const tickedRows = rows.filter((r) => ticked.has(r.id));
  const tickedNeeds = new Set(tickedRows.flatMap((r) => r.needs));
  const applyBulk = () => {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const r of tickedRows) {
        const patch: Draft = {};
        if (r.needs.includes('type') && bulk.kind) patch.kind = bulk.kind;
        if (r.needs.includes('date') && bulk.date) patch.date = bulk.date;
        if (r.needs.includes('amount') && bulk.amount) patch.amount = bulk.amount;
        next[r.id] = { ...next[r.id], ...patch };
      }
      return next;
    });
  };
  const readyTicked = tickedRows.filter((r) => missingAfterDraft(r, draftOf(r.id)).length === 0);

  const counts = {
    type: rows.filter((r) => r.needs.includes('type')).length,
    date: rows.filter((r) => r.needs.includes('date')).length,
    amount: rows.filter((r) => r.needs.includes('amount')).length,
  };
  const error = saveMutation.error ?? leaveOutMutation.error;

  return (
    <FoldLine
      titleId="still-to-do-title"
      title={t('finance.import.waiting.title')}
      aside={<StatePill tone="attention">{t('finance.import.waiting.rows_need', { count: rows.length })}</StatePill>}
      open={open}
      onToggle={setOpen}
    >
      <p className="text-sm text-gray-600">{t('finance.import.waiting.intro')}</p>
      <KeptTyping kept={kept} />
      <ul className="flex flex-wrap gap-2 text-sm">
        {(['date', 'amount', 'type'] as const)
          .filter((n) => counts[n] > 0)
          .map((n) => (
            <li key={n} className="rounded-full bg-muted px-3 py-1">
              {t(`finance.import.waiting.count_${n}`, { count: counts[n] })}
            </li>
          ))}
      </ul>

      {tickedRows.length > 0 && (
        <div className="flex flex-wrap items-end gap-3 rounded border border-border bg-muted/40 p-3 text-sm" role="group"
          aria-label={t('finance.import.waiting.bulk_label', { count: tickedRows.length })}>
          <span className="font-medium">{t('finance.import.waiting.ticked', { count: tickedRows.length })}</span>
          {tickedNeeds.has('type') && (
            <KindSelect value={bulk.kind} onChange={(kind) => setBulk((b) => ({ ...b, kind }))}
              label={t('finance.import.waiting.same_type')} />
          )}
          {tickedNeeds.has('date') && (
            <label className="block">
              <span className="mb-1 block">{t('finance.import.waiting.same_date')}</span>
              <input type="date" max={today} className="rounded border px-2 py-1 text-base" value={bulk.date ?? ''}
                onChange={(e) => setBulk((b) => ({ ...b, date: e.target.value }))} />
            </label>
          )}
          {tickedNeeds.has('amount') && (
            <label className="block">
              <span className="mb-1 block">{t('finance.import.waiting.same_amount')}</span>
              <input inputMode="decimal" className="w-28 rounded border px-2 py-1 text-base" value={bulk.amount ?? ''}
                onChange={(e) => setBulk((b) => ({ ...b, amount: e.target.value }))} />
            </label>
          )}
          <Button type="button" variant="outline" size="sm" onClick={applyBulk}>
            {t('finance.import.waiting.use_for_ticked')}
          </Button>
          <Button type="button" variant="primary" size="sm" disabled={readyTicked.length === 0}
            isLoading={saveMutation.isPending}
            onClick={() => saveMutation.mutate(readyTicked.map((r) => fillFor(r, draftOf(r.id))))}>
            {t('finance.import.waiting.save_ticked', { count: readyTicked.length })}
          </Button>
          <Button type="button" variant="ghost" size="sm" isLoading={leaveOutMutation.isPending}
            onClick={() => leaveOutMutation.mutate(tickedRows.map((r) => r.id))}>
            {t('finance.import.waiting.leave_out_ticked', { count: tickedRows.length })}
          </Button>
        </div>
      )}

      {error && (
        <div className="alert-error" role="alert">
          {friendlyError(error, t)}
        </div>
      )}

      <ul className="space-y-3">
        {rows.map((row) => {
          const draft = draftOf(row.id);
          const missing = missingAfterDraft(row, draft);
          const source = [row.file_name, row.sheet_name].filter(Boolean).join(' · ');
          return (
            <li key={row.id} className="rounded border p-3 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <label className="flex items-center gap-2 font-medium">
                  <input type="checkbox" checked={ticked.has(row.id)} onChange={() => toggle(row.id)} />
                  <span dir="auto">
                    {row.row_number
                      ? t('finance.import.waiting.row_from', { source, row: row.row_number })
                      : source}
                  </span>
                </label>
                <span className="text-amber-800">
                  {row.needs.map((n) => t(`finance.import.waiting.needs_${n}`)).join(' · ')}
                  {row.date_reason === 'future_date' && ` (${t('finance.import.waiting.future_date')})`}
                </span>
              </div>

              {/* The full row, under the sheet's own column names. */}
              <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
                {row.cells.map((c, i) => (
                  <div key={`${c.label}-${i}`} className="flex justify-between gap-3 border-b border-dashed border-border py-0.5">
                    <dt className="text-gray-600" dir="auto">{c.label}</dt>
                    <dd className="text-end [overflow-wrap:anywhere]" dir="auto">{c.value || '—'}</dd>
                  </div>
                ))}
              </dl>
              {row.cells.length === 0 && row.row_data.amount_minor !== undefined && (
                <p className="mt-1 text-gray-600">{formatCurrency(row.row_data.amount_minor, currency, i18n.language)}</p>
              )}

              <div className="mt-3 flex flex-wrap items-end gap-3">
                {row.needs.includes('type') && (
                  <KindSelect value={draft.kind} onChange={(kind) => setDraft(row.id, { kind })}
                    label={t('finance.import.waiting.type_label')} />
                )}
                {row.needs.includes('date') && (
                  <label className="block">
                    <span className="mb-1 block">{t('finance.import.waiting.date_label')}</span>
                    <input type="date" max={today} className="rounded border px-2 py-1 text-base" value={draft.date ?? ''}
                      onChange={(e) => setDraft(row.id, { date: e.target.value })} />
                  </label>
                )}
                {row.needs.includes('amount') && (
                  <label className="block">
                    <span className="mb-1 block">{t('finance.import.waiting.amount_label')}</span>
                    <input inputMode="decimal" className="w-28 rounded border px-2 py-1 text-base" value={draft.amount ?? ''}
                      onChange={(e) => setDraft(row.id, { amount: e.target.value })} />
                  </label>
                )}
                <Button type="button" variant="primary" size="sm" disabled={missing.length > 0}
                  isLoading={saveMutation.isPending && saveMutation.variables?.some((f) => f.id === row.id)}
                  onClick={() => saveMutation.mutate([fillFor(row, draft)])}>
                  {t('finance.import.waiting.save')}
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => leaveOutMutation.mutate([row.id])}>
                  {t('finance.import.waiting.leave_out')}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </FoldLine>
  );
}

function KindSelect({ value, onChange, label }: { value?: RowKind; onChange: (kind: RowKind) => void; label: string }) {
  const { t } = useTranslation();
  return (
    <label className="block">
      <span className="mb-1 block">{label}</span>
      <select className="rounded border px-2 py-1 text-base" value={value ?? ''}
        onChange={(e) => onChange(e.target.value as RowKind)}>
        <option value="" disabled>
          {t('finance.import.waiting.choose')}
        </option>
        <option value="income">{t('finance.import.kind.income')}</option>
        <option value="expense">{t('finance.import.kind.expense')}</option>
      </select>
    </label>
  );
}
