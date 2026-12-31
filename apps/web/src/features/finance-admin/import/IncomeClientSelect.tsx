import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { formatCalendarDay, formatCurrency, localeFor } from '@shared/format';
import { currencyOf } from '@shared/currency';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { ImportedReceiptsService, type ClientContact, type ImportedIncome } from './importedReceipts';

/**
 * Who an income row came from. Prefilled with the client the database linked (exactly one
 * fitted); the studio can change it or choose nobody. Saved at once, never blocks anything.
 */
export function IncomeClientSelect({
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
      className={labelled ? 'form-input w-full' : 'form-input inline-block w-auto py-0 text-sm'}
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
    formatCalendarDay(row.income_date, localeFor(i18n.language)),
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
