// @vitest-environment jsdom
/**
 * The monthly payment reminders on screen (owner yes, 31 Dec 2026, on the drawing): the two days
 * under the switch, saved as they are picked, and the open months in Owed to you.
 * Run: pnpm -C apps/web test monthly-reminder-setting.test.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { OwedItem } from '@shared/owed';
import { MonthlyReminderDaysField } from '@/features/notifications-admin/components/MonthlyReminderDaysField';
import { OwedItemRow } from '@/features/finance-admin/components/OwedItemRow';
import { QuoteService } from '@/features/quotes/services/quoteService';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));
vi.mock('@/features/finance/components/RecordAnyPaymentForm', () => ({
  RecordAnyPaymentForm: ({ prefill }: { prefill: { itemKey: string; amountMinor: number } }) => <p>{`record ${prefill.itemKey} ${prefill.amountMinor}`}</p>,
}));

const days = (which: 'first' | 'second') => screen.getByLabelText<HTMLSelectElement>(new RegExp(which === 'first' ? 'first reminder' : 'second reminder', 'i'));

beforeEach(async () => {
  vi.restoreAllMocks();
  setTenant('dance');
  await setLanguage('en');
});

describe('Remind on the 5th and the 15th', () => {
  it('shows the saved days and saves a new one as it is picked', async () => {
    vi.spyOn(QuoteService, 'monthlyReminderDays').mockResolvedValue([5, 15]);
    const save = vi.spyOn(QuoteService, 'setMonthlyReminderDays').mockResolvedValue();
    renderInApp(<MonthlyReminderDaysField />);
    await waitFor(() => expect(days('first').value).toBe('5'));
    expect(days('second').value).toBe('15');
    fireEvent.change(days('second'), { target: { value: '20' } });
    await waitFor(() => expect(save.mock.calls[0]?.[1]).toEqual([5, 20]));
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(days('second').value).toBe('20');
    // A later first day pushes the second one on when they would be too close.
    fireEvent.change(days('first'), { target: { value: '18' } });
    await waitFor(() => expect(save.mock.calls[1]?.[1]).toEqual([18, 23]));
  });

  it('says when it was not saved, and goes back to the saved day', async () => {
    vi.spyOn(QuoteService, 'monthlyReminderDays').mockResolvedValue([5, 15]);
    vi.spyOn(QuoteService, 'setMonthlyReminderDays').mockRejectedValue(new Error('no'));
    renderInApp(<MonthlyReminderDaysField />);
    await waitFor(() => expect(days('first').value).toBe('5'));
    fireEvent.change(days('first'), { target: { value: '7' } });
    expect((await screen.findByRole('alert')).textContent).toContain("We couldn't save the days");
    expect(days('first').value).toBe('5');
  });

  it('never shows days when they could not be read', async () => {
    vi.spyOn(QuoteService, 'monthlyReminderDays').mockRejectedValue(new Error('no'));
    renderInApp(<MonthlyReminderDaysField />);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});

describe('an open month in Owed to you', () => {
  const item: OwedItem = {
    key: 'monthly:e1', kind: 'month_open', personId: 'p1', personName: 'Dana Levi', name: 'Ballet 6 to 8', forWhat: null, context: null,
    amountMinor: 36000, currency: 'ILS', since: '2027-01-01', dueDate: null, requestId: null, engagementId: 'e1', publicToken: null, proofSent: false,
    period: '2027-01', periods: ['2027-01', '2027-02'], oldestMinor: 18000, remindedOn: '2027-02-05', remindOn: '2027-02-15',
  };
  it('says which months, when the family was reminded and when the next one goes', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-02-06T10:00:00Z') });
    renderInApp(<ul><OwedItemRow item={item} /></ul>);
    const row = screen.getByTestId('owed-item');
    expect(row.textContent).toContain('January and February');
    expect(row.textContent).toMatch(/Reminded on (5 Feb|Feb 5)/);
    expect(row.textContent).toMatch(/Next reminder on (15 Feb|Feb 15)/);
    expect(row.textContent).toContain('A payment is recorded for the oldest month first.');
    // Recording starts with what the oldest month costs, not the two together.
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));
    expect(screen.getByText('record monthly:e1 18000')).toBeTruthy();
    vi.useRealTimers();
  });
});
