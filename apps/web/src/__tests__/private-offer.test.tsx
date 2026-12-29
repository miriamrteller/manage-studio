// @vitest-environment jsdom
/**
 * Private offer codes (owner, 28 and 29 Dec 2026): a code gives its price for 3 months, or for the
 * first year paid at once, then the normal price, and an optional set-up call at its own price. What the plan page shows is what "Pay"
 * charges. Prices are the owner's data: the amounts here are made up.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';
import type { ReactNode } from 'react';
import { makeFakeSupabase } from '../test/fakeSupabase';

const h = vi.hoisted(() => ({
  sub: {} as Record<string, unknown>,
  offer: null as PrivateOffer | null,
  claim: 'ok' as string,
  codes: [] as Array<Record<string, unknown>>,
  rpc: vi.fn(),
  invoke: vi.fn(),
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1' }) }));
vi.mock('@/lib/devStudioPicker', () => ({ isDevSite: () => true }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: h.rpc, functions: { invoke: h.invoke } } }));

import i18n from '@/i18n/i18n';
import { PlatformPlanSection } from '@/features/settings/components/PlatformPlanSection';
import { PrivateOfferSettings } from '@/features/platform/components/PrivateOfferSettings';
import { TrialPriceNote } from '@/features/platform/components/TrialPriceNote';
import { forgetPrivateCode, rememberAccountPrivateCode, rememberedPrivateCode, rememberPrivateCode } from '@/features/self-serve/privateOfferCode';
import { newPrivateCode, parsePrivateCode, savedPlanCharge, studioJoiningPrice, type PrivateOffer } from '@shared/platformPlan';
import { processPlatformBillingIpn, startPlatformCardSetup } from '../../../../supabase/functions/_shared/payments/takbull/platform-billing';
import { trialEmail } from '../../../../supabase/functions/_shared/platform-trial-emails';
import { MockTakbullApi } from '../../../../supabase/functions/_shared/payments/takbull/mock';

const OFFER = { monthly_agorot: 5_100, yearly_agorot: 52_800, setup_agorot: 6_100 };
const MONTHLY_ONLY = { ...OFFER, yearly_agorot: null };
const TENANT = '00000000-0000-4000-8000-0000000000aa';
const NOW = new Date('2026-12-29T10:00:00Z');

const show = (ui: ReactNode) =>
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
    </I18nextProvider>,
  );

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.stubGlobal('Deno', { env: { get: () => 'https://db.example.test' } });
  forgetPrivateCode();
  h.offer = null;
  h.claim = 'ok';
  h.codes = [];
  h.sub = {
    sub_status: 'trialing', trial_ends_at: '2027-01-10T10:00:00Z', card_last4: null, last_payment_status: null, had_plan_before: false,
    monthly_amount_agorot: null, joining_price_until: null, has_subscription: false, billing_interval: null,
  };
  h.rpc.mockReset().mockImplementation(async (name: string) => {
    if (name === 'my_studio_subscription') return { data: [h.sub], error: null };
    if (name === 'my_private_offer' || name === 'private_offer_by_code') return { data: h.offer ? [h.offer] : [], error: null };
    if (name === 'claim_private_offer') {
      if (h.claim === 'ok') h.offer = OFFER;
      return { data: h.claim, error: null };
    }
    if (name === 'platform_private_offer_status') return { data: [{ ...OFFER, places: 4, last_day: '2027-01-05', taken: 1 }], error: null };
    if (name === 'platform_private_code_list') return { data: h.codes, error: null };
    return { data: null, error: null };
  });
  h.invoke.mockReset().mockResolvedValue({ data: { ok: true, url: '#pay' }, error: null });
  await i18n.changeLanguage('en');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the code', () => {
  it('is read however it is typed, and refused when it can’t be one', () => {
    expect(parsePrivateCode(' shchuna-ab12 ')).toBe('SHCHUNA-AB12');
    for (const bad of ['', 'ab', 'a b c d e f', '<script>', 'קוד-סודי', null]) expect(parsePrivateCode(bad)).toBeNull();
  });

  it('a new one is always valid, also for a group named in Hebrew', () => {
    expect(newPrivateCode('My street 7', () => 0.5)).toMatch(/^MYSTREET7-[A-Z0-9]{4}$/);
    expect(parsePrivateCode(newPrivateCode('קבוצת השכונה', () => 0.999))).toMatch(/^OFFER-/);
  });

  it('is remembered from the link through the email step, or taken from the account on another device', () => {
    rememberPrivateCode('?offer=street-ab12');
    expect(rememberedPrivateCode()).toBe('STREET-AB12');
    rememberAccountPrivateCode({ private_offer_code: 'OTHER-AB12' });
    expect(rememberedPrivateCode()).toBe('STREET-AB12');
    forgetPrivateCode();
    rememberAccountPrivateCode({ private_offer_code: 'OTHER-AB12' });
    expect(rememberedPrivateCode()).toBe('OTHER-AB12');
  });
});

describe('the price', () => {
  const s = { today: '2026-12-29', trialEndsAt: '2027-01-10T10:00:00Z', hadPlanBefore: false, monthlyAmountAgorot: null, joiningPriceUntil: null };
  it('beats the joining price, for a first plan only, and never raises it', () => {
    expect(studioJoiningPrice({ ...s, privateMonthlyAgorot: 5_100 }, { live: true })?.monthlyAgorot).toBe(5_100);
    expect(studioJoiningPrice({ ...s, privateMonthlyAgorot: 5_100, hadPlanBefore: true }, { live: true })?.monthlyAgorot).toBe(14_900);
    expect(studioJoiningPrice({ ...s, privateMonthlyAgorot: 16_000 }, { live: true })?.monthlyAgorot).toBe(14_900);
    // Still held when the studio pays after the last joining price has ended.
    expect(studioJoiningPrice({ ...s, today: '2027-05-01', trialEndsAt: null, privateMonthlyAgorot: 5_100 }, { live: true })?.monthlyAgorot).toBe(5_100);
  });
});

describe('sign-up page', () => {
  it('shows the code’s price instead of the public one', async () => {
    h.offer = OFFER;
    rememberPrivateCode('?offer=STREET-AB12');
    const { container } = show(<TrialPriceNote />);
    await waitFor(() => expect(container.textContent).toMatch(/₪51 a month for your first 3 months.*₪229.*₪528 once for the whole first year.*₪2,388.*₪61/));
    expect(container.textContent).not.toMatch(/₪149|₪1,788/);
  });

  it('says so when the offer has ended, and shows the public price', async () => {
    rememberPrivateCode('?offer=STREET-AB12');
    const { container } = show(<TrialPriceNote />);
    await waitFor(() => expect(container.textContent).toMatch(/has ended.*₪149.*₪1,788/));
  });
});

describe('plan page', () => {
  it('shows the founder price and pays with the set-up call only when ticked', async () => {
    h.offer = OFFER;
    show(<PlatformPlanSection />);
    expect(await screen.findByText('Founder price')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Monthly' }));
    expect(screen.getByRole('button', { name: /^Pay ₪51(\.00)?$/ })).toBeEnabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /₪61(\.00)? once/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Pay ₪112(\.00)?$/ }));
    await waitFor(() => expect(h.invoke).toHaveBeenCalledWith('platform-billing-card', { body: { interval: 'month', with_setup: true, help_parts: [] } }));
  });

  it('sells the first year paid at once, and never shows the public prices beside it', async () => {
    h.offer = OFFER;
    const { container } = show(<PlatformPlanSection />);
    await screen.findByText('Founder price');
    expect(container.textContent).toMatch(/₪44(\.00)? a month.*₪528(\.00)? for the first year.*Then ₪2,388/);
    fireEvent.click(screen.getByRole('button', { name: 'Monthly' }));
    expect(container.textContent).toMatch(/₪51(\.00)? a month.*for your first 3 months/);
    expect(container.textContent).not.toMatch(/₪149|₪1,788|January launch|Founding annual/);
    fireEvent.click(screen.getByRole('button', { name: 'Yearly' }));
    fireEvent.click(screen.getByRole('button', { name: /^Pay ₪528(\.00)?$/ }));
    await waitFor(() => expect(h.invoke).toHaveBeenCalledWith('platform-billing-card', { body: { interval: 'year', with_setup: false, help_parts: [] } }));
  });

  it('an offer with no yearly price is monthly only', async () => {
    h.offer = MONTHLY_ONLY;
    const { container } = show(<PlatformPlanSection />);
    await screen.findByText('Founder price');
    expect(container.textContent).toContain('for your first 3 months');
    expect(container.textContent).not.toMatch(/₪149|₪1,788/);
    expect(screen.queryByRole('button', { name: 'Yearly' })).toBeNull();
  });

  it('a studio without a code sees the public launch prices', async () => {
    const { container } = show(<PlatformPlanSection />);
    expect(await screen.findByRole('button', { name: 'I have a code' })).toBeInTheDocument();
    expect(container.textContent).toMatch(/₪149.*₪1,788/);
    fireEvent.click(screen.getByRole('button', { name: 'Monthly' }));
    expect(container.textContent).toMatch(/₪149.*for your first 3 months/);
    expect(container.textContent).not.toMatch(/₪99(?!\d)/);
  });

  it('takes a typed code, and explains one that doesn’t work', async () => {
    h.claim = 'ended';
    show(<PlatformPlanSection />);
    fireEvent.click(await screen.findByRole('button', { name: 'I have a code' }));
    fireEvent.change(screen.getByLabelText('Your code'), { target: { value: 'street-ab12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use code' }));
    expect(await screen.findByText('This offer has ended.')).toBeInTheDocument();
    h.claim = 'ok';
    fireEvent.click(screen.getByRole('button', { name: 'Use code' }));
    expect(await screen.findByText('Founder price')).toBeInTheDocument();
    expect(h.rpc).toHaveBeenCalledWith('claim_private_offer', { p_code: 'STREET-AB12' });
  });
});

describe('trial-ending email', () => {
  it('names the private prices, not the public launch offer', () => {
    for (const language of ['en', 'he'] as const) {
      const { html } = trialEmail({
        stage: 'before', language, studioName: 'Lens Studio', trialEndsAt: '2027-01-10T10:00:00Z', planUrl: 'https://x',
        price: { ownOverride: null, joiningAgorot: 5_100, offer: OFFER },
      });
      expect(html).toMatch(/51[^\d].*3.*229.*528.*2,388/);
      expect(html).not.toMatch(/149|1,788/);
      const monthly = trialEmail({
        stage: 'before', language, studioName: 'Lens Studio', trialEndsAt: '2027-01-10T10:00:00Z', planUrl: 'https://x',
        price: { ownOverride: null, joiningAgorot: 5_100, offer: MONTHLY_ONLY },
      }).html;
      expect(monthly).toMatch(/51[^\d].*3.*229/);
      expect(monthly).not.toMatch(/149|1,788|2,388/);
    }
  });
});

describe('what is charged', () => {
  function seed(offer: PrivateOffer | null) {
    const fake = makeFakeSupabase({
      tenants: [{ id: TENANT, name: 'Lens Studio', contact_email: 's@example.test', language_default: 'en', trial_ends_at: '2027-01-10T10:00:00Z', legal_profile: {} }],
      platform_payments: [],
      studio_subscriptions: [{ tenant_id: TENANT, monthly_amount_agorot: null, joining_price_until: null }],
    });
    const client = { ...fake.client, rpc: async (name: string) => ({ data: name === 'private_offer_for_studio' && offer ? [offer] : null, error: null }) };
    return { db: fake.db, client };
  }
  const start = (client: unknown, api: MockTakbullApi, extra = {}) =>
    startPlatformCardSetup(client as never, { tenantId: TENANT, returnBaseUrl: 'https://x', now: NOW, interval: 'year', ...extra }, { api });

  it('the private price and set-up call, each its own receipt line, monthly even if yearly is asked of a monthly-only offer', async () => {
    const { db, client } = seed(MONTHLY_ONLY);
    const api = new MockTakbullApi();
    expect((await start(client, api, { withPrivateSetup: true })).ok).toBe(true);
    const row = db.tables.platform_payments[0];
    expect(row).toMatchObject({ amount_agorot: 11_200, setup_agorot: 6_100, joining_price_agorot: 5_100, private_offer: true, billing_interval: 'month' });
    expect(api.orders.get(row.takbull_order_ref as string)?.Products?.map((p) => p.Price)).toEqual([51, 61]);
  });

  it('without a code, asking for the call adds nothing', async () => {
    const { db, client } = seed(null);
    await start(client, new MockTakbullApi(), { withPrivateSetup: true });
    expect(db.tables.platform_payments[0]).toMatchObject({ amount_agorot: 178_800, setup_agorot: 0, private_offer: false, billing_interval: 'year' });
  });

  async function pay(interval: 'month' | 'year') {
    const { db, client } = seed(OFFER);
    const api = new MockTakbullApi();
    await start(client, api, { interval });
    const row = db.tables.platform_payments[0];
    const uniqId = row.takbull_order_ref as string;
    const paid = await processPlatformBillingIpn(client as never, {
      uniqId, orderReference: `pb_${row.id}`, statusCode: 0, statusDescription: 'OK', action: null,
      transactionInternalNumber: api.transactionNumberFor(uniqId) as string,
    }, { api, now: () => NOW });
    expect(paid.status).toBe('succeeded');
    const sub = db.tables.studio_subscriptions[0];
    return { row, sub, saved: { billingInterval: interval, monthlyAmountAgorot: sub.monthly_amount_agorot as number, joiningPriceUntil: sub.joining_price_until as string } };
  }

  it('paid monthly, the price is kept for 3 payments and the 4th is the normal price', async () => {
    const { sub, saved } = await pay('month');
    expect(sub).toMatchObject({ monthly_amount_agorot: 5_100, joining_price_until: '2027-04-10' });
    expect(savedPlanCharge(saved, '2027-03-10').overrideAgorot).toBe(5_100);
    expect(savedPlanCharge(saved, '2027-04-10')).toEqual({ interval: 'month', overrideAgorot: null, joiningEnded: true });
  });

  it('paid for a year at once, it renews at the normal yearly price', async () => {
    const { row, sub, saved } = await pay('year');
    expect(row).toMatchObject({ amount_agorot: 52_800, joining_price_agorot: 52_800, private_offer: true, billing_interval: 'year' });
    expect(sub).toMatchObject({ monthly_amount_agorot: 52_800, joining_price_until: '2028-01-10' });
    expect(savedPlanCharge(saved, '2028-01-10')).toEqual({ interval: 'year', overrideAgorot: null, joiningEnded: true });
  });
});

describe('Platform → Billing', () => {
  it('lists each group’s link, and makes a code from the group’s name', async () => {
    h.codes = [{ id: 'c1', code: 'STREET-AB12', label: 'My street', active: true, joined: 2, paid: 1 }];
    show(<PrivateOfferSettings />);
    expect(await screen.findByText(/\/create-studio\?offer=STREET-AB12$/)).toBeInTheDocument();
    expect(screen.getByText('Joined: 2. Paid: 1.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Group name'), { target: { value: 'Shul' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create code and link' }));
    await waitFor(() =>
      expect(h.rpc).toHaveBeenCalledWith('add_platform_private_code', { p_code: expect.stringMatching(/^SHUL-[A-Z0-9]{4}$/), p_label: 'Shul' }));
  });

  it('saves the prices in agorot, with no set-up call when left empty', async () => {
    show(<PrivateOfferSettings />);
    fireEvent.change(await screen.findByLabelText(/^Set-up call/), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText(/^Price a month/), { target: { value: '52' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save offer' }));
    await waitFor(() =>
      expect(h.rpc).toHaveBeenCalledWith('save_platform_private_offer', { p_monthly_agorot: 5_200, p_yearly_agorot: 52_800, p_setup_agorot: null, p_places: 4, p_last_day: '2027-01-05' }));
  });
});
