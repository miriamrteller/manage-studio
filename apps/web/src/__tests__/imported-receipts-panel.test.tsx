// @vitest-environment jsdom
/**
 * Finance -> Import -> "Send receipt": one press sends the row with everything prefilled; rows
 * with an old receipt are never offered one; receipts off shows where to switch them on.
 */
import type { ReactNode } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({
  send: vi.fn(),
  setClient: vi.fn(),
  tenant: { invoicing_provider: 'ypay' } as Record<string, unknown>,
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 'tenant-1', currency: 'ILS', ...h.tenant }) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));
vi.mock('@/features/finance-admin/import/importedReceipts', async (orig) => {
  const actual = await orig<typeof import('@/features/finance-admin/import/importedReceipts')>();
  return {
    ...actual,
    ImportedReceiptsService: {
      list: async () => [
        { id: 'r1', income_date: '2026-03-04', amount_minor: 120000, payer_name: 'Sam Alder', payer_email: null, payment_method: 'BIT', job_name: 'Alder F', receipt_book: null, receipt_number: null, payment_id: null, person_id: 'c1', person_set_by_studio: false, suggested_person_id: null, payment: null },
        { id: 'r3', income_date: '2026-03-06', amount_minor: 7000, payer_name: 'Ron Pemberly', payer_email: null, payment_method: 'cash', job_name: null, receipt_book: null, receipt_number: null, payment_id: null, person_id: null, person_set_by_studio: false, suggested_person_id: 'c2', payment: null },
        { id: 'r2', income_date: '2026-03-05', amount_minor: 5000, payer_name: 'Old Receipt', payer_email: null, payment_method: 'cash', job_name: null, receipt_book: null, receipt_number: '17', payment_id: null, person_id: null, person_set_by_studio: false, suggested_person_id: null, payment: null },
      ],
      // r1 was linked to c1 by the database (link_imported_income).
      clients: async () => [
        { id: 'c1', name: 'Alder F', email: 'k@example.test' },
        { id: 'c2', name: 'Dana Pemberly', email: null, phone: '+972500000000' },
      ],
      setClient: (incomeId: string, personId: string | null) => {
        h.setClient(incomeId, personId);
        return Promise.resolve(3);
      },
      send: (rows: unknown) => {
        h.send(rows);
        return Promise.resolve([{ income_id: 'r1', ok: true, payment_id: 'p1' }]);
      },
    },
  };
});

import { ImportedReceipts } from '@/features/finance-admin/import/ImportedReceipts';

function wrap(ui: ReactNode) {
  return (
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
    </MemoryRouter>
  );
}

afterEach(() => {
  cleanup();
  h.send.mockReset();
  h.setClient.mockReset();
  h.tenant = { invoicing_provider: 'ypay' };
});

describe('ImportedReceipts', () => {
  it('sends a row in one press with the email of the matching client and the sheet method', async () => {
    render(wrap(<ImportedReceipts />));
    await waitFor(() => expect(screen.getByDisplayValue('k@example.test')).toBeTruthy());
    fireEvent.click(screen.getAllByRole('button', { name: 'finance.import.receipts.send' })[0]);
    await waitFor(() => expect(h.send).toHaveBeenCalledWith([{ income_id: 'r1', email: 'k@example.test', method: 'bit' }]));
    // Only open rows have a Send button; the old-receipt row is listed apart.
    expect(screen.getAllByRole('button', { name: 'finance.import.receipts.send' })).toHaveLength(2);
    expect(screen.getByText('finance.import.receipts.old_title')).toBeTruthy();
  });

  it('shows the linked client, and saves the studio\'s own choice', async () => {
    render(wrap(<ImportedReceipts />));
    const select = (await screen.findAllByLabelText('finance.import.receipts.client'))[0] as HTMLSelectElement;
    expect(select.value).toBe('c1');
    fireEvent.change(select, { target: { value: 'c2' } });
    await waitFor(() => expect(h.setClient).toHaveBeenCalledWith('r1', 'c2'));
    // One choice covers the payer's other payments, and the screen says how many.
    await waitFor(() => expect(screen.getByText('finance.import.receipts.client_saved_rows')).toBeTruthy());
  });

  it('a suggested client fills nothing in until the studio says yes, in one tap', async () => {
    render(wrap(<ImportedReceipts />));
    await screen.findByText('finance.import.receipts.client_suggested');
    // Only r1's linked email is filled in; r3's suggestion leaves its email blank.
    expect(screen.getAllByDisplayValue('k@example.test')).toHaveLength(1);
    // The full payment and the full client, so the studio can be sure (owner, 24 Dec 2026).
    expect(screen.getByText('finance.import.receipts.suggest_payment')).toBeTruthy();
    expect(screen.getAllByText('Ron Pemberly').length).toBeGreaterThan(1);
    expect(screen.getAllByText('cash').length).toBeGreaterThan(0);
    expect(screen.getByText('finance.import.receipts.suggest_client')).toBeTruthy();
    expect(screen.getAllByText('Dana Pemberly').length).toBeGreaterThan(1);
    expect(screen.getByText('+972500000000')).toBeTruthy();
    expect(screen.getByText('finance.import.receipts.suggest_no_email')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'finance.import.receipts.client_confirm' }));
    await waitFor(() => expect(h.setClient).toHaveBeenCalledWith('r3', 'c2'));
  });

  it('with receipts off, shows where to switch them on and offers no button', async () => {
    h.tenant = { invoicing_provider: 'none' };
    render(wrap(<ImportedReceipts />));
    await waitFor(() => expect(screen.getByText('finance.import.receipts.off_link')).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'finance.import.receipts.send' })).toBeNull();
  });
});
