import { parseTermPriceSnapshot } from '@shared/termPricing';

/**
 * Term pricing: the first payment the family was shown for the plan they picked (monthly payment
 * or the whole term, less a trial class), so the studio records exactly that. Null when the
 * enrolment is not term-priced.
 */
export function termFirstPaymentMinor(engagement: { term_price?: unknown }): number | null {
  const term = parseTermPriceSnapshot(engagement.term_price);
  return term ? term.firstPaymentMinor[term.plan] : null;
}

/**
 * The first payment of an enrolment waiting for payment, as the studio records it: the term
 * plan's first payment less a client's own discount or a coupon, else the class price less
 * the class discount and a first-payment discount. Undefined without a class price.
 */
export function enrolmentFirstPaymentMinor(
  engagement: {
    term_price?: unknown;
    discount_minor?: number | null;
    first_discount_minor?: number | null;
    discount_lines?: Array<{ kind: string; amount_minor: number }> | null;
  },
  classPriceMinor: number | null | undefined,
): number | undefined {
  const termFirst = termFirstPaymentMinor(engagement);
  if (termFirst !== null) {
    const termOffMinor = (engagement.discount_lines ?? [])
      .filter((line) => line.kind === 'client' || line.kind === 'coupon')
      .reduce((sum, line) => sum + line.amount_minor, 0);
    return Math.max(0, termFirst - termOffMinor);
  }
  if (classPriceMinor == null) return undefined;
  const priced = Math.max(0, classPriceMinor - (engagement.discount_minor ?? 0));
  return Math.max(0, priced - (engagement.first_discount_minor ?? 0));
}
