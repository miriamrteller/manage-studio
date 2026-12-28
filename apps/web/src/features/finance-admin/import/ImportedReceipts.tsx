import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatCurrency } from '@shared/format';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import {
  ImportedReceiptsService,
  prefilledEmail,
  rowState,
  type ClientContact,
  type ImportedIncome,
  type SendRefusal,
  type SendResult,
} from './importedReceipts';
import {
  MANUAL_PAYMENT_METHODS,
  manualPaymentMethodFromText,
  type ManualPaymentMethod,
} from '@shared/paymentMethods';
import { friendlyError } from '@/lib/userError';
import { currencyOf } from '@shared/currency';
import { PaymentReceiptBox, useReceiptBoxOn } from '@/features/receipts/PaymentReceiptBox';

import { queryKeys } from '@/lib/queryKeys';
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Finance -> Import: imported payments that have no receipt yet. "Send receipt" turns the row
 * into a payment recorded by hand and the studio's invoicing service issues the receipt, with
 * everything from the row. Rows with a receipt from the old system are never offered one.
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

  const [emails, setEmails] = useState<Record<string, string>>({});
  const [methods, setMethods] = useState<Record<string, ManualPaymentMethod>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [refusals, setRefusals] = useState<Record<string, SendRefusal>>({});
  const [summary, setSummary] = useState<{ sent: number; failed: number; made: boolean } | null>(null);
  // True while the press came from one row's small "make it now, send it later" link.
  const singleRowPress = useRef(false);
  const madeOnly = useRef(false);

  const rows = useMemo(() => rowsQuery.data ?? [], [rowsQuery.data]);
  const open = rows.filter((r) => rowState(r) === 'needs_receipt');
  const sent = rows.filter((r) => rowState(r) === 'sent');
  const oldReceipts = rows.filter((r) => rowState(r) === 'old_receipt');

  // Prefilled: the row's email, else the linked client's (editable).
  const clients = useMemo(() => clientsQuery.data ?? [], [clientsQuery.data]);
  const prefilled = useMemo(() => {
    const out: Record<string, string> = {};
    for (const r of open) {
      out[r.id] = prefilledEmail(r, clients);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open comes from rows, which is listed
  }, [rows, clients]);

  const emailFor = (r: ImportedIncome) => (emails[r.id] ?? prefilled[r.id] ?? '').trim().toLowerCase();
  const methodFor = (r: ImportedIncome) => methods[r.id] ?? manualPaymentMethodFromText(r.payment_method);
  const ready = (r: ImportedIncome) => EMAIL_RE.test(emailFor(r)) && !!methodFor(r) && !!r.payer_name?.trim();

  // The receipt box (24 Dec 2026): Send receipt makes and emails it, as before. Under one row's
  // button, a small quiet link makes it now so it can be sent later (owner, 24 Dec 13:23Z).
  const receiptBoxOn = useReceiptBoxOn();
  const sendMutation = useMutation({
    mutationFn: (list: ImportedIncome[]) =>
      ImportedReceiptsService.send(
        list.map((r) => ({ income_id: r.id, email: emailFor(r), method: methodFor(r) ?? undefined })),
        { createOnly: (madeOnly.current = receiptBoxOn && list.length === 1 && singleRowPress.current) },
      ),
    onSuccess: async (results: SendResult[]) => {
      const next: Record<string, SendRefusal> = {};
      for (const r of results) if (!r.ok) next[r.income_id] = r.reason;
      setRefusals((prev) => ({ ...prev, ...next }));
      setSummary({ sent: results.filter((r) => r.ok).length, failed: Object.keys(next).length, made: madeOnly.current });
      setSelected(new Set());
      await queryClient.invalidateQueries({ queryKey: queryKeys.importedIncome() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.importedIncomeClients() });
    },
  });

  if (!rowsQuery.data || rows.length === 0) return null;

  const money = (minor: number) => formatCurrency(minor, currency, i18n.language);
  const date = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(i18n.language);
  const selectable = open.filter(ready);
  const selectedRows = open.filter((r) => selected.has(r.id) && ready(r));
  const allSelected = selectable.length > 0 && selectable.every((r) => selected.has(r.id));
  const busy = sendMutation.isPending;

  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <section className="space-y-3" aria-labelledby="imported-receipts-title">
      <h2 id="imported-receipts-title" className="scroll-mt-20 text-xl font-semibold">
        {t('finance.import.receipts.title')}
      </h2>
      <p className="text-sm text-gray-600">
        {t('finance.import.receipts.intro')}
      </p>

      {receiptsOff && (
        <p className="rounded border border-border bg-muted/40 px-3 py-2 text-sm" role="note">
          {t('finance.import.receipts.off_note')}{' '}
          <Link to="/admin/settings?tab=invoicing" className="font-medium text-primary underline">
            {t('finance.import.receipts.off_link')}
          </Link>
        </p>
      )}

      {sendMutation.error && (
        <div className="alert-error" role="alert">
          {sendMutation.error.message === 'receipts_unavailable'
            ? t('finance.import.receipts.unavailable')
            : friendlyError(sendMutation.error, t)}
        </div>
      )}
      {summary && (
        <p className="text-sm" role="status">
          {t(summary.made ? 'finance.import.receipts.summary_made' : 'finance.import.receipts.summary_sent', { count: summary.sent })}
          {summary.failed > 0 && ` ${t('finance.import.receipts.summary_failed', { count: summary.failed })}`}
        </p>
      )}

      {open.length === 0 ? (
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
                disabled={selectedRows.length === 0 || busy}
                isLoading={busy && (sendMutation.variables?.length ?? 0) > 1}
                onClick={() => {
                  singleRowPress.current = false;
                  sendMutation.mutate(selectedRows);
                }}
              >
                {t('finance.import.receipts.send_selected', { count: selectedRows.length })}
              </Button>
            </div>
          )}

          <ul className="space-y-2 text-sm">
            {open.map((r) => {
              const method = methodFor(r);
              const refusal = refusals[r.id];
              const isSending = busy && sendMutation.variables?.some((v) => v.id === r.id);
              return (
                <li key={r.id} className="flex flex-wrap items-end gap-3 rounded border p-3">
                  {!receiptsOff && (
                    <input
                      type="checkbox"
                      className="mb-2"
                      aria-label={t('finance.import.receipts.select_row', { name: r.payer_name ?? '' })}
                      checked={selected.has(r.id)}
                      disabled={!ready(r) || busy}
                      onChange={(e) => toggle(r.id, e.target.checked)}
                    />
                  )}
                  <div className="min-w-[12rem] flex-1">
                    <p className="font-medium" dir="auto">
                      {r.payer_name ?? t('finance.import.receipts.no_name')}
                    </p>
                    <p className="text-gray-600" dir="auto">
                      {[date(r.income_date), money(r.amount_minor), r.job_name].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <IncomeClientSelect row={r} clients={clients} disabled={busy} labelled />
                  <label className="block">
                    <span className="mb-1 block text-xs text-gray-600">{t('finance.import.receipts.method')}</span>
                    <select
                      className="form-input"
                      value={method ?? ''}
                      disabled={receiptsOff || busy}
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
                  <label className="block min-w-[14rem] flex-1">
                    <span className="mb-1 block text-xs text-gray-600">{t('finance.import.receipts.email')}</span>
                    <input
                      type="email"
                      className="form-input w-full"
                      dir="ltr"
                      value={emails[r.id] ?? prefilled[r.id] ?? ''}
                      disabled={receiptsOff || busy}
                      onChange={(e) => setEmails((prev) => ({ ...prev, [r.id]: e.target.value }))}
                    />
                  </label>
                  {!receiptsOff && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!ready(r) || busy}
                      isLoading={isSending && sendMutation.variables?.length === 1}
                      onClick={() => {
                        singleRowPress.current = false;
                        sendMutation.mutate([r]);
                      }}
                    >
                      {t('finance.import.receipts.send')}
                    </Button>
                  )}
                  {!receiptsOff && receiptBoxOn && (
                    <button
                      type="button"
                      className="block w-full text-start text-xs text-muted-foreground underline hover:text-foreground disabled:opacity-50"
                      disabled={!ready(r) || busy}
                      onClick={() => {
                        singleRowPress.current = true;
                        sendMutation.mutate([r]);
                      }}
                    >
                      {t('finance.receipt_box.make_later')}
                    </button>
                  )}
                  {refusal && (
                    <p className="w-full text-destructive" role="alert">
                      {t(`finance.import.receipts.refusal.${refusal}`)}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {sent.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">
            {t(receiptBoxOn ? 'finance.import.receipts.made_title' : 'finance.import.receipts.sent_title', { count: sent.length })}
          </summary>
          <ul className="mt-2 space-y-1">
            {sent.map((r) => (
              <li key={r.id} dir="auto">
                {[date(r.income_date), r.payer_name, money(r.amount_minor)].filter(Boolean).join(' · ')} ·{' '}
                <IncomeClientSelect row={r} clients={clients} /> ·{' '}
                {receiptBoxOn && r.payment_id ? (
                  <PaymentReceiptBox
                    paymentId={r.payment_id}
                    onChanged={() => void queryClient.invalidateQueries({ queryKey: queryKeys.importedIncome() })}
                  />
                ) : r.payment?.invoice_url ? (
                  <a href={r.payment.invoice_url} target="_blank" rel="noreferrer" className="text-primary underline">
                    {t('finance.import.receipts.receipt_number', { number: r.payment.external_document_number ?? '' })}
                  </a>
                ) : r.payment?.external_document_number ? (
                  t('finance.import.receipts.receipt_number', { number: r.payment.external_document_number })
                ) : (
                  t('finance.import.receipts.on_its_way')
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      {oldReceipts.length > 0 && (
        <details className="text-sm">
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
    </section>
  );
}

/**
 * Who an income row came from. Prefilled with the client the database linked (exactly one
 * fitted); the studio can change it or choose nobody. Saved at once, never blocks anything.
 */
function IncomeClientSelect({
  row,
  clients,
  disabled = false,
  labelled = false,
}: {
  row: ImportedIncome;
  clients: ClientContact[];
  disabled?: boolean;
  labelled?: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (personId: string | null) => ImportedReceiptsService.setClient(row.id, personId),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.importedIncome() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.studentDetailImportedIncome() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.importMatches() });
    },
  });
  const value = save.isPending ? (save.variables ?? '') : (row.person_id ?? '');
  const select = (
    <select
      className={labelled ? 'form-input' : 'form-input inline-block w-auto py-0 text-sm'}
      value={value}
      disabled={disabled || save.isPending}
      aria-label={labelled ? undefined : t('finance.import.receipts.client_for', { name: row.payer_name ?? '' })}
      onChange={(e) => save.mutate(e.target.value || null)}
      dir="auto"
    >
      <option value="">{t('finance.import.receipts.client_none')}</option>
      {clients.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
  // A likely client the studio hasn't confirmed: one tap links it.
  const suggested =
    !row.person_id && !save.isPending && row.suggested_person_id
      ? clients.find((c) => c.id === row.suggested_person_id) ?? null
      : null;
  // The whole payment and the whole client, side by side, so the studio can be sure (owner,
  // 24 Dec 2026: "when showing rows to confirm, it needs to be the full row").
  const suggestion = suggested && (
    <span className="mt-1 block max-w-md rounded border bg-gray-50 p-2 text-xs text-gray-700">
      <span className="block font-medium" dir="auto">
        {t('finance.import.receipts.client_suggested', { name: suggested.name })}
      </span>
      <span className="mt-1 grid gap-2 sm:grid-cols-2">
        <span className="block">
          <span className="block text-gray-500">{t('finance.import.receipts.suggest_payment')}</span>
          <PaymentFacts row={row} />
        </span>
        <span className="block">
          <span className="block text-gray-500">{t('finance.import.receipts.suggest_client')}</span>
          <span className="block" dir="auto">{suggested.name}</span>
          <span className="block" dir="ltr">{suggested.email || t('finance.import.receipts.suggest_no_email')}</span>
          {suggested.phone && <span className="block" dir="ltr">{suggested.phone}</span>}
        </span>
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="mt-2"
        disabled={disabled}
        onClick={() => save.mutate(suggested.id)}
      >
        {t('finance.import.receipts.client_confirm')}
      </Button>
    </span>
  );
  const failed = save.isError && (
    <span className="block text-xs text-destructive" role="alert">
      {t('finance.import.receipts.client_failed')}
    </span>
  );
  const savedMany = save.isSuccess && (save.data ?? 1) > 1 && (
    <span className="block text-xs text-gray-600" role="status">
      {t('finance.import.receipts.client_saved_rows', { count: save.data })}
    </span>
  );
  if (!labelled) {
    return (
      <>
        {select}
        {suggestion}
        {failed}
        {savedMany}
      </>
    );
  }
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-gray-600">{t('finance.import.receipts.client')}</span>
      {select}
      {suggestion}
      {failed}
      {savedMany}
    </label>
  );
}

/** Everything we hold for one imported payment, one fact a line. */
function PaymentFacts({ row }: { row: ImportedIncome }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const currency = currencyOf(tenant?.currency);
  const facts = [
    row.payer_name,
    row.payer_email,
    new Date(`${row.income_date}T12:00:00Z`).toLocaleDateString(i18n.language),
    formatCurrency(row.amount_minor, currency, i18n.language),
    row.payment_method,
    row.job_name,
    row.receipt_book || row.receipt_number
      ? t('finance.import.receipts.old_number', { number: [row.receipt_book, row.receipt_number].filter(Boolean).join('/') })
      : null,
  ].filter(Boolean);
  return (
    <>
      {facts.map((f, i) => (
        <span key={i} className="block" dir="auto">
          {f}
        </span>
      ))}
    </>
  );
}
