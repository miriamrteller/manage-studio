// @vitest-environment jsdom
/**
 * "Could you check these for us?" (owner, 24 Dec 2026: "be super careful about financial data,
 * but we can't annoy the user"; "when showing rows to confirm, it needs to be the full row").
 * A likely client is never linked until the studio says so; one line per payer, ticked with
 * its likely answer, one press confirms them all, "Not them" leaves that payer unlinked.
 */
import type { ReactNode } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SuggestedPayment } from '@/features/finance-admin/import/checkMatches';

const h = vi.hoisted(() => ({ setClient: vi.fn(), rows: [] as SuggestedPayment[] }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 'tenant-1', currency: 'ILS' }) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: Record<string, unknown>) => (o ? `${k} ${JSON.stringify(o)}` : k), i18n: { language: 'en' } }),
}));
vi.mock('@/features/finance-admin/import/importedReceipts', () => ({
  ImportedReceiptsService: {
    clients: async () => [
      { id: 'c1', name: 'Alder F', email: 'k@example.test', phone: null },
      { id: 'c2', name: 'Dana Pemberly', email: null, phone: '+972500000000' },
    ],
    setClient: (incomeId: string, personId: string | null) => {
      h.setClient(incomeId, personId);
      return Promise.resolve(1);
    },
  },
}));
vi.mock('@/features/finance-admin/import/checkMatches', async (orig) => ({
  ...(await orig<typeof import('@/features/finance-admin/import/checkMatches')>()),
  CheckMatchesService: { list: async () => h.rows },
}));

import { CheckMatches } from '@/features/finance-admin/import/CheckMatches';
import { groupSuggestions, payerKey } from '@/features/finance-admin/import/checkMatches';

const pay = (id: string, payer: string | null, person: string, extra: SuggestedPayment['extra'] = []): SuggestedPayment => ({
  id,
  income_date: '2026-03-04',
  amount_minor: 12000,
  payer_name: payer,
  payer_email: null,
  payment_method: 'BIT',
  job_name: payer ? null : 'Pemberly shoot',
  description: null,
  receipt_book: null,
  receipt_number: null,
  extra,
  suggested_person_id: person,
  file_name: 'studio.xlsx',
  sheet_name: 'Payments',
});

function wrap(ui: ReactNode) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>;
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  h.setClient.mockReset();
});

describe('grouping the suggestions', () => {
  it('gives one line per payer and client, the busiest payer first', () => {
    const groups = groupSuggestions([pay('a', 'Sam Alder', 'c1'), pay('b', 'sam  ALDER', 'c1'), pay('c', 'Ron Pemberly', 'c2')]);
    expect(groups.map((g) => [g.payerName, g.payments.length])).toEqual([
      ['Sam Alder', 2],
      ['Ron Pemberly', 1],
    ]);
  });

  it('keeps payments with no payer name on lines of their own', () => {
    expect(groupSuggestions([pay('a', null, 'c2'), pay('b', null, 'c2')])).toHaveLength(2);
  });

  it('matches the database key: case, spaces and direction marks ignored', () => {
    expect(payerKey('\u200f Sam   Alder ')).toBe('sam alder');
  });
});

describe('the check list', () => {
  it('shows each payer once with the whole rows, and confirms the ticked ones in one press', async () => {
    h.rows = [pay('a', 'Sam Alder', 'c1', [{ label: 'Class', value: 'Tuesday' }]), pay('b', 'Sam Alder', 'c1'), pay('c', 'Ron Pemberly', 'c2')];
    render(wrap(<CheckMatches />));
    // One line until it is wanted (owner, 29 Dec 2026).
    fireEvent.click(await screen.findByText('import_matches.title'));
    await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(2));
    // The sheet's own column and where the row came from are shown.
    expect(screen.getByText('Tuesday')).toBeTruthy();
    expect(screen.getAllByText('studio.xlsx · Payments').length).toBe(3);

    fireEvent.click(screen.getAllByRole('checkbox')[1]); // not sure about Ron
    fireEvent.click(screen.getByText(/import_matches.confirm_all/));
    await waitFor(() => expect(h.setClient).toHaveBeenCalledTimes(1));
    // One answer for the payer: the database gives it to the payer's other rows.
    expect(h.setClient).toHaveBeenCalledWith('a', 'c1');
  });

  it('"Not them" leaves the payer unlinked for good', async () => {
    h.rows = [pay('c', 'Ron Pemberly', 'c2')];
    render(wrap(<CheckMatches />));
    // One line until it is wanted (owner, 29 Dec 2026).
    fireEvent.click(await screen.findByText('import_matches.title'));
    await waitFor(() => expect(screen.getByText('import_matches.not_them')).toBeTruthy());
    fireEvent.click(screen.getByText('import_matches.not_them'));
    await waitFor(() => expect(h.setClient).toHaveBeenCalledWith('c', null));
  });

  it('shows nothing when there is nothing to check', async () => {
    h.rows = [];
    const { container } = render(wrap(<CheckMatches />));
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toBe('');
  });
});
