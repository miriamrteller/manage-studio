import { useMemo } from 'react';
import { paymentCommentFacts, receiptComment, receiptCommentFor, receiptWorkOf, type PaymentForComment } from '@shared/receiptComment';
import { languageOf } from '@shared/i18n/languages';
import { useTenant } from './useTenant';
import { useStudioWords } from './useStudioWords';
import { useWorkModes } from './useWorkModes';

/** The comment a receipt starts with, in the language this studio's receipts are made in (receiptComment). */
export function useReceiptCommentStart(): {
  startWith: (payment: PaymentForComment) => string;
  /** The same wording for a typed "what for" and this payment's own day. */
  withDate: (what: string, paidOn: string | null | undefined) => string;
} {
  const tenant = useTenant();
  const words = useStudioWords();
  const { projects, appointments, classes } = useWorkModes();
  const language = languageOf(tenant?.language_default, 'he');
  return useMemo(() => {
    const studio = { words, work: receiptWorkOf({ projects, appointments, classes }) };
    return {
      startWith: (payment) => receiptComment(paymentCommentFacts(payment, language), studio, language),
      withDate: (what, paidOn) => receiptCommentFor(what, paidOn, language),
    };
  }, [words, projects, appointments, classes, language]);
}
