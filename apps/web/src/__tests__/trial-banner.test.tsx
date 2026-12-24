// @vitest-environment jsdom
/**
 * The free-trial notice for studio admins: days left with "Choose a plan"; in the last 3 days
 * the end date, back each day. Closable. Never for studios without a trial end date.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';

const h = vi.hoisted(() => ({ devSite: true, sub: null as Record<string, unknown> | null, rpc: vi.fn() }));
vi.mock('@/hooks/useHasFeature', () => ({ useHasFeature: () => ({ hasFeature: () => false }) }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1' }) }));
vi.mock('@/lib/devStudioPicker', () => ({ isDevSite: () => h.devSite }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: h.rpc } }));

import i18n from '@/i18n/i18n';
import { TrialBanner, trialBannerState } from '@/components/billing/TrialBanner';

const DAY = 86_400_000;
function renderIt() {
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><TrialBanner /></MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

beforeEach(async () => {
  h.devSite = true;
  h.rpc.mockReset().mockImplementation(async () => ({ data: h.sub ? [h.sub] : [], error: null }));
  window.localStorage.clear();
  await i18n.changeLanguage('en');
});
afterEach(cleanup);

describe('trialBannerState', () => {
  const now = new Date('2026-12-23T08:00:00Z');
  it('nothing without a trial end, once a card is saved, or after the end', () => {
    expect(trialBannerState({ trial_ends_at: null, card_last4: null }, now)).toBeNull();
    expect(trialBannerState({ trial_ends_at: '2027-01-06T08:00:00Z', card_last4: '4242' }, now)).toBeNull();
    expect(trialBannerState({ trial_ends_at: '2026-12-20T08:00:00Z', card_last4: null }, now)).toBeNull();
  });
  it('the last 3 days are "final" and come back each day', () => {
    expect(trialBannerState({ trial_ends_at: '2027-01-06T08:00:00Z', card_last4: null }, now)).toMatchObject({ daysLeft: 14, final: false });
    const s = trialBannerState({ trial_ends_at: '2026-12-26T08:00:00Z', card_last4: null }, now);
    expect(s).toMatchObject({ daysLeft: 3, final: true, dismissKey: 'final:2026-12-23' });
  });
});

describe('TrialBanner', () => {
  it('says how many days are left and links to Choose a plan', async () => {
    h.sub = { trial_ends_at: new Date(Date.now() + 10 * DAY).toISOString(), card_last4: null, has_subscription: false };
    renderIt();
    expect(await screen.findByText(/^Free trial: 10 days left\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Choose a plan' })).toHaveAttribute('href', '/admin/settings/payments');
  });

  it('names the end date in the last days, and closes', async () => {
    h.sub = { trial_ends_at: new Date(Date.now() + 2 * DAY).toISOString(), card_last4: null, has_subscription: false };
    renderIt();
    expect(await screen.findByText(/^Your free trial ends on /)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText(/^Your free trial ends on /)).not.toBeInTheDocument();
  });

  it('shows nothing for a studio with no trial end date', async () => {
    h.sub = { trial_ends_at: null, card_last4: null, has_subscription: false };
    const { container } = renderIt();
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });
});
