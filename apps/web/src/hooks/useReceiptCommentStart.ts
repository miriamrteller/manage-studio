import { useMemo } from 'react';
import { paymentCommentFacts, receiptComment, receiptCommentFor, type PaymentForComment } from '@shared/receiptComment';
import { languageOf } from '@shared/i18n/languages';
import { useReceiptSettings } from '@/features/receipts/receiptSettings';
import { useTenant } from './useTenant';

/**
 * The comment a receipt starts with, in the language this studio's receipts are made in: the
 * details chosen in Finance › Receipt settings (receiptComment), the same as the server's.
 */
export function useReceiptCommentStart(): {
  startWith: (payment: PaymentForComment) => string;
  /** The same wording for a typed "what for" and this payment's own day. */
  withDate: (what: string, paidOn: string | null | undefined) => string;
} {
  const tenant = useTenant();
  const settings = useReceiptSettings();
  const parts = settings.data?.commentParts;
  const language = languageOf(tenant?.language_default, 'he');
  return useMemo(
    () => ({
      startWith: (payment) => receiptComment(paymentCommentFacts(payment, language), parts, language),
      withDate: (what, paidOn) => receiptCommentFor(what, paidOn, language),
    }),
    [parts, language],
  );
}
