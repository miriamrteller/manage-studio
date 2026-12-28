import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatCurrency, formatDate, localeFor } from '@shared/format';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';
import { currencyOf } from '@shared/currency';
import { receiptBox } from '@shared/paymentReceipt';
import {
  MANUAL_PAYMENT_METHODS,
  manualPaymentMethodFromText,
  type ManualPaymentMethod,
} from '@shared/paymentMethods';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { PaymentReceiptBox } from '@/features/receipts/PaymentReceiptBox';
import { PaymentReceiptService } from '@/features/receipts/paymentReceiptService';
import { PayDirectService } from '@/features/pay-direct/payDirectService';
import { ScreenshotsToMatch } from '@/features/pay-direct/ScreenshotsToMatch';
import { OwedItemRow } from '../components/OwedItemRow';
import { CashToConfirm } from '../components/CashToConfirm';
import {
  ImportedReceiptsService,
  importedRowReady,
  prefilledEmail,
  type ImportedIncome,
} from '../import/importedReceipts';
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
 * newest first. Each new payment has its own receipt box; each sheet row works as on the Import
 * page. "Send all" sends every row that is ready (has an email), one receipt each, never twice.
 */
export function NeedsReceiptList({ todo }: { todo: Todo }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const locale = localeFor(i18n.language);
  const currency = currencyOf(tenant?.currency);
  const [shown, setShown] = useState(PAGE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [methods, setMethods] = useState<Record<string, ManualPaymentMethod>>({});
  const [refusals, setRefusals] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<{ sent: number; failed: number } | null>(null);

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

  const emailFor = (r: ImportedIncome) => (emails[r.id] ?? prefilledEmail(r, clients)).trim().toLowerCase();
  const methodFor = (r: ImportedIncome) => methods[r.id] ?? manualPaymentMethodFromText(r.payment_method);
  /** Ready to go in "Send all": a receipt can be made and emailed with nothing more to fill in. */
  const ready = (row: Row): boolean => {
    if (row.kind === 'imported') return importedRowReady(row.income, emailFor(row.income), methodFor(row.income));
    const p = row.payment;
    const box = receiptBox(p, { invoicingProvider: tenant?.invoicing_provider, clientEmail: p.person?.email });
    return box.state === 'can_create' && !!p.person?.email?.trim();
  };

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.paymentsTodoReceipts() });
    await queryClient.invalidateQueries({ queryKey: queryKeys.importedIncome() });
    await queryClient.invalidateQueries({ queryKey: queryKeys.paymentReceipt() });
    await queryClient.invalidateQueries({ queryKey: queryKeys.paymentsLog() });
  };

  const send = useMutation({
    mutationFn: async ({ list, createOnly }: { list: Row[]; createOnly?: boolean }) => {
      let sent = 0;
      const failed: Record<string, string> = {};
      const imported = list.filter((r): r is Extract<Row, { kind: 'imported' }> => r.kind === 'imported');
      if (imported.length > 0) {
        const results = await ImportedReceiptsService.send(
          imported.map((r) => ({ income_id: r.income.id, email: emailFor(r.income), method: methodFor(r.income) ?? undefined })),
          { createOnly },
        );
        for (const res of results) {
          if (res.ok) sent += 1;
          else failed[`i:${res.income_id}`] = t(`finance.import.receipts.refusal.${res.reason}`);
        }
      }
      // One at a time: the receipt service is asked once per payment, and a refusal stops only that row.
      for (const r of list) {
        if (r.kind !== 'payment') continue;
        try {
          await PaymentReceiptService.create(r.payment.id, 'email');
          sent += 1;
        } catch (err) {
          const reason = (err as { reason?: string }).reason;
          failed[r.key] = reason ? t(`finance.receipt_box.refusal.${reason}`) : friendlyError(err, t);
        }
      }
      return { sent, failed };
    },
    onSuccess: async ({ sent, failed }) => {
      setRefusals((prev) => ({ ...prev, ...failed }));
      setSummary({ sent, failed: Object.keys(failed).length });
      setSelected(new Set());
      await refresh();
    },
  });

  if (todo.isLoading) return <p role="status">{t('common.loading')}</p>;
  if (todo.error) return <div className="alert-error" role="alert">{friendlyError(todo.error, t)}</div>;
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground" data-testid="todo-receipts-empty">{t('finance.todo.receipts_none')}</p>;
  }

  const readyRows = rows.filter(ready);
  const chosen = readyRows.filter((r) => selected.has(r.key));
  const allChosen = readyRows.length > 0 && readyRows.every((r) => selected.has(r.key));
  const busy = send.isPending;
  const money = (minor: number, cur?: string) => formatCurrency(minor, cur ? currencyOf(cur) : currency, locale);
  const day = (iso: string) =>
    iso.length === 10
      ? formatDate(`${iso}T12:00:00Z`, locale, { timeZone: STUDIO_TIME_ZONE })
      : formatDate(iso, locale, { timeZone: STUDIO_TIME_ZONE });
  const toggle = (key: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  return (
    <section className="space-y-3" data-testid="todo-receipts">
      <p className="text-sm text-muted-foreground">{t('finance.todo.receipts_intro')}</p>

      {send.error && <div className="alert-error" role="alert">{friendlyError(send.error, t)}</div>}
      {summary && (
        <p className="text-sm" role="status">
          {t('finance.todo.summary_sent', { count: summary.sent })}
          {summary.failed > 0 && ` ${t('finance.import.receipts.summary_failed', { count: summary.failed })}`}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={allChosen}
            disabled={readyRows.length === 0 || busy}
            onChange={(e) => setSelected(e.target.checked ? new Set(readyRows.map((r) => r.key)) : new Set())}
          />
          {t('finance.todo.select_ready', { count: readyRows.length })}
        </label>
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={chosen.length === 0 || busy}
          isLoading={busy && (send.variables?.list.length ?? 0) > 1}
          onClick={() => send.mutate({ list: chosen })}
        >
          {t('finance.todo.send_n', { count: chosen.length })}
        </Button>
      </div>

      <ul className="space-y-2 text-sm">
        {rows.slice(0, shown).map((row) => {
          const isReady = ready(row);
          const refusal = refusals[row.key];
          const check = (
            <input
              type="checkbox"
              className="mt-1"
              aria-label={t('finance.todo.select_row', {
                name: (row.kind === 'payment' ? row.payment.person?.name : row.income.payer_name) ?? '',
              })}
              checked={selected.has(row.key)}
              disabled={!isReady || busy}
              onChange={(e) => toggle(row.key, e.target.checked)}
            />
          );
          if (row.kind === 'payment') {
            const p = row.payment;
            return (
              <li key={row.key} className="rounded border p-3" data-testid="todo-receipt-row">
                <div className="flex items-start gap-2">
                  {check}
                  <div className="min-w-0 flex-1">
                    <p className="font-medium" dir="auto">{p.person?.name ?? t('finance.import.receipts.no_name')}</p>
                    <p className="text-muted-foreground">
                      {[
                        p.paid_at ? day(p.paid_at) : null,
                        money(p.total_amount_minor, p.currency),
                        p.payment_method ? t(`finance.payment_method.${p.payment_method}`, { defaultValue: p.payment_method }) : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    <PaymentReceiptBox paymentId={p.id} onChanged={() => void refresh()} />
                  </div>
                </div>
                {refusal && <p className="mt-1 text-destructive" role="alert">{refusal}</p>}
              </li>
            );
          }
          const r = row.income;
          const method = methodFor(r);
          return (
            <li key={row.key} className="rounded border p-3" data-testid="todo-receipt-row">
              <div className="flex items-start gap-2">
                {check}
                <div className="min-w-0 flex-1 space-y-2">
                  <div>
                    <p className="font-medium" dir="auto">
                      {r.payer_name ?? t('finance.import.receipts.no_name')}{' '}
                      <Badge variant="secondary">{t('finance.todo.from_sheet')}</Badge>
                    </p>
                    <p className="text-muted-foreground" dir="auto">
                      {[day(r.income_date), money(r.amount_minor), method ? t(`finance.import.receipts.methods.${method}`) : null, r.job_name]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    {!manualPaymentMethodFromText(r.payment_method) && (
                      <label className="block">
                        <span className="mb-1 block text-xs text-muted-foreground">{t('finance.import.receipts.method')}</span>
                        <select
                          className="form-input"
                          value={method ?? ''}
                          disabled={busy}
                          onChange={(e) => setMethods((prev) => ({ ...prev, [r.id]: e.target.value as ManualPaymentMethod }))}
                        >
                          {!method && <option value="">{t('finance.import.receipts.method_choose', { value: r.payment_method ?? '' })}</option>}
                          {MANUAL_PAYMENT_METHODS.map((m) => (
                            <option key={m} value={m}>
                              {t(`finance.import.receipts.methods.${m}`)}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label className="block min-w-[14rem] flex-1">
                      <span className="sr-only">{t('finance.import.receipts.email')}</span>
                      <input
                        type="email"
                        className="form-input w-full"
                        dir="ltr"
                        placeholder={t('finance.receipt_box.client_email')}
                        value={emails[r.id] ?? prefilledEmail(r, clients)}
                        disabled={busy}
                        onChange={(e) => setEmails((prev) => ({ ...prev, [r.id]: e.target.value }))}
                      />
                    </label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!isReady || busy}
                      isLoading={busy && send.variables?.list.length === 1 && send.variables.list[0].key === row.key}
                      onClick={() => send.mutate({ list: [row] })}
                    >
                      {t('finance.receipt_box.send')}
                    </Button>
                  </div>
                  <button
                    type="button"
                    className="block text-start text-xs text-muted-foreground underline hover:text-foreground disabled:opacity-50"
                    disabled={!isReady || busy}
                    onClick={() => send.mutate({ list: [row], createOnly: true })}
                  >
                    {t('finance.receipt_box.make_later')}
                  </button>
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
