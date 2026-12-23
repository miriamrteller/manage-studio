// @vitest-environment jsdom
/**
 * Photograph a receipt (owner, 23 Dec 2026): the AI's reading fills only the empty fields of
 * the expense form, the studio still saves it, VAT is kept separately, and a receipt that
 * can't be read leaves the form for the studio to fill in. Fakes only.
 */
import type { ReactNode } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { readReceipt, released } = vi.hoisted(() => ({
  readReceipt: vi.fn(),
  released: { value: true },
}));

vi.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({}), rpc: vi.fn(), storage: { from: () => ({}) }, functions: { invoke: vi.fn() } },
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 'tenant-1', currency: 'ILS' }) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'he' } }),
}));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => released.value }));
vi.mock('../features/finance-admin/hooks/useExpenses', () => ({
  useExpenseCategories: () => ({
    categories: [
      { id: 'cat-vat', name: 'Supplies', is_vat_eligible: true, is_active: true },
      { id: 'cat-novat', name: 'Fees', is_vat_eligible: false, is_active: true },
    ],
  }),
  useKnownSuppliers: () => [],
}));
vi.mock('../features/finance-admin/lib/receiptPhoto', async (orig) => ({
  ...(await orig<typeof import('../features/finance-admin/lib/receiptPhoto')>()),
  prepareReceiptFile: async (file: File) => file,
}));
vi.mock('../features/finance-admin/services/expenseService', () => ({
  ExpenseService: {
    readReceipt,
    uploadReceipt: vi.fn(async () => 'tenant-1/x/receipt.jpg'),
    removeReceipt: vi.fn(async () => undefined),
  },
}));

import { ExpenseForm } from '../features/finance-admin/components/ExpenseForm';

afterEach(() => {
  cleanup();
  readReceipt.mockReset();
  released.value = true;
});

const wrap = (ui: ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
const photo = () => new File(['x'], 'receipt.jpg', { type: 'image/jpeg' });
/** A field by its label key (its label also holds the hint, read after the key). */
const field = (key: string) =>
  screen.getByLabelText(new RegExp(`^${key.replace(/\./g, '\\.')}(?!_)`)) as HTMLInputElement;

const reading = {
  expenseDate: '2026-12-21',
  supplierName: 'Office Plus Ltd',
  supplierTaxId: '510000000',
  totalMinor: 24800,
  vatMinor: 3783,
  description: 'Printer paper and ink',
  categoryId: 'cat-vat',
};

describe('ExpenseForm with a receipt photo', () => {
  it('fills the form from the photo, in the app language, and saves total, VAT and before VAT', async () => {
    readReceipt.mockResolvedValue(reading);
    const onSubmit = vi.fn(async (_params: { input: Record<string, unknown> }) => undefined);
    wrap(<ExpenseForm initialReceipt={photo()} onSuccess={vi.fn()} onCancel={vi.fn()} onSubmit={onSubmit} />);

    await screen.findByText('finance.expenses.receipt_filled');
    expect(readReceipt).toHaveBeenCalledWith(expect.any(File), 'he');
    expect(field('finance.expenses.amount').value).toBe('248');
    expect(field('finance.expenses.vat').value).toBe('37.83');
    expect(field('finance.expenses.supplier_name').value).toBe('Office Plus Ltd');
    expect(field('finance.expenses.supplier_vat').value).toBe('510000000');
    expect(field('finance.expenses.description').value).toBe('Printer paper and ink');
    expect(field('finance.expenses.expense_date').value).toBe('2026-12-21');

    // Nothing is saved until the studio presses Save.
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('finance.expenses.submit'));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0]?.[0].input).toMatchObject({
      p_category_id: 'cat-vat',
      p_total_amount_minor: 24800,
      p_vat_amount_minor: 3783,
      p_pretax_amount_minor: 21017,
      p_expense_date: '2026-12-21',
    });
  });

  it('never overwrites what the studio already typed', async () => {
    let resolve: (value: typeof reading) => void = () => undefined;
    readReceipt.mockReturnValue(new Promise((r) => (resolve = r)));
    wrap(<ExpenseForm onSuccess={vi.fn()} onCancel={vi.fn()} onSubmit={vi.fn()} />);

    fireEvent.change(field('finance.expenses.receipt'), { target: { files: [photo()] } });
    await screen.findByText('finance.expenses.receipt_reading');
    fireEvent.change(field('finance.expenses.description'), { target: { value: 'Ink' } });
    fireEvent.change(field('finance.expenses.expense_date'), { target: { value: '2026-12-20' } });
    resolve(reading);

    await screen.findByText('finance.expenses.receipt_filled');
    expect(field('finance.expenses.description').value).toBe('Ink');
    expect(field('finance.expenses.expense_date').value).toBe('2026-12-20');
    expect(field('finance.expenses.amount').value).toBe('248');
  });

  it('a receipt that cannot be read says so and leaves the form to fill in', async () => {
    readReceipt.mockResolvedValue(null);
    wrap(<ExpenseForm initialReceipt={photo()} onSuccess={vi.fn()} onCancel={vi.fn()} onSubmit={vi.fn()} />);
    await screen.findByText('finance.expenses.receipt_failed');
    expect(field('finance.expenses.amount').value).toBe('');
  });

  it('VAT must be below the amount', () => {
    wrap(<ExpenseForm onSuccess={vi.fn()} onCancel={vi.fn()} onSubmit={vi.fn()} />);
    fireEvent.change(field('finance.expenses.amount'), { target: { value: '100' } });
    fireEvent.change(field('finance.expenses.vat'), { target: { value: '100' } });
    expect(screen.getByText('finance.expenses.vat_too_high')).toBeTruthy();
  });

  it('before the feature reaches the studio: no VAT field and no reading', async () => {
    released.value = false;
    wrap(<ExpenseForm onSuccess={vi.fn()} onCancel={vi.fn()} onSubmit={vi.fn()} />);
    expect(screen.queryByLabelText(/^finance\.expenses\.vat(?!_)/)).toBeNull();
    fireEvent.change(field('finance.expenses.receipt'), { target: { files: [photo()] } });
    await new Promise((r) => setTimeout(r, 0));
    expect(readReceipt).not.toHaveBeenCalled();
  });
});
