import { useMemo } from 'react';
import { paymentCommentFacts, receiptComment, receiptCommentFor, type PaymentForComment } from '@shared/receiptComment';
import { receiptLanguage, type ReceiptLanguageClient } from '@shared/receiptLanguage';
import { useReceiptSettings } from '@/features/receipts/receiptSettings';
import { useTenant } from './useTenant';

type ClientLanguage = ReceiptLanguageClient | null;

/**
 * The comment a receipt starts with, in the language this studio's receipts are made in: the
 * details chosen in Finance › Receipt settings (receiptComment), the same as the server's.
 */
export function useReceiptCommentStart(): {
  startWith: (payment: PaymentForComment, client?: ClientLanguage) => string;
  /** False until Receipt settings were read: the wording may not be in the receipt's language yet. */
  known: boolean;
  /** The same wording for a typed "what for" and this payment's own day. */
  withDate: (what: string, paidOn: string | null | undefined, client?: ClientLanguage) => string;
} {
  const tenant = useTenant();
  const settings = useReceiptSettings();
  const parts = settings.data?.commentParts;
  const studio = useMemo(() => ({ country: tenant?.country, receipt_language: settings.data?.language }), [tenant?.country, settings.data?.language]);
  return useMemo(
    () => ({
      known: settings.data !== undefined,
      startWith: (payment, client) => {
        const language = receiptLanguage(studio, client);
        return receiptComment(paymentCommentFacts(payment, language), parts, language);
      },
      withDate: (what, paidOn, client) => receiptCommentFor(what, paidOn, receiptLanguage(studio, client)),
    }),
    [parts, studio, settings.data],
  );
}
