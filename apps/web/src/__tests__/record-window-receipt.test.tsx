// @vitest-environment jsdom
/**
 * A payment recorded in the window over a page, with its receipt left for later: the receipt's
 * box shows in the window, not only on the page hidden behind it, and an older one never does.
 * Run: pnpm -C apps/web test record-window-receipt.test.tsx
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', currency: 'ILS' }) }));
vi.mock('@/features/receipts/PaymentReceiptBox', () => ({
  PaymentReceiptBox: ({ paymentId }: { paymentId: string }) => <p>receipt box {paymentId}</p>,
}));
vi.mock('@/features/finance/components/RecordAnyPaymentForm', () => ({
  RecordAnyPaymentForm: ({ onRecorded }: { onRecorded: (id?: string) => void }) => (
    <button type="button" onClick={() => { announceReceiptLater('new'); onRecorded('new'); }}>save</button>
  ),
}));

import { RecordPaymentDialog } from '../features/client-actions/RecordPaymentDialog';
import { announceReceiptLater, dismissReceiptLater } from '../features/receipts/justRecorded';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterEach(() => {
  cleanup();
  dismissReceiptLater();
});

describe('Record a payment in a window', () => {
  it('shows the receipt just left for later, and not an earlier one', () => {
    announceReceiptLater('old');
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RecordPaymentDialog person={{ id: 'p1', name: 'Dana' }} onClose={() => {}} />
      </QueryClientProvider>,
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByText(/receipt box/)).toBeNull();
    fireEvent.click(within(dialog).getByText('save'));
    expect(within(dialog).getByText('receipt box new')).toBeTruthy();
  });
});
