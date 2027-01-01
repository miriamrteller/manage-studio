import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import type { ManualPaymentMethod } from '@shared/paymentMethods';
import { receiptNeedsClientEmail } from '@shared/paymentReceipt';
import { Button } from '@/components/ui/button';
import { SavedMark } from '@/components/ui/saved-mark';
import { SavedEmailField, type EmailFieldState } from '@/components/shared/SavedEmailField';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { SavedCommentField, type CommentFieldState } from '@/components/shared/SavedCommentField';
import { useReceiptCommentStart } from '@/hooks/useReceiptCommentStart';
import { PersonName } from '@/features/people/components/PersonName';
import { DontSendTick } from '@/features/receipts/DontSendTick';
import { SendChoicesWaiting } from '@/features/receipts/SendChoices';
import { NoReceiptsTick } from '@/features/receipts/NoReceiptsTick';
import { ClientReceiptDetailsBox } from '@/features/receipts/ClientReceiptDetailsBox';
import { emailSaveAnswer } from '@/features/receipts/clientReceiptSettings';
import { WhyNoReceipt } from '@/features/receipts/WhyNoReceipt';
import { ReceiptMethodOptions } from './ReceiptMethodOptions';
import { useRowNeedText } from './rowNeedText';
import { IncomeClientSelect } from './IncomeClientSelect';
import {
  ImportedReceiptsService,
  importedRowMethod,
  importedRowNoReceipts,
  importedRowNotSent,
  importedRowNeeds,
  prefilledEmail,
  type ClientContact,
  type ImportedIncome,
  type RowNeed,
} from './importedReceipts';

/** What the list needs to know about a row: whether its receipt can be made, and how to save what was typed. */
export interface RowState {
  ready: boolean;
  /** What is still missing on it, as typed so far. */
  needs: RowNeed[];
  /** Saves what is still being typed. When it can't be, no receipt is made: false for the email, 'details' for the client's details. */
  save: () => Promise<boolean | 'details'>;
  /** The comment typed for its receipt; left out while the wording it starts with is untouched. */
  comment?: string;
}

/** The field that fills in what is missing. */
const FIELD_OF: Record<RowNeed, 'method' | 'client' | 'email'> = {
  method: 'method',
  name: 'client',
  email: 'email',
  email_incomplete: 'email',
  email_in_use: 'email',
};
/** Marks that field, so the eye finds it. */
const MISSING = '[&_:is(select,input[type=email])]:!border-amber-500 [&_:is(select,input[type=email])]:!bg-amber-50';

/**
 * One imported payment that has no receipt yet, the same on Finance > Import and on Finance >
 * Payments > Needs a receipt (owner, 29 Dec 2026). Client, how it was paid, email and the tick each
 * save themselves; Make receipt makes it and sends nothing. A row that can't get its receipt yet says
 * what is missing before anything is pressed, and Make receipt goes to that field (owner, 29 Dec
 * 2026: "there needs to be a clear error/warning why").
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
  const saveDetails = useRef<(() => Promise<boolean>) | null>(null);
  const { startWith } = useReceiptCommentStart();
  const startComment = startWith({ imported: true, extra: row.extra, paid_at: row.income_date }, row.person);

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
  const needs = importedRowNeeds(row, text, method, needsEmail, clients);
  const ready = usable && needs.length === 0;
  const needText = useRowNeedText();
  const whyId = useId();
  const root = useRef<HTMLLIElement>(null);
  /** Takes the studio to the first thing that is missing. */
  const goToMissing = () => {
    const field = root.current?.querySelector<HTMLElement>(`[data-need="${FIELD_OF[needs[0] ?? 'email']}"] :is(select, input)`);
    field?.scrollIntoView?.({ block: 'center' });
    field?.focus();
  };
  const missing = (field: 'method' | 'client' | 'email') => !receiptsOff && needs.some((n) => FIELD_OF[n] === field);
  const needsKey = needs.join();

  const saveEmail = email?.save;
  const saveComment = comment?.save;
  const commentText = comment ? comment.own : row.receipt_comment || undefined;
  const tell = useRef(onState);
  tell.current = onState;
  useEffect(() => {
    tell.current(row.id, {
      ready,
      needs: needsKey ? (needsKey.split(',') as RowNeed[]) : [],
      comment: commentText,
      // The comment goes with the receipt as shown, so one that couldn't be saved stops nothing.
      save: async () => {
        await saveComment?.();
        // A detail that can't be saved yet stops this receipt: it can't be changed once it is made.
        if (saveDetails.current && !(await saveDetails.current())) return 'details';
        return saveEmail ? saveEmail() : true;
      },
    });
  }, [row.id, ready, needsKey, saveEmail, saveComment, commentText]);

  return (
    <li ref={root} className="space-y-3 rounded border p-3" data-testid="imported-receipt-row">
      <div className="flex flex-wrap items-start gap-3">
        {!receiptsOff && (
          <input
            type="checkbox"
            className="mt-1"
            aria-label={t('finance.import.receipts.select_row', { name: row.payer_name ?? '' })}
            checked={selected}
            disabled={busy}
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
        {!receiptsOff && (
          // One press makes it, and sends nothing (owner, 29 Dec 2026). With something missing, it goes there.
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            isLoading={making}
            aria-describedby={needs.length > 0 ? whyId : undefined}
            onClick={() => (ready ? onMake() : goToMissing())}
          >
            {t('finance.receipt_box.make')}
          </Button>
        )}
      </div>

      {!receiptsOff && needs.length > 0 && (
        <WhyNoReceipt id={whyId} title={t('finance.receipt_needs.title')} reasons={needs.map((n) => needText(n, row, text, clients))} />
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_1fr_2fr]">
        <div data-need="client" className={missing('client') ? MISSING : undefined}>
          <IncomeClientSelect row={row} clients={clients} disabled={busy} labelled />
        </div>
        <label className={`block ${missing('method') ? MISSING : ''}`} data-need="method">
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
              <option value="">
                {row.payment_method?.trim()
                  ? t('finance.import.receipts.method_choose', { value: row.payment_method })
                  : t('finance.import.receipts.method_pick')}
              </option>
            )}
            <ReceiptMethodOptions />
          </select>
          {saveMethod.isError && (
            <span className="block text-xs text-destructive" role="alert">
              {t('common.saveFailed')}
            </span>
          )}
        </label>
        <div className={`col-span-2 space-y-2 sm:col-span-1 ${missing('email') ? MISSING : ''}`} data-need="email">
          <SavedEmailField
            // Another client on this payment has their own email: a new field, not the last one's text.
            key={row.person_id ?? 'none'}
            label={t('finance.receipt_box.client_email')}
            saved={savedEmail}
            draftKey={`imported-email:${tenant?.id ?? ''}:${row.id}`}
            disabled={busy}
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

      {!receiptsOff &&
        (row.person_id ? (
          <ClientReceiptDetailsBox
            key={row.person_id}
            personId={row.person_id}
            folds
            disabled={busy}
            onSaveNow={(save) => {
              saveDetails.current = save;
            }}
          />
        ) : (
          <p className="text-xs text-gray-600">{t('finance.receipt_details.choose_client')}</p>
        ))}

      {!receiptsOff && !importedRowNoReceipts(row) && <DontSendTick incomeIds={[row.id]} on={importedRowNotSent(row)} disabled={busy} />}
      {!receiptsOff && <SendChoicesWaiting notToClient={importedRowNoReceipts(row)} />}

      {refusal && (
        <p className="text-destructive" role="alert">
          {refusal}
        </p>
      )}
    </li>
  );
}
