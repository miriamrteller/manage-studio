// @vitest-environment jsdom
/**
 * "How much did they pay?" on Record payment (owner, 22 Dec 2026): All of it (filled in, one
 * tap as before) or Part of it, which shows what will still be owed. Class payments only, once
 * the feature is out for the studio. Fakes only.
 * Run: pnpm -C apps/web test paid-amount-choice.test.tsx
 */
import type { ReactNode } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '../i18n/en.json';
import he from '../i18n/he.json';
import { RELEASES } from '@shared/releases';

const { invoke, released } = vi.hoisted(() => ({ invoke: vi.fn(), released: { on: true } }));
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke } } }));
vi.mock('@/features/finance/hooks/useManualPaymentMethods', () => ({
  useManualPaymentMethods: () => ['cash', 'bank_transfer'],
}));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => released.on }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts?.amount ? `${key}:${String(opts.amount)}` : key),
    i18n: { language: 'en' },
  }),
}));

import { RecordPaymentModal } from '../features/finance/components/RecordPaymentModal';
import { owedAfterMinor, paidAmountMinor } from '../features/finance/components/PaidAmountChoice';

afterEach(() => {
  cleanup();
  invoke.mockReset();
  released.on = true;
});

const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
const modal = (partChoice = true) => (
  <RecordPaymentModal engagementId="eng-1" onRecorded={vi.fn()} defaultAmountMinor={19000} currency="ILS" partChoice={partChoice} />
);

describe('helpers', () => {
  it('all of it is the full amount; a part is what was typed', () => {
    expect(paidAmountMinor('all', 19000, '')).toBe(19000);
    expect(paidAmountMinor('part', 19000, '50')).toBe(5000);
    expect(paidAmountMinor('part', 19000, '')).toBeNull();
  });
  it('what will still be owed never goes below nothing', () => {
    expect(owedAfterMinor(19000, 5000)).toBe(14000);
    expect(owedAfterMinor(19000, 25000)).toBe(0);
    expect(owedAfterMinor(19000, null)).toBe(0);
  });
});

describe('Record payment: All of it / Part of it', () => {
  it('starts on All of it and records the full amount in one tap', async () => {
    invoke.mockResolvedValue({ data: { ok: true }, error: null });
    wrap(modal());
    expect(screen.getByRole('radio', { name: /finance.record_payment.choice.all/ })).toBeChecked();
    expect(screen.queryByLabelText(/finance.record_payment.choice.amount/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'finance.record_payment.submit' }));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('record-payment', { body: expect.objectContaining({ amount_minor: 19000 }) }),
    );
  });

  it('Part of it takes the amount typed and says what will still be owed', async () => {
    invoke.mockResolvedValue({ data: { ok: true }, error: null });
    wrap(modal());
    fireEvent.click(screen.getByRole('radio', { name: 'finance.record_payment.choice.part' }));
    const submit = screen.getByRole('button', { name: 'finance.record_payment.submit' });
    expect(submit).toBeDisabled(); // nothing typed yet
    fireEvent.change(screen.getByLabelText(/finance.record_payment.choice.amount/), { target: { value: '50' } });
    expect(screen.getByText(/finance.record_payment.choice.left:/)).toBeTruthy();
    fireEvent.click(submit);
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('record-payment', { body: expect.objectContaining({ amount_minor: 5000 }) }),
    );
  });

  it('keeps the plain amount box where it is not a class payment, or before the feature is out', () => {
    wrap(modal(false));
    expect(screen.queryByTestId('paid-amount-choice')).toBeNull();
    expect(screen.getByLabelText(/finance.record_payment.amount/)).toHaveValue('190');
    cleanup();
    released.on = false;
    wrap(modal());
    expect(screen.queryByTestId('paid-amount-choice')).toBeNull();
  });

  it('is on the release list with its words in English and Hebrew', () => {
    expect(RELEASES.some((r) => r.id === 'part_payment_choice')).toBe(true);
    for (const lang of [en, he]) {
      const c = lang.finance.record_payment.choice;
      expect(c.question && c.all && c.part && c.amount && c.left).toBeTruthy();
      expect(lang.whats_new.items.part_payment_choice.title).toBeTruthy();
      expect(lang.whats_new.items.part_payment_choice.body).toBeTruthy();
    }
  });
});
