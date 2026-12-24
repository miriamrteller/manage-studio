import type { CheckoutChargePayload, EnrolmentCompletionContext } from '@shared/checkout';
import type { PaidFacts } from '@/features/card-payments/PaymentSuccessful';

/**
 * What the "Payment successful" screen shows for a class or booking.
 *  - Just paid on this page (our server confirmed it): the amount charged, no date
 *    ("Your payment has gone through").
 *  - Opened later: the settled payment the server found, with its date ("Paid on …").
 *  - Nothing paid (free, or confirmed by the studio): null, so no payment is claimed.
 */
export function paidFacts({
  justPaid,
  context,
  charge,
}: {
  justPaid: boolean;
  context: Pick<EnrolmentCompletionContext, 'amountMinor' | 'currency' | 'paid'>;
  charge?: Pick<CheckoutChargePayload, 'amountMinor' | 'currency'> | null;
}): PaidFacts | null {
  if (justPaid) {
    return {
      amountMinor: charge?.amountMinor ?? context.paid?.amountMinor ?? context.amountMinor,
      currency: charge?.currency ?? context.paid?.currency ?? context.currency,
    };
  }
  if (!context.paid) return null;
  return { ...context.paid };
}
