// @vitest-environment jsdom
/**
 * PayPal in "Record a payment" (27 Dec 2026): offered only where the studio has PayPal on,
 * with an optional PayPal reference that goes on the receipt. Fakes only.
 * Run: pnpm -C apps/web test paypal-record-payment.test.tsx
 */
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

// "Email to client" and "Email to me" are tested in receipt-email-boxes.test.tsx; here the form as before.
vi.mock('@/features/receipts/receiptEmails', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/receipts/receiptEmails')>()),
  useRecordedPaymentEmails: () => ({ shown: false, value: true, set: () => {}, client: null, toSend: undefined, settle: async () => undefined }),
}));
vi.mock('@/features/finance/hooks/useManualPaymentMethods', () => ({
  useManualPaymentMethods: () => ['cash', 'bank_transfer', 'bit', 'paypal'],
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', invoicing_provider: 'ypay' }) }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => false }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

import { ManualPaymentDialog } from '../features/jobs/components/ManualPaymentDialog';
import { manualPaymentMethodsFor } from '../features/finance/lib/manualPaymentMethods';
import { referenceBody } from '../features/finance/lib/payerReference';
import { recordMethodFor } from '../features/pay-direct/ConfirmDirectPayment';
import { manualPaymentMethodFromText, payerReferenceFor, PAYER_REFERENCE_MAX } from '@shared/paymentMethods';
import { buildYpayDocumentPayload, YPAY_METHOD_TYPE } from '../../../../supabase/functions/_shared/payments/ypay/document';
import { buildTakbullDocument } from '../../../../supabase/functions/_shared/invoicing/providers/takbull';

afterEach(cleanup);
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
});

describe('which studios are offered PayPal', () => {
  it('only a studio with PayPal switched on; every other choice stays', () => {
    const off = manualPaymentMethodsFor({ invoicingProvider: 'ypay', acceptUnreceiptedBit: false });
    expect(off).toEqual(['cash', 'bank_transfer', 'bit']);
    expect(manualPaymentMethodsFor({ invoicingProvider: 'ypay', acceptUnreceiptedBit: false, paypalOn: true }))
      .toEqual(['cash', 'bank_transfer', 'bit', 'paypal']);
  });

  it('a PayPal screenshot is confirmed as PayPal', () => {
    expect(recordMethodFor('paypal')).toBe('paypal');
  });

  it('an imported receipt that says PayPal is read as PayPal', () => {
    expect(manualPaymentMethodFromText('PayPal')).toBe('paypal');
    expect(manualPaymentMethodFromText('פייפאל')).toBe('paypal');
  });
});

describe('the PayPal reference', () => {
  it('is kept only for PayPal, as one short line, and never required', () => {
    expect(payerReferenceFor('paypal', '  9AB12345CD678901E \n')).toBe('9AB12345CD678901E');
    expect(payerReferenceFor('paypal', '   ')).toBeNull();
    expect(payerReferenceFor('paypal', undefined)).toBeNull();
    expect(payerReferenceFor('cash', 'abc')).toBeNull();
    expect(payerReferenceFor('paypal', 'x'.repeat(300))?.length).toBe(PAYER_REFERENCE_MAX);
    expect(referenceBody('paypal', ' ref ')).toEqual({ reference: 'ref' });
    expect(referenceBody('paypal', '')).toEqual({});
    expect(referenceBody('bit', 'ref')).toEqual({});
  });

  it('shows under the method only when PayPal is chosen, and is sent with the payment', async () => {
    const onRecordNew = vi.fn().mockResolvedValue(undefined);
    render(
      <ManualPaymentDialog
        action={{ kind: 'record_new', amountMinor: 10000, currency: 'ILS' }}
        language="en"
        isSubmitting={false}
        onClose={vi.fn()}
        onMarkPaid={vi.fn()}
        onRefund={vi.fn()}
        onRecordNew={onRecordNew}
      />,
    );
    expect(screen.queryByLabelText('payment_methods.paypal_reference')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'payment_methods.paypal' }));
    fireEvent.change(screen.getByLabelText('payment_methods.paypal_reference'), { target: { value: '9AB12345CD678901E' } });
    fireEvent.click(screen.getByRole('button', { name: 'pages.jobs.payments.manual.confirmPaid' }));
    await waitFor(() => expect(onRecordNew).toHaveBeenCalledWith(10000, 'paypal', undefined, true, '9AB12345CD678901E'));
  });

  it('a blank reference still records the payment', async () => {
    const onRecordNew = vi.fn().mockResolvedValue(undefined);
    render(
      <ManualPaymentDialog
        action={{ kind: 'record_new', amountMinor: 10000, currency: 'ILS' }}
        language="en"
        isSubmitting={false}
        onClose={vi.fn()}
        onMarkPaid={vi.fn()}
        onRefund={vi.fn()}
        onRecordNew={onRecordNew}
      />,
    );
    fireEvent.click(screen.getByRole('radio', { name: 'payment_methods.paypal' }));
    fireEvent.click(screen.getByRole('button', { name: 'pages.jobs.payments.manual.confirmPaid' }));
    await waitFor(() => expect(onRecordNew).toHaveBeenCalledWith(10000, 'paypal', undefined, true));
  });
});

describe('the receipt', () => {
  const ypayInput = {
    docType: 109 as const, paidAt: '2026-12-27T09:00:00.000Z', paymentMethod: 'paypal' as const, totalAmountMinor: 25000,
    currency: 'ils', language: 'he' as const, contact: { name: 'Client', email: 'client@x.test' }, lineName: 'Session',
  };
  const ypayMethod = (input: Parameters<typeof buildYpayDocumentPayload>[0]) =>
    (buildYpayDocumentPayload(input).methods as Record<string, unknown>[])[0];

  it('YPay: method type 5 with the studio\'s reference as transactionId (YPay API 7.2, 7.7)', () => {
    expect(YPAY_METHOD_TYPE.paypal).toBe(5);
    expect(ypayMethod({ ...ypayInput, payerReference: '9AB12345CD678901E' }))
      .toMatchObject({ type: 5, total: 250, transactionId: '9AB12345CD678901E' });
  });

  it('YPay: with no reference, the day it was paid fills the required transactionId, never a code of ours', () => {
    expect(ypayMethod(ypayInput)).toMatchObject({ type: 5, transactionId: '2026-12-27' });
    expect(ypayMethod({ ...ypayInput, paymentMethod: 'cash' })).not.toHaveProperty('transactionId');
  });

  it('Takbull: a custom payment named PayPal, with the reference the studio typed, if any, never a code of ours', () => {
    const doc = (payerReference?: string) => buildTakbullDocument({
      payerReference, totalAmountMinor: 25000, currency: 'ils', language: 'he', paidAt: '2026-12-27T09:00:00.000Z',
      customer: { name: 'Client', email: 'client@x.test' }, lineDescription: 'Session',
      documentKind: 'sale', saleDocumentType: 320, paymentMethod: 'paypal',
    });
    expect(doc('9AB1').customPayments).toEqual([expect.objectContaining({ methodName: 'PayPal', amount: 250, referanceId: '9AB1' })]);
    expect(doc().customPayments?.[0]).not.toHaveProperty('referanceId');
  });
});
