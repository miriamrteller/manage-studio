import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MANUAL_PAYMENT_METHODS, type ManualPaymentMethod } from '@shared/paymentMethods';
import { receiptForManualPaymentPossible, receiptNeedsClientEmail } from '@shared/paymentReceipt';
import { Button } from '@/components/ui/button';
import { SavedEmailField, type EmailFieldState } from '@/components/shared/SavedEmailField';
import { SavedCommentField, type CommentFieldState } from '@/components/shared/SavedCommentField';
import { useReceiptCommentStart } from '@/hooks/useReceiptCommentStart';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { PaymentReceiptBox } from '@/features/receipts/PaymentReceiptBox';
import { emailSaveAnswer } from '@/features/receipts/clientReceiptSettings';
import { ImportedReceiptsService, importedRowMethod, rowState } from './importedReceipts';

/** What the client's page knows of a payment from the studio's own sheet. */
export interface ImportedPaymentFacts {
  id: string;
  income_date: string;
  amount_minor: number;
  payment_method: string | null;
  studio_method?: string | null;
  payer_email: string | null;
  receipt_book: string | null;
  receipt_number: string | null;
  payment_id: string | null;
  description?: string | null;
  extra?: unknown;
  receipt_comment?: string | null;
}

/**
 * The receipt of an imported payment on the client's own page (owner, 29 Dec 2026: "i don't see a
 * place on the client page to make or send a receipt"). The same presses as any payment there: Make
 * receipt makes it and sends nothing; then the receipt box opens and sends it. Only what is missing
 * is asked, right here: how it was paid, and the client's email where the invoicing service needs one.
 */
export function ImportedPaymentReceipt({
  row,
  client,
  onChanged,
}: {
  row: ImportedPaymentFacts;
  client: { id: string; email: string | null };
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState<EmailFieldState | null>(null);
  const [comment, setComment] = useState<CommentFieldState | null>(null);
  const { startWith } = useReceiptCommentStart();
  const startComment = startWith({ imported: true, extra: row.extra, paid_at: row.income_date });
  const [askedEmail, setAskedEmail] = useState(false);
  // Make receipt opens its panel; "Make the receipt" in it makes it (owner, 29 Dec 2026: two presses).
  const [open, setOpen] = useState(false);
  const method = importedRowMethod(row);
  const provider = t(`settings.provider_names.${tenant?.invoicing_provider ?? 'none'}`, { defaultValue: '' });
  const savedEmail = client.email?.trim() || row.payer_email?.trim() || '';
  const needsEmail = receiptNeedsClientEmail(tenant?.invoicing_provider) && !savedEmail;

  const refresh = async () => {
    await Promise.all(
      [
        queryKeys.importedIncome(),
        queryKeys.importedIncomeClients(),
        queryKeys.studentDetailPerson(),
        queryKeys.studentDetailPayments(),
        queryKeys.studentDetailImportedIncome(),
        queryKeys.paymentsTodoReceipts(),
        queryKeys.paymentsWithReceipt(),
        queryKeys.paymentsLog(),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
    onChanged();
  };

  const saveMethod = useMutation({
    mutationFn: (m: ManualPaymentMethod) => ImportedReceiptsService.saveMethod(row.id, m),
    onSuccess: refresh,
  });
  const make = useMutation({
    mutationFn: async () => {
      // An email still being typed is saved first; one that can't be saved says why under its field.
      if (email && !(await email.save())) return null;
      await comment?.save();
      const [result] = await ImportedReceiptsService.make([
        { income_id: row.id, comment: comment?.text ?? (row.receipt_comment || startComment) },
      ]);
      return result ?? null;
    },
    onSettled: refresh,
  });

  if (row.payment_id) return <PaymentReceiptBox paymentId={row.payment_id} onChanged={() => void refresh()} />;

  const state = rowState(row);
  if (state === 'old_receipt') {
    return (
      <p className="text-sm text-gray-500">
        {t('finance.import.receipts.old_line', { number: [row.receipt_book, row.receipt_number].filter(Boolean).join('/') })}
      </p>
    );
  }
  if (state !== 'needs_receipt' || !receiptForManualPaymentPossible(tenant?.invoicing_provider)) return null;

  const busy = make.isPending || saveMethod.isPending;
  const emailReady = !needsEmail || email?.status === 'typing' || email?.status === 'saving';
  const refusal =
    make.data && !make.data.ok
      ? t(`finance.import.receipts.refusal.${make.data.reason}`)
      : make.error
        ? make.error.message === 'receipts_unavailable'
          ? t('finance.import.receipts.unavailable')
          : friendlyError(make.error, t)
        : null;

  if (!open) {
    return (
      <div className="mt-1 text-sm" data-testid="imported-payment-receipt">
        <Button type="button" variant="primary" size="sm" aria-expanded={false} onClick={() => setOpen(true)}>
          {t('finance.receipt_box.make')}
        </Button>
      </div>
    );
  }

  return (
    <div className="mt-1 space-y-2 rounded border bg-gray-50 p-3 text-sm" data-testid="imported-payment-receipt">
      <SavedCommentField
        stored={row.receipt_comment}
        start={startComment}
        draftKey={`imported-comment:${tenant?.id ?? ''}:${row.id}`}
        disabled={busy}
        onSave={async (value) => {
          await ImportedReceiptsService.saveComment(row.id, value);
          await queryClient.invalidateQueries({ queryKey: queryKeys.importedIncome() });
          await queryClient.invalidateQueries({ queryKey: queryKeys.studentDetailImportedIncome() });
        }}
        onState={setComment}
      />
      <div className="flex flex-wrap items-end gap-2">
        {(needsEmail || askedEmail) && (
          <div className="min-w-[14rem] flex-1">
            <SavedEmailField
              label={t('finance.receipt_box.client_email')}
              saved={savedEmail}
              draftKey={`client-email:${tenant?.id ?? ''}:${client.id}`}
              disabled={busy}
              emptyNote={t('finance.client_email.needed', { provider })}
              incompleteNote={t('finance.client_email.incomplete_needed', { provider })}
              onSave={async (value) => {
                const result = await ImportedReceiptsService.saveEmail(row.id, value);
                if (result.ok) {
                  setAskedEmail(true);
                  await refresh();
                }
                return emailSaveAnswer(result, t);
              }}
              onState={setEmail}
            />
          </div>
        )}
        {!method && (
          <label className="block">
            <span className="mb-1 block text-xs text-gray-600">{t('finance.import.receipts.method')}</span>
            <select
              className="form-input"
              value={saveMethod.isPending ? saveMethod.variables : ''}
              disabled={busy}
              onChange={(e) => saveMethod.mutate(e.target.value as ManualPaymentMethod)}
            >
              <option value="">{t('finance.import.receipts.method_choose', { value: row.payment_method ?? '' })}</option>
              {MANUAL_PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {t(`finance.import.receipts.methods.${m}`)}
                </option>
              ))}
            </select>
            {saveMethod.isError && <span className="block text-xs text-destructive" role="alert">{t('common.saveFailed')}</span>}
          </label>
        )}
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={busy || !method || !emailReady}
          isLoading={make.isPending}
          onClick={() => make.mutate()}
        >
          {t('finance.receipt_box.make_confirm')}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setOpen(false)}>
          {t('finance.receipt_box.cancel')}
        </Button>
      </div>
      {refusal && <p className="text-xs text-destructive" role="alert">{refusal}</p>}
    </div>
  );
}
