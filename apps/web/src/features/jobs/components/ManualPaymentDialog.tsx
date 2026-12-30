import { useRef, useState, type FormEvent } from 'react';
import { PayPalReferenceField } from '@/features/finance/components/PayPalReferenceField';
import { newRequestKey } from '@/features/finance/hooks/useRecordRequestKey';
import { useTranslation } from 'react-i18next';
import { useTenant } from '@/hooks/useTenant';
import {
  RefundAmountChoice,
  refundAmountToSend,
  refundDocumentNoteKey,
  type RefundAmountValue,
} from '@/features/finance/components/RefundAmountChoice';
import { MANUAL_PAYMENT_METHODS, isOwnWayMethod, type RecordMethod } from '@shared/paymentMethods';
import { OwnWayName, ownWaysIn } from '@/features/finance/components/OwnWayOptions';
import { useManualPaymentMethods } from '@/features/finance/hooks/useManualPaymentMethods';
import { NoDocumentConfirmationOption } from '@/features/finance/components/NoDocumentConfirmationOption';
import { RecordedPaymentEmailBoxes } from '@/features/receipts/ReceiptEmailBoxes';
import { useRecordedPaymentEmails, type RecordedReceiptEmails } from '@/features/receipts/receiptEmails';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Textarea } from '@/components/ui/textarea';
import type { JobPaymentRequest } from '../services/jobPaymentService';
import { friendlyError } from '@/lib/userError';
import { formatCurrency } from '@shared/format';
import { amountInputFromMinor, parseAmountInput } from '@shared/money';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { PaidAmountChoice, paidAmountMinor, type PaidMode } from '@/features/finance/components/PaidAmountChoice';
import { afterPartKey } from '@/features/finance/lib/afterPart';

export type ManualAction =
  | { kind: 'mark_paid'; request: JobPaymentRequest }
  | { kind: 'refund'; request: JobPaymentRequest }
  /** "Record a payment" with nothing open to pay: the amount starts from what is left of the package. */
  | { kind: 'record_new'; amountMinor: number | null; currency: string };

interface Props {
  action: ManualAction | null;
  /** The project it is for: a new payment typed for one is never shown on another. */
  engagementId?: string;
  language: string;
  isSubmitting: boolean;
  onClose: () => void;
  onMarkPaid: (
    requestId: string,
    method: RecordMethod,
    note?: string,
    sendConfirmation?: boolean,
    /** Part of it: what was paid; the rest stays owed as a new payment due. Omitted = all of it. */
    amountMinor?: number,
    /** PayPal only: the reference the studio typed (optional). */
    reference?: string,
    /** "Email to client" and "Email to me", where a recorded payment gets a receipt. */
    emails?: RecordedReceiptEmails,
  ) => Promise<unknown>;
  onRefund: (paymentId: string, reason?: string, amountMinor?: number, requestKey?: string) => Promise<unknown>;
  /** Makes a payment request for the amount and records it as paid. */
  onRecordNew?: (
    amountMinor: number,
    method: RecordMethod,
    note?: string,
    sendConfirmation?: boolean,
    reference?: string,
    /** "Email to client" and "Email to me", where a recorded payment gets a receipt. */
    emails?: RecordedReceiptEmails,
  ) => Promise<unknown>;
}

/** The values that were given: what is left out at the end isn't passed on. */
function given<T extends unknown[]>(...values: T): T {
  let count = values.length;
  while (count > 0 && values[count - 1] === undefined) count -= 1;
  return values.slice(0, count) as T;
}

/**
 * Human-approved money actions (never automatic): record a cash/bank payment,
 * or record a refund already made outside the platform (YPay has no refund API).
 */
export function ManualPaymentDialog({ action, engagementId, language, isSubmitting, onClose, onMarkPaid, onRefund, onRecordNew }: Props) {
  if (!action) return null;
  // Keyed so each opening starts from its own prefilled amount.
  return (
    <ManualPaymentForm
      key={action.kind === 'record_new' ? `new-${action.amountMinor ?? ''}` : `${action.kind}-${action.request.id}`}
      action={action}
      engagementId={engagementId}
      language={language}
      isSubmitting={isSubmitting}
      onClose={onClose}
      onMarkPaid={onMarkPaid}
      onRefund={onRefund}
      onRecordNew={onRecordNew}
    />
  );
}

function ManualPaymentForm({ action, engagementId, language, isSubmitting, onClose, onMarkPaid, onRefund, onRecordNew }: Props & { action: ManualAction }) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const methods = useManualPaymentMethods();
  const [method, setMethod] = useState<RecordMethod>('bank_transfer');
  const [note, setNote] = useState('');
  const [reference, setReference] = useState('');
  const paypalReference = method === 'paypal' ? reference.trim() || undefined : undefined;
  const [sendConfirmation, setSendConfirmation] = useState(true);
  
  const [refundAmount, setRefundAmount] = useState<RefundAmountValue>({ kind: 'full', text: '' });
  const [error, setError] = useState<string | null>(null);
  const [newAmount, setNewAmount] = useState(() =>
    action.kind === 'record_new' ? amountInputFromMinor(action.amountMinor) : '',
  );

  const request = action.kind === 'record_new' ? null : action.request;
  const isNew = action.kind === 'record_new';
  const emails = useRecordedPaymentEmails({ engagementId, paidFor: { requestLabel: request?.label, description: note } });
  const newAmountMinor = parseAmountInput(newAmount);
  const amount = request ? formatCurrency(request.amount_minor, request.currency, language) : '';
  const isRefund = action.kind === 'refund';
  const paidMinor = request ? request.payment?.total_amount_minor ?? request.amount_minor : 0;
  const refundedMinor = request?.payment?.refund_amount_minor ?? 0;
  const remainingMinor = Math.max(paidMinor - refundedMinor, 0);
  const refundMinor = refundAmountToSend(refundAmount, remainingMinor);
  // "How much did they pay?" (owner, 22 Dec 2026): all of it, or part with the rest still owed.
  const choiceReleased = useIsReleased()('part_payment_choice');
  const choosing = choiceReleased && action.kind === 'mark_paid' && request !== null;
  const [paidMode, setPaidMode] = useState<PaidMode>('all');
  const [partText, setPartText] = useState('');
  const partMinor = request && paidMode === 'part' ? paidAmountMinor('part', request.amount_minor, partText) : null;
  const afterPart = request ? afterPartKey({ classCard: !!request.class_card_id, shopOrder: !!request.shop_order_id }) : null;

  const kept = useKeptTyping({
    key: request ? `payment-${action.kind}:${request.id}` : engagementId ? `payment-new:${engagementId}` : null,
    values: { method, note, reference, refundAmount, newAmount, paidMode, partText, comment: emails.commentTyped },
    restore: (v) => {
      setMethod(v.method);
      setNote(v.note);
      setReference(v.reference);
      setRefundAmount(v.refundAmount);
      setNewAmount(v.newAmount);
      setPaidMode(v.paidMode);
      setPartText(v.partText);
      emails.setComment(v.comment ?? null);
    },
  });

  // From the very first click Save is off with a loader, so a quick second click is no second
  // payment (bug 29 Dec 2026: one payment recorded twice, two receipts).
  const pressed = useRef(false);
  // This refund's key: a retry is the same refund, never a second one (record-request-key.ts).
  const refundKey = useRef(newRequestKey());
  const [saving, setSaving] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pressed.current) return;
    pressed.current = true;
    setSaving(true);
    setError(null);
    try {
      if (!isRefund) await emails.saveDetails();
      if (action.kind === 'record_new') {
        if (newAmountMinor === null || !onRecordNew) {
          setError(t('pages.jobs.payments.form.amountInvalid'));
          return;
        }
        await onRecordNew(...given(newAmountMinor, method, note || undefined, sendConfirmation, paypalReference, emails.toSend));
      } else if (isRefund && request) {
        if (!request.payment_id) throw new Error(t('pages.jobs.payments.manual.noPayment'));
        if (refundMinor === null) return;
        await onRefund(request.payment_id, note || undefined, refundMinor, refundKey.current);
      } else if (request) {
        if (choosing && paidMode === 'part') {
          if (partMinor === null) {
            setError(t('pages.jobs.payments.form.amountInvalid'));
            return;
          }
          // All of it typed as a part is simply all of it.
          const part = partMinor < request.amount_minor ? partMinor : undefined;
          await onMarkPaid(...given(request.id, method, note || undefined, sendConfirmation, part, paypalReference, emails.toSend));
        } else {
          await onMarkPaid(...given(request.id, method, note || undefined, sendConfirmation, undefined, paypalReference, emails.toSend));
        }
      }
      kept.done();
      setNote('');
      onClose();
    } catch (err) {
      setError(friendlyError(err, t));
    } finally {
      pressed.current = false;
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={isRefund ? t('pages.jobs.payments.manual.refundTitle') : t('finance.record_payment.title')}
      size="sm"
    >
      <form onSubmit={submit} className="space-y-3">
        <KeptTyping kept={kept} />
        {isNew ? (
          <div>
            <Label htmlFor="jpr-new-amount">
              {t('finance.record_payment.amount', { currency: action.kind === 'record_new' ? action.currency : '' })}
            </Label>
            <Input
              id="jpr-new-amount"
              inputMode="decimal"
              dir="ltr"
              value={newAmount}
              onChange={(e) => setNewAmount(e.target.value)}
              required
            />
          </div>
        ) : (
          request && (
            <p className="text-sm">
              <bdi>{request.label}</bdi> · <bdi dir="ltr">{amount}</bdi>
            </p>
          )
        )}
        {choosing && request && (
          <PaidAmountChoice
            fullMinor={request.amount_minor}
            currency={request.currency}
            mode={paidMode}
            onMode={setPaidMode}
            partText={partText}
            onPartText={setPartText}
            afterPart={afterPart ? t(afterPart) : null}
          />
        )}
        {isRefund ? (
          <>
            <p className="text-sm text-muted-foreground">{t('pages.jobs.payments.manual.refundHint')}</p>
            <RefundAmountChoice
              value={refundAmount}
              onChange={setRefundAmount}
              totalMinor={paidMinor}
              alreadyRefundedMinor={refundedMinor}
              currency={request?.currency ?? ''}
            />
            <p className="text-xs text-muted-foreground">
              {t(refundDocumentNoteKey(tenant?.invoicing_provider), {
                provider: t(`settings.offline_payments.providers.${tenant?.invoicing_provider ?? ''}`, {
                  defaultValue: tenant?.invoicing_provider ?? '',
                }),
              })}
            </p>
          </>
        ) : (
          <fieldset className="space-y-1">
            <legend className="text-sm font-medium">{t('pages.jobs.payments.manual.method')}</legend>
            {[...MANUAL_PAYMENT_METHODS.filter((m): m is Exclude<typeof m, 'other'> => m !== 'other' && methods.includes(m)), ...ownWaysIn(methods)].map((m) => (
              <label key={m} className="flex items-center gap-2 text-sm">
                <input type="radio" name="jpr-method" value={m} checked={method === m} onChange={() => setMethod(m)} />
                {isOwnWayMethod(m)
                  ? <OwnWayName method={m} />
                  : m === 'bit' || m === 'paypal' ? t(`payment_methods.${m}`) : t(`pages.jobs.payments.manual.method_${m}`)}
              </label>
            ))}
            {method === 'paypal' && <PayPalReferenceField value={reference} onChange={setReference} />}
          </fieldset>
        )}
        <div>
          <Label htmlFor="jpr-note">{isRefund ? t('pages.jobs.payments.manual.reason') : t('pages.jobs.payments.manual.note')}</Label>
          <Textarea id="jpr-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} />
        </div>
        {!isRefund && <NoDocumentConfirmationOption checked={sendConfirmation} onChange={setSendConfirmation} />}
        {!isRefund && <RecordedPaymentEmailBoxes emails={emails} disabled={isSubmitting} />}
        {error && <p role="alert" className="text-sm text-error">{error}</p>}
        <div className="flex gap-2">
          <Button
            type="submit"
            variant={isRefund ? 'destructive' : 'primary'}
            size="sm"
            isLoading={isSubmitting || saving}
            disabled={(isRefund && refundMinor === null) || saving}
          >
            {isRefund ? t('pages.jobs.payments.manual.confirmRefund') : t('pages.jobs.payments.manual.confirmPaid')}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>{t('common.cancel')}</Button>
        </div>
      </form>
    </Modal>
  );
}
