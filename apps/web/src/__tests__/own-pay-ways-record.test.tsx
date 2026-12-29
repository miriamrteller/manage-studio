// @vitest-environment jsdom
/**
 * The studio's own ways (Zelle, Venmo …; owner, 29 Dec 2026) in "Record a payment": each is
 * offered by its name while it is on, goes to the server as 'other' with the way's id (the server
 * reads the name from the studio's ways), and the receipt names it. Fakes only.
 */
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

vi.mock('@/features/receipts/receiptEmails', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/receipts/receiptEmails')>()),
  useRecordedPaymentEmails: () => ({ shown: false, value: { client: true, me: true }, set: () => {}, client: null, toSend: undefined }),
}));
vi.mock('@/features/finance/hooks/useManualPaymentMethods', () => ({
  useManualPaymentMethods: () => ['cash', 'bank_transfer', 'own:w1'],
}));
vi.mock('@/features/pay-direct/useStudioPayWays', () => ({
  useStudioPayDirectWays: () => [{ method: 'own:w1', details: null, name: 'Zelle', proof: true }],
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', invoicing_provider: 'ypay' }) }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => false }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

import { ManualPaymentDialog } from '../features/jobs/components/ManualPaymentDialog';
import { manualPaymentMethodsFor } from '../features/finance/lib/manualPaymentMethods';
import { recordMethodFor } from '../features/pay-direct/ConfirmDirectPayment';
import { recordMethodBody } from '@shared/paymentMethods';
import { buildYpayDocumentPayload, YPAY_METHOD_TYPE } from '../../../../supabase/functions/_shared/payments/ypay/document';
import { buildTakbullDocument } from '../../../../supabase/functions/_shared/invoicing/providers/takbull';

afterEach(cleanup);
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
});

describe('which ways Record a payment offers', () => {
  it('the studio\'s own ways that are on, after the built-in ones; never a bare "other"', () => {
    expect(manualPaymentMethodsFor({ invoicingProvider: 'ypay', acceptUnreceiptedBit: false }))
      .toEqual(['cash', 'bank_transfer', 'bit']);
    expect(manualPaymentMethodsFor({ invoicingProvider: 'ypay', acceptUnreceiptedBit: false, ownWayIds: ['w1', 'w2'] }))
      .toEqual(['cash', 'bank_transfer', 'bit', 'own:w1', 'own:w2']);
  });

  it('is sent as other with the way\'s id; the built-in methods as before', () => {
    expect(recordMethodBody('own:w1')).toEqual({ method: 'other', own_way: 'w1' });
    expect(recordMethodBody('bit')).toEqual({ method: 'bit' });
  });

  it('a client who paid by Zelle is confirmed as Zelle', () => {
    expect(recordMethodFor('own:w1')).toBe('own:w1');
    expect(recordMethodFor('cheque')).toBeNull();
  });

  it('the project payment dialog offers it by name and records it', async () => {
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
    fireEvent.click(screen.getByRole('radio', { name: 'Zelle' }));
    fireEvent.click(screen.getByRole('button', { name: 'pages.jobs.payments.manual.confirmPaid' }));
    await waitFor(() => expect(onRecordNew).toHaveBeenCalledWith(10000, 'own:w1', undefined, true));
  });
});

describe('the receipt', () => {
  it('YPay: a payment application (method 6) with app_type "other" (YPay API 7.2, 7.3)', () => {
    expect(YPAY_METHOD_TYPE.other).toBe(6);
    const payload = buildYpayDocumentPayload({
      docType: 109, paymentId: 'pay-1', paymentMethod: 'other', totalAmountMinor: 25000,
      currency: 'ils', language: 'he', contact: { name: 'Client', email: 'client@x.test' }, lineName: 'Session',
    });
    expect((payload.methods as Record<string, unknown>[])[0]).toMatchObject({ type: 6, app_type: 'other', total: 250 });
  });

  it('Takbull: a custom payment named as the studio named it', () => {
    const base = {
      paymentId: 'pay-1', totalAmountMinor: 25000, currency: 'ils', language: 'he' as const, paidAt: '2026-12-29T09:00:00.000Z',
      customer: { name: 'Client', email: 'client@x.test' }, lineDescription: 'Session',
      documentKind: 'sale' as const, saleDocumentType: 400 as const, paymentMethod: 'other' as const,
    };
    expect(buildTakbullDocument({ ...base, paymentMethodName: 'Zelle' }))
      .toMatchObject({ customPayments: [{ methodName: 'Zelle', amount: 250, referanceId: 'pay-1' }] });
    expect(buildTakbullDocument(base)).toMatchObject({ customPayments: [{ methodName: 'אחר' }] });
  });
});
