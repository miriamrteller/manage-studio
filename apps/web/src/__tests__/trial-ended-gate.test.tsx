// @vitest-environment jsdom
/**
 * After a free trial ends with no plan, admin pages show only "Choose a plan" and "Download your
 * data"; nothing changes for studios without a trial end date, during the trial, or with a plan.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';

const h = vi.hoisted(() => ({ devSite: true, sub: null as Record<string, unknown> | null, rpc: vi.fn() }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', subdomain: 'harbour' }) }));
vi.mock('@/lib/devStudioPicker', () => ({ isDevSite: () => h.devSite }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: h.rpc, functions: { invoke: vi.fn() } } }));

import i18n from '@/i18n/i18n';
import { TrialEndedGate } from '@/components/billing/TrialEndedGate';
import { rowsToCsv } from '@/services/studioDataExport';

const DAY = 86_400_000;
const BASE = { card_last4: null, has_subscription: false, last_payment_status: null, monthly_amount_agorot: null };
function renderIt() {
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TrialEndedGate><p>Admin home</p></TrialEndedGate>
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

beforeEach(async () => {
  h.devSite = true;
  h.rpc.mockReset().mockImplementation(async () => ({ data: h.sub ? [h.sub] : [], error: null }));
  Object.defineProperty(window, 'location', { value: { ...window.location, search: '' }, writable: true });
  await i18n.changeLanguage('en');
});
afterEach(cleanup);

describe('TrialEndedGate', () => {
  it('lets admins in with no trial end date (the studios OpalSwift set up)', async () => {
    h.sub = { ...BASE, trial_ends_at: null };
    renderIt();
    expect(await screen.findByText('Admin home')).toBeInTheDocument();
  });

  it('lets admins in while the trial runs, or once a plan is paid', async () => {
    h.sub = { ...BASE, trial_ends_at: new Date(Date.now() + DAY).toISOString() };
    renderIt();
    expect(await screen.findByText('Admin home')).toBeInTheDocument();
    cleanup();
    h.sub = { ...BASE, trial_ends_at: new Date(Date.now() - DAY).toISOString(), card_last4: '4242', has_subscription: true };
    renderIt();
    expect(await screen.findByText('Admin home')).toBeInTheDocument();
  });

  it('after the trial: Choose a plan and Download your data, and when bookings pause', async () => {
    h.sub = { ...BASE, trial_ends_at: new Date(Date.now() - DAY).toISOString() };
    renderIt();
    expect(await screen.findByRole('heading', { name: 'Your free trial has ended' })).toBeInTheDocument();
    expect(screen.queryByText('Admin home')).not.toBeInTheDocument();
    expect(screen.getByText(/Nothing has been deleted\./)).toBeInTheDocument();
    expect(screen.getByText(/^Your clients can still book online until .*Links to pay money already owed keep working\.$/)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Your OpalSwift plan' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download your data' })).toBeInTheDocument();
  });

  // Bug (26 Dec 2026, lock-page-after-paying): back from paying, the lock still said "Your free
  // trial has ended" while the payment was being confirmed, so it looked as if paying hadn't worked.
  it('lock-page-after-paying: back from paying, says the payment is being checked, then opens by itself', async () => {
    Object.defineProperty(window, 'location', { value: { ...window.location, search: '?plan_card=done' }, writable: true });
    h.sub = { ...BASE, trial_ends_at: new Date(Date.now() - DAY).toISOString() };
    renderIt();
    expect(await screen.findByRole('heading', { name: "Thank you. We're checking your payment" })).toBeInTheDocument();
    expect(screen.getByText(/Your studio opens by itself as soon as it's confirmed\./)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Your free trial has ended' })).not.toBeInTheDocument();
    h.sub = { ...h.sub, card_last4: '4242', has_subscription: true, last_payment_status: 'succeeded' };
    expect(await screen.findByText('Admin home', {}, { timeout: 8000 })).toBeInTheDocument();
  }, 12000);

  it('lock-page-after-paying: a payment that failed shows the plan again', async () => {
    Object.defineProperty(window, 'location', { value: { ...window.location, search: '?plan_card=done' }, writable: true });
    h.sub = { ...BASE, trial_ends_at: new Date(Date.now() - DAY).toISOString(), last_payment_status: 'failed' };
    renderIt();
    expect(await screen.findByRole('heading', { name: 'Your free trial has ended' })).toBeInTheDocument();
  });

  it('says new bookings are paused after the 14 extra days', async () => {
    h.sub = { ...BASE, trial_ends_at: new Date(Date.now() - 20 * DAY).toISOString() };
    renderIt();
    expect(await screen.findByText(/^New online bookings are paused until you choose a plan\./)).toBeInTheDocument();
  });

  it('locks nothing on the live site before prices are live', async () => {
    h.devSite = false;
    h.sub = { ...BASE, trial_ends_at: new Date(Date.now() - DAY).toISOString() };
    renderIt();
    expect(await screen.findByText('Admin home')).toBeInTheDocument();
  });
});

describe('Download your data', () => {
  it('writes every column of every row as CSV', () => {
    const csv = rowsToCsv([{ id: 'a', name: 'Dana, R' }, { id: 'b', meta: { x: 1 } }]);
    expect(csv).toContain('id,name,meta');
    expect(csv).toContain('a,"Dana, R",');
    expect(csv).toContain('b,,"{""x"":1}"');
  });
});
