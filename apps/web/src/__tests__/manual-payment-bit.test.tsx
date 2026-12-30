// @vitest-environment jsdom
/**
 * "Record a payment" PR 1: Bit is a method a studio can record for a project payment, next to
 * bank transfer and cash. Fakes only.
 * Run: pnpm -C apps/web test manual-payment-bit.test.tsx
 */
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

// "Email to client" and "Email to me" are tested in receipt-email-boxes.test.tsx; here the form as before.
vi.mock('@/features/receipts/receiptEmails', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/receipts/receiptEmails')>()),
  useRecordedPaymentEmails: () => ({ shown: false, value: true, set: () => {}, client: null, toSend: undefined, settle: async () => undefined }),
}));
vi.mock('@/features/finance/hooks/useManualPaymentMethods', () => ({
  useManualPaymentMethods: () => ['cash', 'bank_transfer', 'bit'],
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', invoicing_provider: 'ypay' }) }));
// "All of it / Part of it" is tested in job-part-payments.test.tsx; here the form as before.
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => false }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

import { ManualPaymentDialog } from '../features/jobs/components/ManualPaymentDialog';
import { MANUAL_PAYMENT_METHODS, isManualPaymentMethod } from '@shared/paymentMethods';

afterEach(cleanup);
beforeAll(() => {
  // jsdom has no <dialog> modal API.
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
});

describe('manual payment methods', () => {
  it('are cash, bank transfer and Bit (and PayPal since 27 Dec 2026, offered only where it is on; other since 29 Dec 2026, only as a studio\'s own way)', () => {
    expect(MANUAL_PAYMENT_METHODS).toEqual(['cash', 'bank_transfer', 'bit', 'paypal', 'other']);
    expect(isManualPaymentMethod('bit')).toBe(true);
    expect(isManualPaymentMethod('card')).toBe(false);
    expect(isManualPaymentMethod(null)).toBe(false);
  });

  it('a project payment can be recorded as Bit', async () => {
    const onMarkPaid = vi.fn().mockResolvedValue(undefined);
    const request = { id: 'jpr-1', label: 'Deposit', amount_minor: 50000, currency: 'ILS', payment_id: null } as never;
    render(
      <ManualPaymentDialog
        action={{ kind: 'mark_paid', request }}
        language="en"
        isSubmitting={false}
        onClose={vi.fn()}
        onMarkPaid={onMarkPaid}
        onRefund={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('radio', { name: 'payment_methods.bit' }));
    fireEvent.click(screen.getByRole('button', { name: 'pages.jobs.payments.manual.confirmPaid' }));
    await waitFor(() => expect(onMarkPaid).toHaveBeenCalledWith('jpr-1', 'bit', undefined, true));
  });
});

describe('Record a payment with nothing open (fewest steps, 13 Nov 2026)', () => {
  it('starts from what is left of the package and records it in one go', async () => {
    const onRecordNew = vi.fn().mockResolvedValue(undefined);
    render(
      <ManualPaymentDialog
        action={{ kind: 'record_new', amountMinor: 120050, currency: 'ILS' }}
        language="en"
        isSubmitting={false}
        onClose={vi.fn()}
        onMarkPaid={vi.fn()}
        onRefund={vi.fn()}
        onRecordNew={onRecordNew}
      />,
    );
    expect(screen.getByLabelText('finance.record_payment.amount')).toHaveValue('1200.50');
    fireEvent.click(screen.getByRole('radio', { name: 'pages.jobs.payments.manual.method_cash' }));
    fireEvent.click(screen.getByRole('button', { name: 'pages.jobs.payments.manual.confirmPaid' }));
    await waitFor(() => expect(onRecordNew).toHaveBeenCalledWith(120050, 'cash', undefined, true));
  });

  it('the amount stays editable', async () => {
    const onRecordNew = vi.fn().mockResolvedValue(undefined);
    render(
      <ManualPaymentDialog
        action={{ kind: 'record_new', amountMinor: null, currency: 'ILS' }}
        language="en"
        isSubmitting={false}
        onClose={vi.fn()}
        onMarkPaid={vi.fn()}
        onRefund={vi.fn()}
        onRecordNew={onRecordNew}
      />,
    );
    fireEvent.change(screen.getByLabelText('finance.record_payment.amount'), { target: { value: '300' } });
    fireEvent.click(screen.getByRole('button', { name: 'pages.jobs.payments.manual.confirmPaid' }));
    await waitFor(() => expect(onRecordNew).toHaveBeenCalledWith(30000, 'bank_transfer', undefined, true));
  });
});

describe('Bit / PayBox only where it can be receipted (owner decision 2026-11-04)', () => {
  it('is shown when the invoicing issues its receipt or the studio issues no documents', async () => {
    const { manualPaymentMethodsFor } = await import('../features/finance/lib/manualPaymentMethods');
    for (const invoicingProvider of ['ypay', 'green_invoice', 'none', 'mock']) {
      expect(manualPaymentMethodsFor({ invoicingProvider, acceptUnreceiptedBit: false })).toContain('bit');
    }
  });

  it('is hidden for Grow, iCount and Invoice4U unless the studio accepts it anyway', async () => {
    const { manualPaymentMethodsFor } = await import('../features/finance/lib/manualPaymentMethods');
    for (const invoicingProvider of ['grow', 'icount', 'invoice4u', 'tranzila', 'yesh']) {
      expect(manualPaymentMethodsFor({ invoicingProvider, acceptUnreceiptedBit: false })).toEqual(['cash', 'bank_transfer']);
      expect(manualPaymentMethodsFor({ invoicingProvider, acceptUnreceiptedBit: true })).toContain('bit');
    }
  });
});
