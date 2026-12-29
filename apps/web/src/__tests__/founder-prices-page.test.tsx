// @vitest-environment jsdom
/**
 * Platform → Billing → Founders (owner, 29 Dec 2026): each founder whose price is ending, what
 * they pay next, one tap for the soft step, and only a lower price once the founder was told.
 * Prices are the owner's data: the amounts here are made up.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';

const h = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>>, rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: h.rpc } }));

import i18n from '@/i18n/i18n';
import { FounderPrices } from '@/features/platform/components/FounderPrices';

const ROW = {
  tenant_id: 't1', studio: 'Lens', monthly_agorot: 5_100, ends_on: '2027-04-15',
  next_agorot: null, next_months: null, next_ask: false, chosen: false, told: false,
};

const show = (url = '/platform/billing') =>
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[url]}><FounderPrices /></MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );

beforeEach(async () => {
  await i18n.changeLanguage('en');
  h.rows = [{ ...ROW }];
  h.rpc.mockReset().mockImplementation(async (name: string) => {
    if (name === 'platform_founder_prices') return { data: h.rows, error: null };
    if (name === 'platform_founder_step') return { data: [{ step_agorot: 7_100, step_months: 2 }], error: null };
    return { data: 'ok', error: null };
  });
});
afterEach(cleanup);

describe('Founders', () => {
  it('shows each founder, the soft step that goes on if nothing is chosen, and when', async () => {
    show();
    expect(await screen.findByText('Lens')).toBeInTheDocument();
    expect(screen.getByText(/Next: ₪71 a month for 2 months, then ₪229/)).toBeInTheDocument();
    expect(screen.getByText(/Not chosen yet\. The soft step goes on by itself on/)).toBeInTheDocument();
  });

  it('the link in the owner\'s email opens that founder with the soft step ready: one tap saves it', async () => {
    show('/platform/billing?founder=t1&use=step');
    await screen.findByText('Next price for Lens');
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Save' }).at(-1)).toBeEnabled());
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' }).at(-1) as HTMLElement);
    await waitFor(() =>
      expect(h.rpc).toHaveBeenCalledWith('set_founder_next_price', { p_tenant_id: 't1', p_agorot: 7_100, p_months: 2, p_ask: false }));
  });

  it('"another price" can\'t be the normal price or more', async () => {
    show('/platform/billing?founder=t1');
    fireEvent.click(await screen.findByLabelText('Another price…'));
    const price = screen.getAllByLabelText('Price a month (₪)').at(-1) as HTMLElement;
    fireEvent.change(price, { target: { value: '229' } });
    expect(screen.getByText(/That's the normal price or more/)).toBeInTheDocument();
  });

  it('once the founder was told, a higher price can\'t be picked', async () => {
    h.rows = [{ ...ROW, next_agorot: 7_100, next_months: 2, chosen: true, told: true }];
    show('/platform/billing?founder=t1');
    expect(await screen.findByLabelText(/^The normal price/)).toBeDisabled();
    expect(screen.getAllByText(/you can only lower it/).length).toBeGreaterThan(0);
  });
});
