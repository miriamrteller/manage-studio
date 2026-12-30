import type { TFunction } from 'i18next';
import { PayPalReferenceField } from './PayPalReferenceField';
import { referenceBody } from '../lib/payerReference';
import { useWorkModes } from '@/hooks/useWorkModes';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatCurrency } from '@shared/format';
import { recordMethodBody, type RecordMethod } from '@shared/paymentMethods';
import { OwnWayOptions } from './OwnWayOptions';
import { useManualPaymentMethods } from '../hooks/useManualPaymentMethods';
import { NoDocumentConfirmationOption } from './NoDocumentConfirmationOption';
import { RecordedPaymentEmailBoxes } from '@/features/receipts/ReceiptEmailBoxes';
import { afterPaymentRecorded, receiptEmailsBody, useRecordedPaymentEmails } from '@/features/receipts/receiptEmails';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/userError';
import { amountInputFromMinor, parseAmountInput } from '@shared/money';
import { currencyOf } from '@shared/currency';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useRecordRequestKey } from '../hooks/useRecordRequestKey';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { PaidAmountChoice, paidAmountMinor, type PaidMode } from './PaidAmountChoice';

interface RecordPaymentModalProps {
  engagementId: string;
  /** Called once recorded, with what the form says (and what is still to pay, if anything). */
  onRecorded: (message: string) => void;
  /**
   * 'first': the enrolment's first payment (pending payment). 'monthly': a monthly fee for an
   * active enrolment on a monthly plan; the server records the month that is due.
   */
  kind?: 'first' | 'monthly';
  /** The class price in minor units: the amount field starts with it. */
  defaultAmountMinor?: number | null;
  currency?: string | null;
  /** The way the client said they paid (Bit, bank transfer, cash): the method starts with it. */
  defaultMethod?: RecordMethod | null;
  /**
   * 'confirm': the client sent a payment screenshot, so the studio confirms it
   * ("Confirm payment") rather than records a new one. Same action.
   */
  wording?: 'record' | 'confirm';
  /**
   * Ask "How much did they pay?" (All of it / Part of it) instead of a bare amount, so what is not
   * paid stays owed (owner, 22 Dec 2026). On by default wherever the full amount is known: a new
   * place to record a payment must not silently go without it (the Diary did).
   */
  partChoice?: boolean;
  /**
   * What the payment is for, when the caller knows: a booking is never "the class price" or "the
   * enrolment", even at a studio that teaches classes (bug 24 Dec 2026: the Diary's form said both).
   */
  forBooking?: boolean;
}

/**
 * After a payment for part of a month (owner, 17 Dec 2026): what is still to pay, and that it
 * stays under Owes. Empty when the month (or term) is paid in full.
 */
export function partLeftText(
  t: TFunction,
  result: { leftMinor?: number | null; period?: string | null; booking?: boolean },
  money: (minor: number) => string,
  language: string,
): string {
  if (!result.leftMinor || result.leftMinor <= 0) return '';
  // A booking's rest is its balance, due on the booked day (not a month or the term).
  if (result.booking) return t('finance.record_payment.booking_left', { amount: money(result.leftMinor) });
  const what = !result.period || result.period === 'term' ? t('finance.record_payment.the_term') : formatPeriod(result.period, language);
  return t('finance.record_payment.part_left', { amount: money(result.leftMinor), what });
}

/** Pure: "2026-12" → "December 2026" in the admin's language. */
export function formatPeriod(period: string, language: string): string {
  const [year, month] = period.split('-').map(Number);
  if (!year || !month) return period;
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString(language, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function RecordPaymentModal({
  engagementId,
  onRecorded,
  kind = 'first',
  defaultAmountMinor,
  currency,
  defaultMethod,
  wording = 'record',
  partChoice = true,
  forBooking = false,
}: RecordPaymentModalProps) {
  const { t, i18n } = useTranslation();
  // Wording for studios without classes (owner, 24 Dec 2026: no class words where there are none).
  const { classes: teachesClasses } = useWorkModes();
  // Class words only for a class payment at a studio that teaches classes.
  const classes = teachesClasses && !forBooking;
  const monthly = kind === 'monthly';
  const [amountText, setAmountText] = useState(
    amountInputFromMinor(defaultAmountMinor),
  );
  const choiceReleased = useIsReleased()('part_payment_choice');
  const fullMinor = partChoice && choiceReleased && defaultAmountMinor != null && defaultAmountMinor > 0 ? defaultAmountMinor : null;
  const [paidMode, setPaidMode] = useState<PaidMode>('all');
  const [partText, setPartText] = useState('');
  const amountMinor = fullMinor != null ? paidAmountMinor(paidMode, fullMinor, partText) : parseAmountInput(amountText);
  const methods = useManualPaymentMethods();
  // Until the admin picks, the way the client said they paid (when the studio offers it), else cash.
  const [pickedMethod, setMethod] = useState<RecordMethod | null>(null);
  const method: RecordMethod =
    pickedMethod ?? (defaultMethod && methods.includes(defaultMethod) ? defaultMethod : 'cash');
  const confirming = wording === 'confirm' && !monthly;
  const [note, setNote] = useState('');
  const [reference, setReference] = useState('');
  const [sendConfirmation, setSendConfirmation] = useState(true);
  const emails = useRecordedPaymentEmails({ engagementId, paidFor: { description: note } });
  const [message, setMessage] = useState<string | null>(null);

  const kept = useKeptTyping({
    key: `record-payment:${engagementId}:${kind}`,
    values: { amountText, paidMode, partText, method: pickedMethod, note, reference, comment: emails.commentTyped },
    restore: (v) => {
      setAmountText(v.amountText);
      setPaidMode(v.paidMode);
      setPartText(v.partText);
      setMethod(v.method);
      setNote(v.note);
      setReference(v.reference);
      emails.setComment(v.comment ?? null);
    },
  });

  // One press of Save records one payment: the same key until the form says something else.
  const once = useRecordRequestKey({ engagementId, method, note, reference, amountMinor });

  const mutation = useMutation({
    mutationFn: async () => {
      const sent = await emails.settle();
      const { data, error } = await supabase.functions.invoke('record-payment', {
        body: {
          engagement_id: engagementId,
          ...recordMethodBody(method),
          note: note || undefined,
          ...referenceBody(method, reference),
          amount_minor: amountMinor ?? undefined,
          // Only an untick is sent: the server's default is to confirm.
          ...(sendConfirmation ? {} : { send_confirmation: false }),
          ...receiptEmailsBody(sent),
          request_key: once.key,
        },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error as string);
      return { sent, data: (data ?? {}) as { paymentId?: string; period?: string; leftMinor?: number; booking?: boolean } };
    },
    onSuccess: ({ sent, data }) => {
      kept.done();
      once.markRecorded();
      const done =
        monthly && data.period
          ? t('finance.record_payment.monthly_success', { month: formatPeriod(data.period, i18n.language) })
          : confirming
            ? t(classes ? 'finance.record_payment.confirm_success' : 'finance.record_payment.confirm_success_general')
            : t('finance.record_payment.success', { defaultValue: 'Payment recorded.' });
      const left = partLeftText(t, data, (minor) => formatCurrency(minor, currencyOf(currency), i18n.language), i18n.language);
      const said = left ? `${done} ${left}` : done;
      setMessage(said);
      afterPaymentRecorded(sent, data);
      onRecorded(said);
    },
    onError: (err: Error) => setMessage(friendlyError(err, t)),
  });

  return (
    <div className="space-y-3 border border-border rounded-lg p-4">
      <h3 className="font-semibold">
        {monthly
          ? t('finance.record_payment.monthly_title')
          : confirming
            ? t('finance.record_payment.confirm_title')
            : t('finance.record_payment.title')}
      </h3>
      <KeptTyping kept={kept} />
      {monthly && <p className="text-sm text-muted-foreground">{t('finance.record_payment.monthly_hint')}</p>}
      <label className="block text-sm">
        {t('finance.record_payment.method', { defaultValue: 'Method' })}
        <select
          className="mt-1 w-full border border-border rounded px-3 py-2"
          value={method}
          onChange={(e) => setMethod(e.target.value as RecordMethod)}
        >
          <option value="cash">{t('finance.record_payment.cash', { defaultValue: 'Cash' })}</option>
          <option value="bank_transfer">{t('finance.record_payment.bank', { defaultValue: 'Bank transfer' })}</option>
          {methods.includes('bit') && <option value="bit">{t('payment_methods.bit')}</option>}
          {methods.includes('paypal') && <option value="paypal">{t('payment_methods.paypal')}</option>}
          <OwnWayOptions methods={methods} />
        </select>
      </label>
      {method === 'paypal' && <PayPalReferenceField value={reference} onChange={setReference} />}
      {fullMinor != null ? (
        <PaidAmountChoice
          fullMinor={fullMinor}
          currency={currencyOf(currency)}
          mode={paidMode}
          onMode={setPaidMode}
          partText={partText}
          onPartText={setPartText}
        />
      ) : (
        <label className="block text-sm">
          {t('finance.record_payment.amount', { currency: currency ?? '' })}
          <input
            className="mt-1 w-full border border-border rounded px-3 py-2"
            inputMode="decimal"
            dir="ltr"
            value={amountText}
            aria-invalid={amountMinor == null}
            aria-describedby={`record-payment-amount-hint-${engagementId}`}
            onChange={(e) => setAmountText(e.target.value)}
          />
          <span id={`record-payment-amount-hint-${engagementId}`} className="mt-1 block text-xs text-muted-foreground">
            {amountMinor == null
              ? t('finance.record_payment.amount_invalid')
              : t(classes ? 'finance.record_payment.amount_hint' : 'finance.record_payment.amount_hint_general')}
          </span>
        </label>
      )}
      <label className="block text-sm">
        {t('finance.record_payment.note', { defaultValue: 'Note (optional)' })}
        <input
          className="mt-1 w-full border border-border rounded px-3 py-2"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <NoDocumentConfirmationOption checked={sendConfirmation} onChange={setSendConfirmation} />
      <RecordedPaymentEmailBoxes emails={emails} disabled={mutation.isPending} />
      {message && (
        <p className="text-sm text-muted-foreground" role="status">
          {message}
        </p>
      )}
      {once.recorded ? (
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            once.recordAnother();
            emails.setComment(null); // the next payment starts with its own comment, never the last one's
            setMessage(null);
          }}
        >
          {t('finance.record_payment.record_another')}
        </Button>
      ) : (
        <Button
          type="button"
          variant="primary"
          disabled={once.saving || mutation.isPending || amountMinor == null}
          isLoading={once.saving || mutation.isPending}
          onClick={() => once.press(() => mutation.mutateAsync())}
        >
          {confirming
            ? t('finance.record_payment.confirm_submit')
            : t('finance.record_payment.submit', { defaultValue: 'Record payment' })}
        </Button>
      )}
    </div>
  );
}
