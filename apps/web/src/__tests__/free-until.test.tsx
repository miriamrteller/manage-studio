// @vitest-environment jsdom
/**
 * Platform → Features: "Free until" for one studio (owner, 29 Dec 2026). Fakes only.
 * Run: pnpm -C apps/web test free-until.test.tsx
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { studioDate } from '@shared/studioTime';
import { addDaysToDay, moreFreeUntil } from '@shared/platformPlan';

const h = vi.hoisted(() => ({ rpc: vi.fn(), row: {} as Record<string, unknown>, fail: false }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: h.rpc } }));

import i18n from '@/i18n/i18n';
import { FreeUntil } from '../features/platform/components/FreeUntil';

const today = studioDate();
const inTen = addDaysToDay(today, 10);

function show() {
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <FreeUntil tenantId="t1" />
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  h.fail = false;
  h.row = { tenant_id: 't1', trial_ends_at: `${inTen}T10:00:00.000Z`, card_last4: null };
  h.rpc.mockReset();
  h.rpc.mockImplementation(async (fn: string, args?: { p_day: string }) => {
    if (fn === 'platform_billing_overview') return { data: [{ tenant_id: 'other', trial_ends_at: null, card_last4: null }, h.row], error: null };
    if (h.fail) return { data: null, error: { message: 'free_until_bad_day' } };
    h.row = { ...h.row, trial_ends_at: `${args!.p_day}T20:59:59.000Z` };
    return { data: null, error: null };
  });
});
afterEach(cleanup);

describe('Free until', () => {
  it('"3 more months" fills in the day, and Save saves it and shows it back', async () => {
    show();
    const box = await screen.findByLabelText('Free until');
    expect(box).toHaveValue(inTen);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '3 more months' }));
    const day = moreFreeUntil(today, inTen);
    expect(box).toHaveValue(day);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('platform_set_free_until', { p_tenant_id: 't1', p_day: day }));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(box).toHaveValue(day);
  });

  it('a day that isn\'t after today can\'t be saved, and says so', async () => {
    show();
    fireEvent.change(await screen.findByLabelText('Free until'), { target: { value: today } });
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a day after today.');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('a save that fails keeps the typed day and says it wasn\'t saved', async () => {
    h.fail = true;
    show();
    fireEvent.click(await screen.findByRole('button', { name: '3 more months' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('wasn\'t saved');
    expect(screen.getByLabelText('Free until')).toHaveValue(moreFreeUntil(today, inTen));
  });

  it('a studio on a plan, or with no end date, has nothing to change', async () => {
    h.row = { ...h.row, card_last4: '4242' };
    const { unmount } = show();
    expect(await screen.findByText('This studio is on a paid plan.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    unmount();
    h.row = { ...h.row, card_last4: null, trial_ends_at: null };
    show();
    expect(await screen.findByText('This studio is free, with no end date.')).toBeInTheDocument();
  });

  it('reads well in Hebrew', async () => {
    await i18n.changeLanguage('he');
    show();
    expect(await screen.findByLabelText('חינם עד')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'עוד 3 חודשים' })).toBeInTheDocument();
  });
});
