import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MANUAL_PAYMENT_METHODS, type ManualPaymentMethod } from '@shared/paymentMethods';
import { receiptNeedsClientEmail } from '@shared/paymentReceipt';
import { Button } from '@/components/ui/button';
import { SavedMark } from '@/components/ui/saved-mark';
import { SavedEmailField, type EmailFieldState } from '@/components/shared/SavedEmailField';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { SavedCommentField, type CommentFieldState } from '@/components/shared/SavedCommentField';
import { useReceiptCommentStart } from '@/hooks/useReceiptCommentStart';
import { PersonName } from '@/features/people/components/PersonName';
import { NoReceiptsTick } from '@/features/receipts/NoReceiptsTick';
import { emailSaveAnswer } from '@/features/receipts/clientReceiptSettings';
import { IncomeClientSelect } from './IncomeClientSelect';
import {
  ImportedReceiptsService,
  importedRowMethod,
  importedRowNoReceipts,
  importedRowReady,
  prefilledEmail,
  type ClientContact,
  type ImportedIncome,
} from './importedReceipts';

/** What the list needs to know about a row: whether its receipt can be made, and how to save what was typed. */
export interface RowState {
  ready: boolean;
  /** Saves an email still being typed. False when it can't be (then no receipt is made). */
  save: () => Promise<boolean>;
  /** The comment its receipt is made with, as shown. */
  comment: string;
}

/**
 * One imported payment that has no receipt yet, the same on Finance > Import and on Finance >
 * Payments > Needs a receipt (owner, 29 Dec 2026). Client, how it was paid, email and the tick each
 * save themselves; Make receipt makes it and sends nothing.
 */
export function ImportedReceiptRow({
  row,
  clients,
  facts,
  badge,
  receiptsOff = false,
  selected,
  busy,
  making,
  refusal,
  onSelect,
  onMake,
  onState,
}: {
  row: ImportedIncome;
  clients: ClientContact[];
  /** The line under the name: date, amount, job. */
  facts: string;
  badge?: ReactNode;
  receiptsOff?: boolean;
  selected: boolean;
  /** A press is being worked on: nothing else starts. */
  busy: boolean;
  /** This row's own receipt is being made. */
  making: boolean;
  refusal?: string | null;
  onSelect: (on: boolean) => void;
  onMake: () => void;
  onState: (id: string, state: RowState) => void;
}) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const needsEmail = receiptNeedsClientEmail(tenant?.invoicing_provider);
  const provider = t(`settings.provider_names.${tenant?.invoicing_provider ?? 'none'}`, { defaultValue: '' });
  const savedEmail = prefilledEmail(row, clients);
  const method = importedRowMethod(row);
  const [email, setEmail] = useState<EmailFieldState | null>(null);
  const [comment, setComment] = useState<CommentFieldState | null>(null);
  const [confirming, setConfirming] = useState(false);
  const { startWith } = useReceiptCommentStart();
  const startComment = startWith({ imported: true, extra: row.extra, paid_at: row.income_date });

  const refresh = () =>
    Promise.all(
      [
        queryKeys.importedIncome(),
        queryKeys.importedIncomeClients(),
        queryKeys.studentDetailPerson(),
        queryKeys.studentDetailImportedIncome(),
        queryKeys.importMatches(),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );

  const saveMethod = useMutation({
    mutationFn: (m: ManualPaymentMethod) => ImportedReceiptsService.saveMethod(row.id, m),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.importedIncome() }),
  });
  const shownMethod = saveMethod.isPending ? (saveMethod.variables ?? null) : method;

  // An email that can't be used yet (half typed, another client's) stops the receipt, never the typing.
  const text = email?.text ?? savedEmail;
  const usable = !email || !['incomplete', 'refused', 'failed'].includes(email.status);
  const ready = usable && importedRowReady(row, text, method, needsEmail);

  const saveEmail = email?.save;
  const saveComment = comment?.save;
  const commentText = comment?.text ?? (row.receipt_comment || startComment);
  const tell = useRef(onState);
  tell.current = onState;
  useEffect(() => {
    tell.current(row.id, {
      ready,
      comment: commentText,
      // The comment goes with the receipt as shown, so one that couldn't be saved stops nothing.
      save: async () => {
        await saveComment?.();
        return saveEmail ? saveEmail() : true;
      },
    });
  }, [row.id, ready, saveEmail, saveComment, commentText]);

  return (
    <li className="space-y-3 rounded border p-3" data-testid="imported-receipt-row">
      <div className="flex flex-wrap items-start gap-3">
        {!receiptsOff && (
          <input
            type="checkbox"
            className="mt-1"
            aria-label={t('finance.import.receipts.select_row', { name: row.payer_name ?? '' })}
            checked={selected && ready}
            disabled={!ready || busy}
            onChange={(e) => onSelect(e.target.checked)}
          />
        )}
        <div className="min-w-[8rem] flex-1">
          <p className="font-medium" dir="auto">
            <PersonName personId={row.person_id}>{row.payer_name ?? t('finance.import.receipts.no_name')}</PersonName> {badge}
          </p>
          <p className="text-gray-600" dir="auto">
            {facts}
          </p>
          {row.description?.trim() && (
            <p className="mt-1 text-gray-600" data-testid="sheet-note">
              {t('finance.receipt_comment.sheet_note')} <bdi>{row.description.trim()}</bdi>
            </p>
          )}
        </div>
        {!receiptsOff &&
          (confirming && ready ? (
            // The details are all on the row: the second press, named for what it does, makes it.
            <span className="inline-flex flex-wrap gap-2" data-testid="make-receipt-confirm">
              <Button type="button" variant="primary" size="sm" disabled={busy} isLoading={making} onClick={onMake}>
                {t('finance.receipt_box.make_confirm')}
              </Button>
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setConfirming(false)}>
                {t('finance.receipt_box.cancel')}
              </Button>
            </span>
          ) : (
            <Button type="button" variant="outline" size="sm" disabled={!ready || busy} onClick={() => setConfirming(true)}>
              {t('finance.receipt_box.make')}
            </Button>
          ))}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_1fr_2fr]">
        <IncomeClientSelect row={row} clients={clients} disabled={busy} labelled />
        <label className="block">
          <span className="mb-1 flex items-end justify-between gap-2 text-xs text-gray-600">
            {t('finance.import.receipts.method')}
            <SavedMark show={saveMethod.isSuccess} />
          </span>
          <select
            className="form-input w-full"
            value={shownMethod ?? ''}
            disabled={busy || saveMethod.isPending}
            onChange={(e) => saveMethod.mutate(e.target.value as ManualPaymentMethod)}
          >
            {!shownMethod && (
              <option value="">{t('finance.import.receipts.method_choose', { value: row.payment_method ?? '' })}</option>
            )}
            {/* 'other' is one of the studio's own ways, chosen by name in Record a payment. */}
            {MANUAL_PAYMENT_METHODS.filter((m) => m !== 'other').map((m) => (
              <option key={m} value={m}>
                {t(`finance.import.receipts.methods.${m}`)}
              </option>
            ))}
          </select>
          {saveMethod.isError && (
            <span className="block text-xs text-destructive" role="alert">
              {t('common.saveFailed')}
            </span>
          )}
        </label>
        <div className="col-span-2 space-y-2 sm:col-span-1">
          <SavedEmailField
            // Another client on this payment has their own email: a new field, not the last one's text.
            key={row.person_id ?? 'none'}
            label={t('finance.receipt_box.client_email')}
            saved={savedEmail}
            draftKey={`imported-email:${tenant?.id ?? ''}:${row.id}`}
            disabled={busy}
            emptyNote={needsEmail && !receiptsOff ? t('finance.client_email.needed', { provider }) : undefined}
            incompleteNote={
              needsEmail
                ? t('finance.client_email.incomplete_needed', { provider })
                : t('finance.client_email.incomplete')
            }
            onSave={async (value) => {
              const result = await ImportedReceiptsService.saveEmail(row.id, value);
              if (result.ok) await refresh();
              return emailSaveAnswer(result, t);
            }}
            onState={setEmail}
          />
          <NoReceiptsTick target={{ incomeId: row.id }} on={importedRowNoReceipts(row)} disabled={busy} />
        </div>
      </div>

      {!receiptsOff && (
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
      )}

      {refusal && (
        <p className="text-destructive" role="alert">
          {refusal}
        </p>
      )}
    </li>
  );
}
