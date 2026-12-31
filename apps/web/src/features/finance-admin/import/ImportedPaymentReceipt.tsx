import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import type { ManualPaymentMethod } from '@shared/paymentMethods';
import { receiptForManualPaymentPossible, receiptNeedsClientEmail } from '@shared/paymentReceipt';
import { Button } from '@/components/ui/button';
import { SavedEmailField, type EmailFieldState } from '@/components/shared/SavedEmailField';
import { SavedCommentField, type CommentFieldState } from '@/components/shared/SavedCommentField';
import { useReceiptLanguageClient } from '@/features/receipts/ClientReceiptLanguage';
import { useReceiptCommentStart } from '@/hooks/useReceiptCommentStart';
import { useOnePress } from '@/hooks/useOnePress';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { PaymentReceiptBox } from '@/features/receipts/PaymentReceiptBox';
import { ClientReceiptDetailsBox } from '@/features/receipts/ClientReceiptDetailsBox';
import { emailSaveAnswer } from '@/features/receipts/clientReceiptSettings';
import { SendChoicesWaiting } from '@/features/receipts/SendChoices';
import { DontSendTick } from '@/features/receipts/DontSendTick';
import { WhyNoReceipt } from '@/features/receipts/WhyNoReceipt';
import { ImportedReceiptsService, importedRowMethod, importedRowNeeds, importedRowNotSent, rowState } from './importedReceipts';
import { ReceiptMethodOptions } from './ReceiptMethodOptions';
import { useRowNeedText } from './rowNeedText';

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
  send_to_client?: boolean | null;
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
  noReceipts = false,
  onChanged,
}: {
  row: ImportedPaymentFacts;
  client: { id: string; email: string | null };
  /** "No receipts sent" is ticked for this client, or for the parent. */
  noReceipts?: boolean;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState<EmailFieldState | null>(null);
  const [comment, setComment] = useState<CommentFieldState | null>(null);
  const saveDetails = useRef<(() => Promise<boolean>) | null>(null);
  const { startWith } = useReceiptCommentStart();
  const startComment = startWith({ imported: true, extra: row.extra, paid_at: row.income_date }, useReceiptLanguageClient(client.id));
  const [askedEmail, setAskedEmail] = useState(false);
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
        // A row that became a payment leaves the imported list: the charts' payments refresh with it.
        queryKeys.paidPayments(),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
    onChanged();
  };

  const needText = useRowNeedText();
  const saveMethod = useMutation({
    mutationFn: (m: ManualPaymentMethod) => ImportedReceiptsService.saveMethod(row.id, m),
    onSuccess: refresh,
  });
  const make = useMutation({
    mutationFn: async () => {
      // An email still being typed is saved first; one that can't be saved says why under its field.
      if (email && !(await email.save())) return null;
      if (saveDetails.current && !(await saveDetails.current())) return null;
      await comment?.save();
      const [result] = await ImportedReceiptsService.make([
        { income_id: row.id, comment: comment ? comment.own : row.receipt_comment || undefined },
      ]);
      return result ?? null;
    },
    onSettled: refresh,
  });

  const press = useOnePress(() => make.mutateAsync());

  if (row.payment_id) return <PaymentReceiptBox paymentId={row.payment_id} onChanged={() => void refresh()} />;

  const state = rowState(row);
  if (state === 'old_receipt') {
    return (
      <p className="text-sm text-gray-500">
        {t('finance.import.receipts.old_line', { number: [row.receipt_book, row.receipt_number].filter(Boolean).join('/') })}
      </p>
    );
  }
  if (state === 'not_positive') return <p className="text-sm text-gray-500">{t('finance.import.receipts.refusal.not_positive')}</p>;
  if (!receiptForManualPaymentPossible(tenant?.invoicing_provider)) {
    // Receipts off: the studio's own choice. On, with a service that can't make this one: say so.
    return provider && (tenant?.invoicing_provider ?? 'none') !== 'none' ? (
      <p className="text-sm text-gray-500">{t('finance.import.receipts.unavailable', { provider })}</p>
    ) : null;
  }

  const busy = make.isPending || saveMethod.isPending;
  const emailReady = !needsEmail || email?.status === 'typing' || email?.status === 'saving';
  const failed = make.data && !make.data.ok ? make.data : null;
  const refusal = failed
    ? failed.reason === 'refused'
      ? null // The payment is recorded, and its receipt box says why.
      : t(`finance.import.receipts.refusal.${failed.reason === 'email_in_use' && !failed.name ? 'email_in_use_unknown' : failed.reason}`, {
          provider,
          name: failed.name ?? undefined,
        })
    : make.error
      ? make.error.message === 'receipts_unavailable'
        ? t('finance.import.receipts.unavailable', { provider })
        : friendlyError(make.error, t)
      : null;
  // What is missing, before anything is pressed: the name is the client's own here.
  const needs = importedRowNeeds(
    { payer_name: client.id },
    email?.text ?? savedEmail,
    saveMethod.isPending ? saveMethod.variables : method,
    receiptNeedsClientEmail(tenant?.invoicing_provider),
  );
  const why = needs.length > 0 && (
    <WhyNoReceipt title={t('finance.receipt_needs.title')} reasons={needs.map((n) => needText(n, row, '', []))} />
  );

  return (
    <div className="mt-1 space-y-2 text-sm" data-testid="imported-payment-receipt">
      {why}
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
      {!noReceipts && <DontSendTick incomeIds={[row.id]} on={importedRowNotSent(row)} disabled={busy} />}
      <ClientReceiptDetailsBox
        personId={client.id}
        folds
        disabled={busy}
        onSaveNow={(save) => {
          saveDetails.current = save;
        }}
      />
      <div className="flex flex-wrap items-end gap-2">
        {(needsEmail || askedEmail) && (
          <div className="min-w-[14rem] flex-1">
            <SavedEmailField
              label={t('finance.receipt_box.client_email')}
              saved={savedEmail}
              draftKey={`client-email:${tenant?.id ?? ''}:${client.id}`}
              disabled={busy}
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
              <option value="">
                {row.payment_method?.trim()
                  ? t('finance.import.receipts.method_choose', { value: row.payment_method })
                  : t('finance.import.receipts.method_pick')}
              </option>
              <ReceiptMethodOptions />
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
          onClick={() => void press()}
        >
          {t('finance.receipt_box.make')}
        </Button>
      </div>
      <p className="text-xs text-gray-600">{t('finance.receipt_box.make_sends_nothing')}</p>
      <SendChoicesWaiting notToClient={noReceipts} />
      {refusal && <p className="text-xs text-destructive" role="alert">{refusal}</p>}
    </div>
  );
}
