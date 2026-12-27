// @vitest-environment jsdom
/**
 * Easy to find, step 6 (owner rule 24 Dec 2026: one record, shown wherever it belongs).
 * "How to pay" could be written twice: the studio's own words and its ways to pay. Every
 * place a client reads it asks one rule (studioPayText); Settings asks the studio once.
 */
import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';
import { studioPayText, studioShouldPickPayText } from '@shared/payText';
import { renderOfflineInstructionsBlock } from '../../../../supabase/functions/_shared/render-payment-email.ts';

const WAYS = {
  accepts_bit: false,
  bit_phone: null,
  accepts_bank: true,
  bank_details: 'Bank 12, branch 345, account 678901',
  accepts_cash: true,
  cash_instructions: 'At the front desk',
  accepts_cheque: false,
  cheque_instructions: null,
};
const OWN = 'Please pay at your first lesson.';

describe('the one rule', () => {
  it('lists the ways, then the own words, until the studio picks', () => {
    const r = studioPayText({ ownWords: OWN, choice: null, ways: WAYS });
    expect(r.ways.map((w) => w.method)).toEqual(['bank', 'cash']);
    expect(r.ownWords).toBe(OWN);
    expect(studioShouldPickPayText({ ownWords: OWN, choice: null, ways: WAYS })).toBe(true);
  });

  it('"Just the ways to pay" hides the own words, "Keep both" keeps them; neither asks again', () => {
    expect(studioPayText({ ownWords: OWN, choice: 'ways', ways: WAYS }).ownWords).toBeNull();
    expect(studioPayText({ ownWords: OWN, choice: 'both', ways: WAYS }).ownWords).toBe(OWN);
    expect(studioShouldPickPayText({ ownWords: OWN, choice: 'ways', ways: WAYS })).toBe(false);
    expect(studioShouldPickPayText({ ownWords: OWN, choice: 'both', ways: WAYS })).toBe(false);
  });

  it('never shows the same text twice', () => {
    const r = studioPayText({ ownWords: '  at the FRONT desk ', choice: 'both', ways: WAYS });
    expect(r.ownWords).toBeNull();
    expect(studioShouldPickPayText({ ownWords: 'At the front desk', choice: null, ways: WAYS })).toBe(false);
  });

  it('with no ways, the own words always show (nothing would be left otherwise)', () => {
    expect(studioPayText({ ownWords: OWN, choice: 'ways', ways: null }).ownWords).toBe(OWN);
    expect(studioShouldPickPayText({ ownWords: OWN, choice: null, ways: null })).toBe(false);
  });
});

describe('payment reminder email', () => {
  it('lists each way once, then "From the studio", in English and Hebrew', () => {
    const { ways, ownWords } = studioPayText({ ownWords: OWN, choice: null, ways: WAYS });
    const en = renderOfflineInstructionsBlock('en', ownWords, '#123456', ways);
    expect(en).toContain('Bank transfer');
    expect(en).toContain('Bank 12, branch 345, account 678901');
    expect(en).toContain('From the studio');
    expect(en.split(OWN)).toHaveLength(2);
    const he = renderOfflineInstructionsBlock('he', ownWords, '#123456', ways);
    expect(he).toContain('העברה בנקאית');
    expect(he).toContain('מהסטודיו');
  });

  it('without ways it reads as before: the own words, or the standard line', () => {
    expect(renderOfflineInstructionsBlock('en', OWN, '#123456')).toContain(OWN);
    expect(renderOfflineInstructionsBlock('en', null, '#123456')).toContain('Please pay at the studio');
    expect(renderOfflineInstructionsBlock('en', OWN, '#123456')).not.toContain('From the studio');
  });
});

const h = vi.hoisted(() => ({ choice: null as string | null, saved: [] as (string | null)[] }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1' }) }));
vi.mock('@/features/pay-direct/useStudioPayWays', () => ({
  useStudioPayWays: () => ({ ways: { data: WAYS } }),
}));
vi.mock('@/features/pay-direct/usePayTextChoice', () => ({
  usePayTextChoice: () => ({
    query: { data: { ownWords: OWN, choice: h.choice } },
    save: {
      isPending: false,
      mutateAsync: async (c: string | null) => {
        h.saved.push(c);
      },
    },
  }),
}));

import i18n from '@/i18n/i18n';
import { PayTextChoice } from '@/features/settings/components/PayTextChoice';

function show() {
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient()}>
        <PayTextChoice />
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

afterEach(() => {
  cleanup();
  h.saved = [];
});

describe('Settings asks once, politely, and never blocks', () => {
  it('shows both texts side by side and saves the pick', async () => {
    h.choice = null;
    show();
    expect(screen.getByText(OWN)).toBeInTheDocument();
    expect(screen.getByText(/Bank 12, branch 345/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Just the ways to pay' }));
    await waitFor(() => expect(h.saved).toEqual(['ways']));
  });

  it('"Maybe later" just hides it', () => {
    h.choice = null;
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Maybe later' }));
    expect(screen.queryByTestId('pay-text-choice')).toBeNull();
    expect(h.saved).toEqual([]);
  });

  it('after "Just the ways to pay", the studio can bring its words back', async () => {
    h.choice = 'ways';
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Bring my words back' }));
    await waitFor(() => expect(h.saved).toEqual([null]));
  });

  it('after "Keep both", it does not ask again', () => {
    h.choice = 'both';
    show();
    expect(screen.queryByTestId('pay-text-choice')).toBeNull();
    expect(screen.queryByTestId('pay-text-chosen')).toBeNull();
  });
});
