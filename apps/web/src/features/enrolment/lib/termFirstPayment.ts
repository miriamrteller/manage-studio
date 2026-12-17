import { parseTermPriceSnapshot } from '@shared/termPricing';

/**
 * What an enrolment costs is worked out in ONE place, packages/shared enrolmentPrice
 * (owner, 17 Dec 2026). Re-exported here for the screens that already import it.
 */
export { enrolmentFirstPaymentMinor, enrolmentMonthlyMinor, firstPaymentPeriod } from '@shared/enrolmentPrice';

/**
 * Term pricing: the first payment the family was shown for the plan they picked (monthly payment
 * or the whole term, less a trial class). Null when the enrolment is not term-priced.
 */
export function termFirstPaymentMinor(engagement: { term_price?: unknown }): number | null {
  const term = parseTermPriceSnapshot(engagement.term_price);
  return term ? term.firstPaymentMinor[term.plan] : null;
}
