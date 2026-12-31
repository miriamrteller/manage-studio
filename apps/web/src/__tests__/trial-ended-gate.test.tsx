// @vitest-environment jsdom
/**
 * After a free trial ends with no plan, the studio is paused gently (owner, 31 Dec 2026: 7, 14
 * and 28 days): two weeks of everything with a kind note, then admin pages show only "Choose a
 * plan" and "Download your data"; nothing changes for studios without a trial end date, during
 * the trial, or with a plan.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';

const h = vi.hoisted(() => ({ devSite: true, sub: null as Record<string, unknown> | null, rpc: vi.fn() }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', subdomain: 'harbour' }) }));
vi.mock('@/lib/devStudioPicker', () => ({ isDevSite: () => h.devSite }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: h.rpc, functions: { invoke: vi.fn() } } }));

import i18n from '@/i18n/i18n';
import { TrialEndedGate } from '@/components/billing/TrialEndedGate';
import { formatCalendarDay, localeFor } from '@shared/format';
import { addStudioDays, studioDate } from '@shared/studioTime';
import { rowsToCsv } from '@/services/studioDataExport';

const DAY = 86_400_000;
const BASE = { card_last4: null, has_subscription: false, last_payment_status: null, monthly_amount_agorot: null };
function renderIt() {
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <TrialEndedGate><p>Admin home</p></TrialEndedGate>
        </MemoryRouter>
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

  it('the first two weeks after the trial: everything opens, with a kind note', async () => {
    h.sub = { ...BASE, trial_ends_at: new Date(Date.now() - DAY).toISOString() };
    renderIt();
    expect(await screen.findByText('Admin home')).toBeInTheDocument();
    expect(await screen.findByRole('note')).toHaveTextContent(/Everything keeps working as usual for now\./);
    cleanup();
    h.sub = { ...BASE, trial_ends_at: new Date(Date.now() - 8 * DAY).toISOString() };
    renderIt();
    expect(await screen.findByText('Admin home')).toBeInTheDocument();
    expect(await screen.findByRole('note')).toHaveTextContent(/adding new clients and setting up anything new is paused/);
  });

  it('a card declined on every try keeps its plan: Update your card, and the price stays', async () => {
    h.sub = {
      ...BASE, trial_ends_at: new Date(Date.now() - 90 * DAY).toISOString(), card_last4: '4242', has_subscription: true,
      billing_interval: 'month', cancel_at_period_end: false, failed_attempts: 3,
      next_charge_on: addStudioDays(studioDate(), -25), last_payment_status: 'failed',
    };
    renderIt();
    expect(await screen.findByRole('heading', { name: "We couldn't take payment for your plan" })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Change card' })).toBeInTheDocument();
    expect(screen.getByText(/we'll try the new card the next morning/)).toBeInTheDocument();
  });

  it('after the trial: Choose a plan and Download your data, and when bookings pause', async () => {
    h.sub = { ...BASE, trial_ends_at: new Date(Date.now() - 15 * DAY).toISOString() };
    renderIt();
    expect(await screen.findByRole('heading', { name: 'Your free trial has ended' })).toBeInTheDocument();
    expect(screen.queryByText('Admin home')).not.toBeInTheDocument();
    expect(screen.getByText(/Nothing has been deleted\./)).toBeInTheDocument();
    expect(screen.getByText(/^Your clients can still book online until .*Links to pay money already owed keep working\.$/)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Your OpalSwift plan' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download your data' })).toBeInTheDocument();
  });

  // Bug (29 Dec 2026, cancelled-plan-stays-open): a saved card counted as a plan for ever, so a
  // studio whose cancelled plan had run out stayed open for free.
  describe('cancelled-plan-stays-open', () => {
    const day = (n: number) => addStudioDays(studioDate(), n);
    const PLAN = {
      ...BASE, trial_ends_at: new Date(Date.now() - 60 * DAY).toISOString(), card_last4: '4242', has_subscription: true,
      last_payment_status: 'succeeded', billing_interval: 'month', cancel_at_period_end: true, had_plan_before: true,
    };

    it.each([
      ['en', 'Your plan has ended', /^Your clients can still book online until /, /Nothing has been deleted\./, 'Download your data'],
      ['he', 'המנוי שלכם הסתיים', /^הלקוחות שלכם יכולים להמשיך להזמין אונליין עד /, /שום דבר לא נמחק\./, 'הורדת הנתונים שלכם'],
    ])('%s: two weeks after a cancelled plan ends, asks for a plan and keeps the data', async (lang, title, open, kept, download) => {
      await i18n.changeLanguage(lang);
      h.sub = { ...PLAN, next_charge_on: day(-15) };
      renderIt();
      expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
      expect(screen.queryByText('Admin home')).not.toBeInTheDocument();
      const until = formatCalendarDay(day(13), localeFor(lang));
      expect(screen.getByText(open)).toHaveTextContent(until);
      expect(screen.getByText(kept)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: download })).toBeInTheDocument();
    });

    it('shows the plans to choose from, not the old plan with "Keep my plan"', async () => {
      h.sub = { ...PLAN, next_charge_on: day(-15) };
      renderIt();
      expect(await screen.findByRole('button', { name: /^Pay / })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Keep my plan' })).not.toBeInTheDocument();
    });

    it('stays open through the last day it was promised, and when it was never cancelled', async () => {
      h.sub = { ...PLAN, next_charge_on: day(0) };
      renderIt();
      expect(await screen.findByText('Admin home')).toBeInTheDocument();
      cleanup();
      h.sub = { ...PLAN, next_charge_on: day(-20), cancel_at_period_end: false };
      renderIt();
      expect(await screen.findByText('Admin home')).toBeInTheDocument();
    });

    it('never closes a studio whose free time is still running', async () => {
      h.sub = { ...PLAN, next_charge_on: day(-10), trial_ends_at: new Date(Date.now() + 30 * DAY).toISOString() };
      renderIt();
      expect(await screen.findByText('Admin home')).toBeInTheDocument();
      cleanup();
      h.sub = { ...PLAN, next_charge_on: day(-10), free_until: day(3) };
      renderIt();
      expect(await screen.findByText('Admin home')).toBeInTheDocument();
    });

    it('closes a studio OpalSwift set up (no trial date) too, and says when new bookings are paused', async () => {
      h.sub = { ...PLAN, trial_ends_at: null, next_charge_on: day(-30) };
      renderIt();
      expect(await screen.findByText(/^New online bookings are paused until you choose a plan\./)).toBeInTheDocument();
    });

    it('back from paying again, it checks the payment, then opens by itself', async () => {
      Object.defineProperty(window, 'location', { value: { ...window.location, search: '?plan_card=done' }, writable: true });
      h.sub = { ...PLAN, next_charge_on: day(-15), last_payment_status: 'pending' };
      renderIt();
      expect(await screen.findByRole('heading', { name: "Thank you. We're checking your payment" })).toBeInTheDocument();
      h.sub = { ...PLAN, next_charge_on: day(30), cancel_at_period_end: false, last_payment_status: 'succeeded' };
      expect(await screen.findByText('Admin home', {}, { timeout: 8000 })).toBeInTheDocument();
    }, 12000);
  });

  // Bug (26 Dec 2026, lock-page-after-paying): back from paying, the lock still said "Your free
  // trial has ended" while the payment was being confirmed, so it looked as if paying hadn't worked.
  it('lock-page-after-paying: back from paying, says the payment is being checked, then opens by itself', async () => {
    Object.defineProperty(window, 'location', { value: { ...window.location, search: '?plan_card=done' }, writable: true });
    h.sub = { ...BASE, trial_ends_at: new Date(Date.now() - 15 * DAY).toISOString() };
    renderIt();
    expect(await screen.findByRole('heading', { name: "Thank you. We're checking your payment" })).toBeInTheDocument();
    expect(screen.getByText(/Your studio opens by itself as soon as it's confirmed\./)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Your free trial has ended' })).not.toBeInTheDocument();
    h.sub = { ...h.sub, card_last4: '4242', has_subscription: true, last_payment_status: 'succeeded' };
    expect(await screen.findByText('Admin home', {}, { timeout: 8000 })).toBeInTheDocument();
  }, 12000);

  it('lock-page-after-paying: a payment that failed shows the plan again', async () => {
    Object.defineProperty(window, 'location', { value: { ...window.location, search: '?plan_card=done' }, writable: true });
    h.sub = { ...BASE, trial_ends_at: new Date(Date.now() - 15 * DAY).toISOString(), last_payment_status: 'failed' };
    renderIt();
    expect(await screen.findByRole('heading', { name: 'Your free trial has ended' })).toBeInTheDocument();
  });

  it('says new bookings are paused after the extra days', async () => {
    h.sub = { ...BASE, trial_ends_at: new Date(Date.now() - 30 * DAY).toISOString() };
    renderIt();
    expect(await screen.findByText(/^New online bookings are paused until you choose a plan\./)).toBeInTheDocument();
  });

  it('locks nothing on the live site before prices are live', async () => {
    h.devSite = false;
    h.sub = { ...BASE, trial_ends_at: new Date(Date.now() - 15 * DAY).toISOString() };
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
