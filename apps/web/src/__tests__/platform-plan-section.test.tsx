// @vitest-environment jsdom
/**
 * Settings → Payments, "Your OpalSwift plan": Yearly / Monthly, set-up or help with one part, the exact amount
 * on the Pay button, what renews when, and Cancel plan / Keep my plan. Dev website, or the live
 * site only for studios with a trial end or a plan once prices are live.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';

const h = vi.hoisted(() => ({
  devSite: true,
  forSale: true,
  /** The joining price the page is offered (null: these tests are about the normal price). */
  joining: null as { lastDay: string; monthlyAgorot: number } | null,
  sub: null as Record<string, unknown> | null,
  rpc: vi.fn(),
  invoke: vi.fn(),
  assign: vi.fn(),
}));

import { addStudioDays, studioDate } from '@shared/studioTime';
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1' }) }));
vi.mock('@/lib/devStudioPicker', () => ({ isDevSite: () => h.devSite }));
// The set-up and help tests run with set-up on sale; "set-up off sale" below runs it as it ships.
vi.mock('@shared/platformPlan', async (orig) => {
  const actual = await orig<typeof import('@shared/platformPlan')>();
  return { ...actual, get SETUP_FOR_SALE() { return h.forSale; }, studioJoiningPrice: () => h.joining };
});
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: h.rpc, functions: { invoke: h.invoke } } }));

import i18n from '@/i18n/i18n';
import { PlatformPlanSection, showsPlatformPlan, type MyStudioSubscription } from '@/features/settings/components/PlatformPlanSection';

function renderIt() {
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PlatformPlanSection />
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

const EMPTY = {
  sub_status: 'trialing', trial_ends_at: null, card_last4: null, card_expiry: null, next_charge_on: null,
  last_payment_status: null, last_payment_agorot: null, billing_interval: null, setup_included: false,
  cancel_at_period_end: false, paid_through: null, monthly_amount_agorot: null, has_subscription: false,
};

beforeEach(async () => {
  h.devSite = true;
  h.forSale = true;
  h.joining = null;
  h.sub = { ...EMPTY };
  h.rpc.mockReset().mockImplementation(async (name: string) =>
    name === 'my_studio_subscription' ? { data: h.sub ? [h.sub] : [], error: null } : { data: null, error: null });
  h.invoke.mockReset().mockResolvedValue({ data: { ok: true, url: 'https://pay.example/PaymentGateway?orderUniqId=u1' }, error: null });
  h.assign.mockReset();
  Object.defineProperty(window, 'location', { value: { ...window.location, search: '', assign: h.assign }, writable: true });
  await i18n.changeLanguage('en');
});
afterEach(cleanup);

describe('who sees the plan section', () => {
  it('on the live site, only studios with a trial end or a plan (the studios OpalSwift set up keep what they have)', () => {
    expect(showsPlatformPlan({ ...EMPTY, trial_ends_at: '2027-01-01T00:00:00Z' } as MyStudioSubscription, false)).toBe(true);
    expect(showsPlatformPlan({ ...EMPTY, has_subscription: true } as MyStudioSubscription, false)).toBe(true);
    expect(showsPlatformPlan(EMPTY as MyStudioSubscription, false)).toBe(false);
    expect(showsPlatformPlan(EMPTY as MyStudioSubscription, true)).toBe(true);
  });

  it('the plan-test switch never shows it to a studio with neither a trial end nor a plan', () => {
    expect(showsPlatformPlan(EMPTY as MyStudioSubscription, false, true)).toBe(false);
  });
});

describe('choosing a plan', () => {
  it('starts on Yearly: ₪199 a month, ₪2,388 billed once a year, set-up optional', async () => {
    renderIt();
    expect(await screen.findByRole('button', { name: 'Yearly' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: 'Your OpalSwift plan' })).toBeInTheDocument();
    expect(screen.getByText(/^What you pay OpalSwift/)).toBeInTheDocument();
    expect(screen.getByText(/199 a month/)).toBeInTheDocument();
    expect(screen.getByText(/2,388 billed once a year/)).toBeInTheDocument();
    expect(screen.getByLabelText(/390 once.*Not refunded after the session/)).not.toBeChecked();
    expect(screen.getByText('Renews every year until you cancel.')).toBeInTheDocument();
    expect(screen.getByText('If you cancel, the plan runs to the end of the paid year, with no refund for the rest.')).toBeInTheDocument();
  });

  it('Monthly: ₪229, an optional set-up with what you get and the refund rule', async () => {
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: 'Monthly' }));
    expect(screen.getByText(/229 a month/)).toBeInTheDocument();
    expect(screen.getByLabelText(/390 once.*Not refunded after the session/)).not.toBeChecked();
    expect(screen.getByText('Renews every month until you cancel.')).toBeInTheDocument();
  });

  it('pays exactly what was chosen', async () => {
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: 'Monthly' }));
    fireEvent.click(screen.getByRole('radio', { name: /390 once/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Pay ₪619(\.00)?$/ }));
    await waitFor(() => expect(h.assign).toHaveBeenCalledWith('https://pay.example/PaymentGateway?orderUniqId=u1'));
    expect(h.invoke).toHaveBeenCalledWith('platform-billing-card', { body: { interval: 'month', with_setup: true, help_parts: [] } });
  });

  it('help with one part: ₪149 a part, named after how clients work with you, paid with the plan', async () => {
    renderIt();
    expect(await screen.findByRole('radio', { name: 'No help for now' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: /^Help with one part: ₪149(\.00)? a part$/ }));
    expect(screen.getByText('A 30-minute video session where we do that part with you. Not refunded after the session.')).toBeInTheDocument();
    expect(screen.getByText("You'll never pay more than ₪390 in total for this help.")).toBeInTheDocument();
    expect(screen.getByText(/Pick the parts you want/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /^Card payments/ }));
    expect(screen.getByRole('button', { name: /^Pay ₪2,537(\.00)?$/ })).toBeInTheDocument();
    expect(screen.queryByText(/Full set-up covers all three/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /^Moving data in/ }));
    expect(screen.getByText(/Two or more parts\? Full set-up covers all three for ₪390/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Pay ₪2,686(\.00)?$/ }));
    await waitFor(() => expect(h.invoke).toHaveBeenCalledWith('platform-billing-card', {
      body: { interval: 'year', with_setup: false, help_parts: ['cards', 'data'] },
    }));
  });

  it('says the plan starts when the free trial ends', async () => {
    h.sub = { ...EMPTY, trial_ends_at: new Date(Date.now() + 5 * 86_400_000).toISOString() };
    renderIt();
    expect(await screen.findByText(/^Free trial until/)).toBeInTheDocument();
    expect(screen.getByText(/^Paid today\. Your plan starts on .*renews every year until you cancel\.$/)).toBeInTheDocument();
  });

  it('explains when the period is already paid', async () => {
    h.invoke.mockResolvedValue({ data: { ok: false, code: 'already_paid' }, error: null });
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: /^Pay / }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already paid');
    expect(h.assign).not.toHaveBeenCalled();
  });
});

describe('after paying', () => {
  it('shows the plan, the card and the next payment, and can cancel', async () => {
    h.sub = { ...EMPTY, sub_status: 'active', card_last4: '4242', card_expiry: '12/30', next_charge_on: '2027-12-23', billing_interval: 'year', setup_included: true, has_subscription: true };
    renderIt();
    expect(await screen.findByText('Yearly plan')).toBeInTheDocument();
    expect(screen.getByText(/•••• 4242 12\/30/)).toBeInTheDocument();
    expect(screen.getByText(/^Next payment: .* on 23 Dec/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel plan' }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('set_my_plan_cancelled', { p_cancel: true }));
  });

  it('a cancelled plan says when it ends, and can be kept', async () => {
    // Still to come whatever today is: a plan that has already ended says something else.
    h.sub = { ...EMPTY, card_last4: '4242', next_charge_on: addStudioDays(studioDate(), 20), billing_interval: 'month', cancel_at_period_end: true, has_subscription: true };
    renderIt();
    expect(await screen.findByText(/^Cancelled\. Your plan runs until .* and won't renew\. 90 days after that, we close the studio and delete it/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep my plan' }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('set_my_plan_cancelled', { p_cancel: false }));
  });
});

describe('changing the plan', () => {
  const PAID = { ...EMPTY, sub_status: 'active', card_last4: '4242', card_expiry: '12/30', next_charge_on: '2027-01-23', billing_interval: 'month', has_subscription: true };

  it('Monthly: offers Yearly from the next payment, and can go back', async () => {
    h.sub = { ...PAID };
    renderIt();
    expect(await screen.findByText(/^Switch to yearly: .*2,388 once a year, from your next payment on 23 Jan/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Switch to yearly' }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('set_my_plan_interval', { p_interval: 'year' }));
    cleanup();
    h.sub = { ...PAID, pending_interval: 'year' };
    renderIt();
    expect(await screen.findByText(/^Switching to yearly from your next payment/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep monthly' }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('set_my_plan_interval', { p_interval: 'month' }));
  });

  it('Change card says it is a ₪1 check, refunded straight away', async () => {
    h.sub = { ...PAID };
    renderIt();
    expect(await screen.findByText(/charge the new card ₪1 to check it and refund it straight away\. Your current card stays in use/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change card' }));
    await waitFor(() => expect(h.invoke).toHaveBeenCalledWith('platform-billing-card', { body: { action: 'change_card' } }));
    await waitFor(() => expect(h.assign).toHaveBeenCalled());
  });
});

describe('adding set-up later', () => {
  const PAID = { ...EMPTY, sub_status: 'active', card_last4: '4242', card_expiry: '12/30', next_charge_on: '2027-01-23', billing_interval: 'month', has_subscription: true };

  it('a paid plan without set-up can add it on the saved card; with set-up the button is gone', async () => {
    h.sub = { ...PAID };
    h.invoke.mockResolvedValue({ data: { ok: true, status: 'paid' }, error: null });
    renderIt();
    const button = await screen.findByRole('button', { name: /^Add set-up and pay ₪390(\.00)? with card •••• 4242$/ });
    expect(screen.getByText(/1-hour live session where we import your client list together/)).toBeInTheDocument();
    fireEvent.click(button);
    await waitFor(() => expect(h.invoke).toHaveBeenCalledWith('platform-billing-card', { body: { action: 'buy_setup' } }));
    cleanup();
    h.sub = { ...PAID, setup_included: true };
    renderIt();
    expect(await screen.findByText(/Set-up included/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add set-up/ })).not.toBeInTheDocument();
  });

  it('help parts can be added later too, only the ones not yet paid for', async () => {
    h.sub = { ...PAID, help_parts: ['cards'], help_paid_agorot: 14_900 };
    h.invoke.mockResolvedValue({ data: { ok: true, status: 'paid' }, error: null });
    renderIt();
    expect(await screen.findByText(/^Help booked: Card payments\./)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /^Card payments/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Pay ₪/ })).not.toBeInTheDocument();
    // The refund rule is shown before paying here too.
    expect(screen.getByText('A 30-minute video session where we do that part with you. Not refunded after the session.')).toBeInTheDocument();
    expect(screen.getByText("You'll never pay more than ₪390 in total for this help.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /^What you offer and prices/ }));
    expect(screen.getByText(/Full set-up covers all three: ₪241(\.00)? more\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Pay ₪149(\.00)? with card •••• 4242$/ }));
    await waitFor(() => expect(h.invoke).toHaveBeenCalledWith('platform-billing-card', { body: { action: 'buy_help', help_parts: ['offer'] } }));
  });

  it('with full set-up there is no help to add', async () => {
    h.sub = { ...PAID, setup_included: true };
    renderIt();
    expect(await screen.findByText(/Set-up included/)).toBeInTheDocument();
    expect(screen.queryByText(/Help with one part/)).not.toBeInTheDocument();
  });

  it('a refused card says nothing was charged', async () => {
    h.sub = { ...PAID };
    h.invoke.mockResolvedValue({ data: { ok: false, code: 'declined' }, error: null });
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: /Add set-up/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The card was declined. Nothing was charged.');
  });
});

describe('set-up off sale (owner, 23 Dec 2026: the offer is only an email, not on the site)', () => {
  it('choosing a plan offers no set-up or help, and pays the plan alone', async () => {
    h.forSale = false;
    renderIt();
    expect(await screen.findByRole('button', { name: /Pay/ })).toBeTruthy();
    expect(screen.queryByText(/set-up/i)).toBeNull();
    expect(screen.queryByText(/one part/i)).toBeNull();
  });

  it('a paid plan has nothing to add later', async () => {
    h.forSale = false;
    h.sub = {
      ...EMPTY, sub_status: 'active', has_subscription: true, card_last4: '4242', card_expiry: '12/29',
      billing_interval: 'month', next_charge_on: '2027-02-01', last_payment_status: 'succeeded',
    };
    renderIt();
    expect(await screen.findByText(/4242/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Add set-up/i })).toBeNull();
    expect(screen.queryByText(/one part/i)).toBeNull();
  });
});

describe('the January launch offer (owner, approved for launch 31 Dec 2026)', () => {
  it('shows founding annual on Yearly, the monthly launch offer on Monthly, and pays the chosen plan', async () => {
    h.joining = { lastDay: '2099-01-31', monthlyAgorot: 14_900 };
    renderIt();
    expect(await screen.findByText('Founding annual')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Yearly' })).toBeTruthy();
    expect(screen.getByText('₪149 a month')).toBeTruthy();
    expect(screen.getByText('₪1,788 for the first year')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Monthly' }));
    expect(screen.getByText('January launch offer')).toBeTruthy();
    expect(screen.getByText('Normal price: ₪229 a month')).toBeTruthy();
    expect(screen.getByText('for your first 3 months')).toBeTruthy();
    expect(screen.getByText('Final price, nothing added')).toBeTruthy();
    expect(screen.getByText('After your 3 months: the normal price. We email you before it changes.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Pay ₪149/ }));
    await waitFor(() => expect(h.invoke).toHaveBeenCalledWith('platform-billing-card', expect.objectContaining({ body: expect.objectContaining({ interval: 'month' }) })));
  });

  it('a paid plan on a joining price says until when, and offers no switch to Yearly', async () => {
    h.sub = {
      ...EMPTY, card_last4: '4242', card_expiry: '12/30', billing_interval: 'month', has_subscription: true,
      next_charge_on: '2099-02-01', monthly_amount_agorot: 14_900, joining_price_until: '2099-04-01',
    };
    renderIt();
    expect(await screen.findByText(/Launch offer until/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Switch to yearly/i })).toBeNull();
  });
});
