import { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatCurrency, formatDate, localeFor } from '@shared/format';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';
import { currencyOf } from '@shared/currency';
import { receiptBox } from '@shared/paymentReceipt';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { MadeNotSent, type MadeReceipt } from '@/features/receipts/MadeNotSent';
import { PaymentReceiptBox } from '@/features/receipts/PaymentReceiptBox';
import { PaymentReceiptService } from '@/features/receipts/paymentReceiptService';
import { PayDirectService } from '@/features/pay-direct/payDirectService';
import { ScreenshotsToMatch } from '@/features/pay-direct/ScreenshotsToMatch';
import { OwedItemRow } from '../components/OwedItemRow';
import { CashToConfirm } from '../components/CashToConfirm';
import { ImportedReceiptRow, type RowState } from '../import/ImportedReceiptRow';
import { ImportedReceiptsService, type ImportedIncome } from '../import/importedReceipts';
import type { PaymentToReceipt, PaymentsTodoTab } from './paymentsTodo';
import { usePaymentsTodo } from './usePaymentsTodo';

/** How many rows show before "Show more". */
const PAGE = 30;

type Todo = ReturnType<typeof usePaymentsTodo>;

/**
 * The three tabs at the top of Finance > Payments (owner, 28 Dec 2026): All payments, Needs a
 * receipt, Needs recording, each with how many are waiting. All payments is the page as it was.
 */
export function PaymentsTodoTabs({
  tab,
  onChange,
  todo,
}: {
  tab: PaymentsTodoTab;
  onChange: (tab: PaymentsTodoTab) => void;
  todo: Todo;
}) {
  const { t } = useTranslation();
  const tabs: Array<{ id: PaymentsTodoTab; label: string; count?: number }> = [
    { id: 'all', label: t('finance.todo.tab_all') },
    ...(todo.receiptsOn ? [{ id: 'receipts' as const, label: t('finance.todo.tab_receipts'), count: todo.receiptCount }] : []),
    { id: 'record', label: t('finance.todo.tab_record'), count: todo.recordCount },
  ];
  return (
    <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('finance.todo.tabs_label')}>
      {tabs.map((x) => {
        const on = x.id === tab;
        return (
          <button
            key={x.id}
            type="button"
            role="tab"
            aria-selected={on}
            data-testid={`todo-tab-${x.id}`}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm ${
              on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:bg-muted'
            }`}
            onClick={() => onChange(x.id)}
          >
            {x.label}
            {x.count !== undefined && x.count > 0 && (
              <span
                className={`rounded-full px-2 text-xs font-semibold ${
                  on ? 'bg-background text-primary' : 'bg-primary/10 text-primary'
                }`}
              >
                {x.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

type Row =
  | { kind: 'payment'; key: string; date: string; payment: PaymentToReceipt }
  | { kind: 'imported'; key: string; date: string; income: ImportedIncome };

/**
 * Needs a receipt: every payment with no receipt yet, new ones and rows from an imported sheet,
 * newest first. Each new payment has its own receipt box; each sheet row is the same row as on the
 * Import page. "Make N receipts" makes every ticked one, one receipt each, never twice, and sends
 * nothing (owner, 29 Dec 2026); the made ones wait at the top for Send receipt.
 */
export function NeedsReceiptList({ todo }: { todo: Todo }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const locale = localeFor(i18n.language);
  const currency = currencyOf(tenant?.currency);
  const [shown, setShown] = useState(PAGE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [states, setStates] = useState<Record<string, RowState>>({});
  const [refusals, setRefusals] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<{ made: number; failed: number } | null>(null);
  /** Made on this visit: they leave the list above, and wait here to be opened or sent. */
  const [made, setMade] = useState<MadeReceipt[]>([]);

  const onState = useCallback((id: string, state: RowState) => {
    setStates((prev) => (prev[id]?.ready === state.ready && prev[id]?.save === state.save ? prev : { ...prev, [id]: state }));
  }, []);

  const clientsQuery = useQuery({
    queryKey: queryKeys.importedIncomeClients(tenant?.id),
    queryFn: () => ImportedReceiptsService.clients(tenant!.id),
    enabled: !!tenant?.id && todo.importedOpen.length > 0,
  });
  const clients = useMemo(() => clientsQuery.data ?? [], [clientsQuery.data]);

  const rows: Row[] = useMemo(() => {
    const out: Row[] = [
      ...todo.needsReceipt.map((p) => ({ kind: 'payment' as const, key: `p:${p.id}`, date: p.paid_at ?? '', payment: p })),
      ...todo.importedOpen.map((r) => ({ kind: 'imported' as const, key: `i:${r.id}`, date: r.income_date, income: r })),
    ];
    return out.sort((a, b) => b.date.localeCompare(a.date));
  }, [todo.needsReceipt, todo.importedOpen]);

  /** Ready for "Make N receipts": a receipt can be made with nothing more to fill in. */
  const ready = (row: Row): boolean => {
    if (row.kind === 'imported') return states[row.income.id]?.ready === true;
    const p = row.payment;
    const box = receiptBox(p, { invoicingProvider: tenant?.invoicing_provider, clientEmail: p.person?.email });
    return box.state === 'can_create' && !box.needsEmail;
  };

  const money = (minor: number, cur?: string) => formatCurrency(minor, cur ? currencyOf(cur) : currency, locale);
  const day = (iso: string) =>
    iso.length === 10
      ? formatDate(`${iso}T12:00:00Z`, locale, { timeZone: STUDIO_TIME_ZONE })
      : formatDate(iso, locale, { timeZone: STUDIO_TIME_ZONE });
  const nameOf = (row: Row) =>
    (row.kind === 'payment' ? row.payment.person?.name : row.income.payer_name) ?? t('finance.import.receipts.no_name');
  const madeItem = (row: Row, paymentId: string): MadeReceipt => ({
    paymentId,
    name: nameOf(row),
    facts: [
      row.date ? day(row.date) : null,
      row.kind === 'payment' ? money(row.payment.total_amount_minor, row.payment.currency) : money(row.income.amount_minor),
    ]
      .filter(Boolean)
      .join(' · '),
  });
  const addMade = (items: MadeReceipt[]) =>
    setMade((prev) => [...prev, ...items.filter((m) => !prev.some((x) => x.paymentId === m.paymentId))]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.paymentsTodoReceipts() });
    await queryClient.invalidateQueries({ queryKey: queryKeys.importedIncome() });
    await queryClient.invalidateQueries({ queryKey: queryKeys.paymentReceipt() });
    await queryClient.invalidateQueries({ queryKey: queryKeys.paymentsLog() });
    await queryClient.invalidateQueries({ queryKey: queryKeys.studentDetailPayments() });
    await queryClient.invalidateQueries({ queryKey: queryKeys.studentDetailImportedIncome() });
  };

  const make = useMutation({
    mutationFn: async (list: Row[]) => {
      const done: MadeReceipt[] = [];
      const failed: Record<string, string> = {};
      const imported: Array<Extract<Row, { kind: 'imported' }>> = [];
      for (const r of list) {
        if (r.kind !== 'imported') continue;
        // An email still being typed is saved first; the receipt is made with what is saved.
        if ((await states[r.income.id]?.save()) === false) failed[r.key] = t('finance.import.receipts.refusal.no_email');
        else imported.push(r);
      }
      if (imported.length > 0) {
        const results = await ImportedReceiptsService.make(imported.map((r) => ({ income_id: r.income.id })));
        for (const res of results) {
          const row = imported.find((r) => r.income.id === res.income_id)!;
          if (res.ok) done.push(madeItem(row, res.payment_id));
          else failed[row.key] = t(`finance.import.receipts.refusal.${res.reason}`);
        }
      }
      // One at a time: the receipt service is asked once per payment, and a refusal stops only that row.
      for (const r of list) {
        if (r.kind !== 'payment') continue;
        try {
          await PaymentReceiptService.create(r.payment.id, 'later');
          done.push(madeItem(r, r.payment.id));
        } catch (err) {
          const reason = (err as { reason?: string }).reason;
          failed[r.key] = reason ? t(`finance.receipt_box.refusal.${reason}`) : friendlyError(err, t);
        }
      }
      return { done, failed, asked: list.map((r) => r.key) };
    },
    onSuccess: ({ done, failed, asked }) => {
      setRefusals((prev) => {
        const next = { ...prev };
        for (const key of asked) delete next[key];
        return { ...next, ...failed };
      });
      addMade(done);
      setSummary({ made: done.length, failed: Object.keys(failed).length });
      setSelected(new Set());
    },
    onSettled: () => refresh(),
  });

  if (todo.isLoading) return <p role="status">{t('common.loading')}</p>;
  if (todo.error) return <div className="alert-error" role="alert">{friendlyError(todo.error, t)}</div>;

  const madeList = <MadeNotSent items={made} onChanged={() => void refresh()} />;
  if (rows.length === 0) {
    return (
      <section className="space-y-3">
        <p className="text-sm text-muted-foreground" data-testid="todo-receipts-empty">{t('finance.todo.receipts_none')}</p>
        {madeList}
      </section>
    );
  }

  const readyRows = rows.slice(0, shown).filter(ready);
  const chosen = readyRows.filter((r) => selected.has(r.key));
  const allChosen = readyRows.length > 0 && chosen.length === readyRows.length;
  const busy = make.isPending;
  const toggle = (key: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  return (
    <section className="space-y-3" data-testid="todo-receipts">
      <p className="text-sm text-muted-foreground">
        {t('finance.todo.receipts_intro')} {t('finance.import.receipts.intro')}
      </p>

      {make.error && <div className="alert-error" role="alert">{friendlyError(make.error, t)}</div>}
      {summary && (
        <p className="text-sm" role="status">
          {summary.made > 0 && t('finance.import.receipts.summary_made', { count: summary.made })}
          {summary.failed > 0 && ` ${t('finance.import.receipts.summary_failed', { count: summary.failed })}`}
        </p>
      )}
      {madeList}

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={allChosen}
            disabled={readyRows.length === 0 || busy}
            onChange={(e) => setSelected(e.target.checked ? new Set(readyRows.map((r) => r.key)) : new Set())}
          />
          {t('finance.import.receipts.select_all', { count: readyRows.length })}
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

      <ul className="space-y-2 text-sm">
        {rows.slice(0, shown).map((row) => {
          const refusal = refusals[row.key];
          if (row.kind === 'imported') {
            const r = row.income;
            return (
              <ImportedReceiptRow
                key={row.key}
                row={r}
                clients={clients}
                facts={[day(r.income_date), money(r.amount_minor), r.job_name].filter(Boolean).join(' · ')}
                badge={<Badge variant="secondary">{t('finance.todo.from_sheet')}</Badge>}
                selected={selected.has(row.key)}
                busy={busy}
                making={busy && make.variables?.length === 1 && make.variables[0].key === row.key}
                refusal={refusal}
                onSelect={(on) => toggle(row.key, on)}
                onMake={() => make.mutate([row])}
                onState={onState}
              />
            );
          }
          const p = row.payment;
          return (
            <li key={row.key} className="rounded border p-3" data-testid="todo-receipt-row">
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1"
                  aria-label={t('finance.todo.select_row', { name: p.person?.name ?? '' })}
                  checked={selected.has(row.key) && ready(row)}
                  disabled={!ready(row) || busy}
                  onChange={(e) => toggle(row.key, e.target.checked)}
                />
                <div className="min-w-0 flex-1">
                  <p className="font-medium" dir="auto">{nameOf(row)}</p>
                  <p className="text-muted-foreground">
                    {[
                      p.paid_at ? day(p.paid_at) : null,
                      money(p.total_amount_minor, p.currency),
                      p.payment_method ? t(`finance.payment_method.${p.payment_method}`, { defaultValue: p.payment_method }) : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <PaymentReceiptBox
                    paymentId={p.id}
                    onMade={() => addMade([madeItem(row, p.id)])}
                    onChanged={() => void refresh()}
                  />
                </div>
              </div>
              {refusal && <p className="mt-1 text-destructive" role="alert">{refusal}</p>}
            </li>
          );
        })}
      </ul>

      {rows.length > shown && (
        <Button type="button" variant="outline" size="sm" onClick={() => setShown((n) => n + PAGE)}>
          {t('finance.todo.show_more', { count: rows.length - shown })}
        </Button>
      )}
    </section>
  );
}

/**
 * Needs recording: money that came in but isn't recorded yet. A client's screenshot on what
 * they owe (record it right there, prefilled), cash the teachers noted, and screenshots
 * forwarded to the studio's payments address. The same rows and buttons as everywhere else.
 */
export function NeedsRecordingList({ todo }: { todo: Todo }) {
  const { t } = useTranslation();
  const proofs = useQuery({
    queryKey: queryKeys.clientPaymentProofs(),
    queryFn: () => PayDirectService.listProofs(30),
    enabled: todo.owedProof.length > 0,
  });
  const screenshotFor = (requestId: string | null, engagementId: string) =>
    (proofs.data ?? []).find((p) => (requestId ? p.payment_request_id === requestId : p.engagement_id === engagementId))
      ?.image_url ?? null;

  if (todo.isLoading) return <p role="status">{t('common.loading')}</p>;
  if (todo.recordCount === 0) {
    return <p className="text-sm text-muted-foreground" data-testid="todo-record-empty">{t('finance.todo.record_none')}</p>;
  }

  return (
    <section className="space-y-4" data-testid="todo-record">
      <p className="text-sm text-muted-foreground">{t('finance.todo.record_intro')}</p>
      {todo.owedProof.length > 0 && (
        <ul className="space-y-2">
          {todo.owedProof.map((item) => {
            const picture = screenshotFor(item.requestId, item.engagementId);
            return (
              <li key={item.key} className="rounded border px-3" data-testid="todo-record-row">
                <p className="pt-3 text-sm font-semibold" dir="auto">
                  {item.personName}
                  {picture && (
                    <>
                      {' · '}
                      <a href={picture} target="_blank" rel="noreferrer" className="font-normal text-primary underline">
                        {t('pay_direct.studio.open_screenshot')}
                      </a>
                    </>
                  )}
                </p>
                <ul>
                  <OwedItemRow item={item} />
                </ul>
              </li>
            );
          })}
        </ul>
      )}
      <CashToConfirm />
      {todo.toMatchCount > 0 && <ScreenshotsToMatch />}
    </section>
  );
}

/**
 * Finance page: one line with what is waiting, opening the list in one tap. Hidden when
 * nothing is waiting.
 */
export function PaymentsTodoTile() {
  const { t } = useTranslation();
  const todo = usePaymentsTodo();
  if (!todo.on || (todo.receiptCount === 0 && todo.recordCount === 0)) return null;
  const parts = [
    todo.receiptCount > 0 ? t('finance.todo.tile_receipts', { count: todo.receiptCount }) : null,
    todo.recordCount > 0 ? t('finance.todo.tile_record', { count: todo.recordCount }) : null,
  ].filter(Boolean);
  const to = `/admin/finance/payments?todo=${todo.receiptCount > 0 ? 'receipts' : 'record'}`;
  return (
    <Link
      to={to}
      data-testid="payments-todo-tile"
      className="block rounded-lg border border-primary/30 bg-primary/5 p-4 font-semibold text-primary hover:bg-primary/10"
    >
      {t('finance.todo.tile', { what: parts.join(' · ') })}
    </Link>
  );
}
