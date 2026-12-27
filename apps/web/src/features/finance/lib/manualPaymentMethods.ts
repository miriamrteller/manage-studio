import { MANUAL_PAYMENT_METHODS, type ManualPaymentMethod } from '@shared/paymentMethods';
import { BUNDLED_ONLY_INVOICING, NO_DOCUMENTS_YET_INVOICING } from '@shared/documentRoute';

/**
 * Invoicing services that issue documents only with their own card charges: a payment recorded
 * in OpalSwift gets no receipt from them. The list is kept once, in @shared/documentRoute.
 */
export const RECEIPT_WITH_OWN_CHARGES_ONLY = BUNDLED_ONLY_INVOICING;

/** Unfinished invoicing services: no documents from OpalSwift yet (@shared/documentRoute). */
export const NO_DOCUMENTS_YET = NO_DOCUMENTS_YET_INVOICING;

export function invoicingReceiptsRecordedPayments(invoicingProvider: string | null | undefined): boolean {
  const slug = invoicingProvider ?? '';
  return (
    !(RECEIPT_WITH_OWN_CHARGES_ONLY as readonly string[]).includes(slug) &&
    !(NO_DOCUMENTS_YET as readonly string[]).includes(slug)
  );
}

/**
 * Pure (owner decision 2026-11-04): Bit / PayBox is offered where the studio's invoicing can
 * issue its receipt (or the studio issues no documents). Where it can't (Grow, iCount,
 * Invoice4U) it is hidden unless the studio switched it on in Settings, issuing the receipt
 * itself. Cash and bank transfer are always offered. PayPal (27 Dec 2026) only where the studio
 * has PayPal switched on in Settings › Online payments.
 */
export function manualPaymentMethodsFor(input: {
  invoicingProvider: string | null | undefined;
  acceptUnreceiptedBit: boolean;
  /** The studio takes PayPal (tenant_pay_ways.accepts_paypal). */
  paypalOn?: boolean;
}): ManualPaymentMethod[] {
  const bit = invoicingReceiptsRecordedPayments(input.invoicingProvider) || input.acceptUnreceiptedBit;
  return MANUAL_PAYMENT_METHODS.filter((m) => (m !== 'bit' || bit) && (m !== 'paypal' || input.paypalOn === true));
}
