// @vitest-environment jsdom
/**
 * "Ask OpalSwift about your studio": the app writes each answer from the studio's records,
 * with the same hooks as the pages it links to. Money comes from Owed to you's own rule.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { OwedClient } from '@shared/owed';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o ? `${k}${JSON.stringify(o)}` : k),
    i18n: { language: 'en' },
  }),
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', currency: 'ILS' }) }));
const PEOPLE: Record<string, { id: string; name: string; email: string | null; phone: string | null }> = {
  p1: { id: 'p1', name: 'Maya Thornby', email: 'maya@example.test', phone: null },
  p2: { id: 'p2', name: 'Maya Pemberly', email: null, phone: '050-0000000' },
};
let owedClients: OwedClient[] = [];
vi.mock('@/features/finance-admin/hooks/useOwed', () => ({
  useOwed: (o: { personId?: string } = {}) => ({
    clients: o.personId ? owedClients.filter((c) => c.personId === o.personId) : owedClients,
    isLoading: false,
    error: null,
  }),
}));
vi.mock('@/features/finance-admin/hooks/useFinanceSummary', () => ({
  useFinanceSummary: () => ({ summary: { net_revenue_minor: 120000, payment_count: 3 }, isLoading: false, error: null }),
}));
vi.mock('@/features/ask-payment/AskForPaymentDialog', () => ({
  AskForPaymentDialog: ({ person }: { person: { name: string } }) => <output data-testid="ask">{person.name}</output>,
}));
vi.mock('@/features/assistant/askAboutStudio', () => ({
  usePeopleBasics: (ids: string[]) => ({ data: ids.map((id) => PEOPLE[id]), isError: false }),
  useLastPayment: () => ({ data: { amountMinor: 35000, currency: 'ILS', paidAt: '2026-12-03T10:00:00Z' }, isLoading: false, isError: false }),
  incomeRange: () => ({ startDate: '2026-12-01', endDate: '2026-12-31' }),
}));

import { LookupAnswer } from '@/features/assistant/LookupAnswer';

const client = (personId: string, totalMinor: number): OwedClient => ({
  personId,
  personName: PEOPLE[personId].name,
  totalMinor,
  currency: 'ILS',
  since: '2026-12-01',
  items: [
    {
      key: `job:${personId}`, kind: 'request', personId, personName: PEOPLE[personId].name, name: 'December classes',
      forWhat: 'other', context: null, amountMinor: totalMinor, currency: 'ILS', since: '2026-12-01', dueDate: null,
      requestId: 'r1', engagementId: 'e1', publicToken: null, proofSent: false,
    },
  ],
});

const show = (lookup: Parameters<typeof LookupAnswer>[0]['lookup'], refs: Parameters<typeof LookupAnswer>[0]['refs'] = []) =>
  render(
    <MemoryRouter>
      <LookupAnswer lookup={lookup} refs={refs} onLeave={() => {}} />
    </MemoryRouter>,
  );

describe('LookupAnswer', () => {
  it('not paid: the exact amount from Owed to you, a link to the client and Ask for a payment', () => {
    owedClients = [client('p1', 35000)];
    show({ kind: 'person_money', person: 1, period: 'this_month' }, [{ n: 1, typed: 'Maya Thornby', ids: ['p1'] }]);
    expect(screen.getByText(/assistant\.studio\.money_owes/).textContent).toContain('₪350');
    expect(screen.getByRole('link').getAttribute('href')).toBe('/admin/people/p1');
    fireEvent.click(screen.getByRole('button', { name: 'ask_payment.button' }));
    expect(screen.getByTestId('ask').textContent).toBe('Maya Thornby');
  });

  it('paid: nothing owed, and the last payment', () => {
    owedClients = [];
    show({ kind: 'person_money', person: 1, period: 'this_month' }, [{ n: 1, typed: 'Maya Thornby', ids: ['p1'] }]);
    expect(screen.getByText(/assistant\.studio\.money_paid/).textContent).toContain('₪350');
    expect(screen.queryByRole('button', { name: 'ask_payment.button' })).toBeNull();
  });

  it('two people match: asks politely which one, then answers for that one', () => {
    owedClients = [client('p2', 10000)];
    show({ kind: 'person_money', person: 1, period: 'this_month' }, [{ n: 1, typed: 'Maya', ids: ['p1', 'p2'] }]);
    expect(screen.getByText(/assistant\.studio\.which/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Maya Pemberly/ }));
    expect(screen.getByText(/assistant\.studio\.money_owes/).textContent).toContain('₪100');
  });

  it('no one recognised: asks who they meant, never guesses', () => {
    show({ kind: 'contact', person: null, period: 'this_month' });
    expect(screen.getByText('assistant.studio.who')).toBeTruthy();
  });

  it('who owes: the same total as Owed to you, with a link to it', () => {
    owedClients = [client('p1', 35000), client('p2', 10000)];
    show({ kind: 'who_owes', person: null, period: 'this_month' });
    expect(screen.getByText(/assistant\.studio\.owes/).textContent).toContain('₪450');
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toContain('/admin/finance/owed');
  });

  it('income: Finance’s own figure for the month', () => {
    show({ kind: 'income', person: null, period: 'this_month' });
    expect(screen.getByText(/assistant\.studio\.income/).textContent).toContain('₪1,200');
  });
});
