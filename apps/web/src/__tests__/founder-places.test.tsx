// @vitest-environment jsdom
/**
 * Founder places and the set-up call (owner, 28 and 29 Dec 2026): a code for one email gives its
 * price for 3 months, or for the whole first year at once, then the normal price, and a free set-up
 * call. What was paid for a set-up call comes off the first plan payment. What the plan page shows
 * is what "Pay" charges. Prices are the owner's data: the amounts here are made up.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';
import type { ReactNode } from 'react';
import { makeFakeSupabase } from '../test/fakeSupabase';

const h = vi.hoisted(() => ({
  sub: {} as Record<string, unknown>,
  offer: null as { monthly_agorot: number; free_call?: boolean } | null,
  claim: 'ok' as string,
  callPaid: 0,
  call: null as Record<string, unknown> | null,
  places: [] as Array<Record<string, unknown>>,
  founderOffer: null as Record<string, unknown> | null,
  choices: [] as Array<Record<string, unknown>>,
  addPlace: null as { message: string } | null,
  copied: [] as string[],
  rpc: vi.fn(),
  invoke: vi.fn(),
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1' }) }));
vi.mock('@/lib/devStudioPicker', async (original) => ({ ...(await original<object>()), isDevSite: () => true }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: h.rpc, functions: { invoke: h.invoke } } }));

import i18n from '@/i18n/i18n';
import { PlatformPlanSection } from '@/features/settings/components/PlatformPlanSection';
import { FounderPlaces, parseEmails } from '@/features/platform/components/FounderPlaces';
import { SetupCallSettings } from '@/features/platform/components/SetupCallSettings';
import { SetupCallCard } from '@/features/setup-guide/components/SetupCallCard';
import { TrialPriceNote } from '@/features/platform/components/TrialPriceNote';
import { forgetPrivateCode, rememberAccountPrivateCode, rememberedPrivateCode, rememberPrivateCode } from '@/features/self-serve/privateOfferCode';
import { buildFounderInvitation, founderLink } from '@shared/founderInvitation';
import { parsePrivateCode, PLAN_PRICE_AGOROT, savedPlanCharge, setupCallCreditAgorot, studioJoiningPrice } from '@shared/platformPlan';
import { processPlatformBillingIpn, startPlatformCardSetup } from '../../../../supabase/functions/_shared/payments/takbull/platform-billing';
import { trialEmail } from '../../../../supabase/functions/_shared/platform-trial-emails';
import { MockTakbullApi } from '../../../../supabase/functions/_shared/payments/takbull/mock';

// The soft step is not the public launch price here, so ₪149 never showing still proves no public price shows.
const OFFER = { monthly_agorot: 5_100, free_call: true, step_agorot: 13_900, step_months: 3 };
const TENANT = '00000000-0000-4000-8000-0000000000aa';
const NOW = new Date('2026-12-29T10:00:00Z');

const place = (over: Record<string, unknown> = {}) => ({
  id: 'c1', email: 'dana@example.test', code: 'FOUNDER-7K2M9Q', last_day: '2027-01-12', invited_at: null, running: true,
  studio: 'none', studio_name: null, call: 'none', call_at: null, free_call: true, ...over,
});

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
  window.localStorage.clear();
  h.offer = null;
  h.claim = 'ok';
  h.callPaid = 0;
  h.call = null;
  h.places = [];
  h.founderOffer = { monthly_agorot: 5_100, places: 4, used: 1, free_call: true };
  h.choices = [];
  h.addPlace = null;
  h.copied = [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => void h.copied.push(text) } });
  h.sub = {
    sub_status: 'trialing', trial_ends_at: '2027-01-10T10:00:00Z', card_last4: null, last_payment_status: null, had_plan_before: false,
    monthly_amount_agorot: null, joining_price_until: null, has_subscription: false, billing_interval: null,
  };
  h.rpc.mockReset().mockImplementation(async (name: string, args?: Record<string, unknown>) => {
    if (name === 'my_studio_subscription') return { data: [h.sub], error: null };
    if (name === 'my_private_offer' || name === 'private_offer_by_code') return { data: h.offer ? [h.offer] : [], error: null };
    if (name === 'claim_private_offer') {
      if (h.claim === 'ok') h.offer = OFFER;
      return { data: h.claim, error: null };
    }
    if (name === 'my_setup_call_credit') return { data: h.callPaid, error: null };
    if (name === 'my_setup_call') return { data: h.call ? [h.call] : [], error: null };
    if (name === 'platform_founder_offer') return { data: h.founderOffer ? [h.founderOffer] : [], error: null };
    if (name === 'platform_founder_places') return { data: h.places, error: null };
    if (name === 'platform_setup_call_choices') return { data: h.choices, error: null };
    if (name === 'add_platform_founder_place') {
      if (h.addPlace) return { data: null, error: h.addPlace };
      h.places = [place({ id: `id-${args?.p_email}`, email: args?.p_email, code: 'FOUNDER-AB12CD' }), ...h.places];
      return { data: `id-${args?.p_email}`, error: null };
    }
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
    expect(studioJoiningPrice({ ...s, privateMonthlyAgorot: 5_100 }, { live: true })).toMatchObject({ monthlyAgorot: 5_100, yearAgorot: 61_200 });
    expect(studioJoiningPrice({ ...s, privateMonthlyAgorot: 5_100, hadPlanBefore: true }, { live: true })?.monthlyAgorot).toBe(14_900);
    expect(studioJoiningPrice({ ...s, privateMonthlyAgorot: 16_000 }, { live: true })?.monthlyAgorot).toBe(14_900);
    // Still held when the studio pays after the last joining price has ended.
    expect(studioJoiningPrice({ ...s, today: '2027-05-01', trialEndsAt: null, privateMonthlyAgorot: 5_100 }, { live: true })?.monthlyAgorot).toBe(5_100);
  });
});

describe('sign-up page', () => {
  it('says the founder place is saved, with both prices, the free call and which email to use', async () => {
    h.offer = OFFER;
    rememberPrivateCode('?offer=FOUNDER-AB12');
    for (const [language, words] of [
      ['en', /Your founder place is saved.*₪51 a month for your first 3 months, then ₪139 a month for 3 months, then the normal price, ₪229 a month.*₪612 for your first year, then the normal ₪2,388 a year.*call is free.*email address/],
      ['he', /מקום המייסדים שלכם שמור.*51.*139.*229.*612.*2,388.*שיחת ההקמה בחינם.*כתובת המייל/],
    ] as const) {
      await i18n.changeLanguage(language);
      const { container, unmount } = show(<TrialPriceNote />);
      await waitFor(() => expect(container.textContent).toMatch(words));
      expect(container.textContent).not.toMatch(/₪149|₪1,788/);
      unmount();
    }
  });

  it('says so when the offer has ended, and shows the public price', async () => {
    rememberPrivateCode('?offer=STREET-AB12');
    const { container } = show(<TrialPriceNote />);
    await waitFor(() => expect(container.textContent).toMatch(/has ended.*₪149.*₪1,788/));
  });
});

describe('plan page', () => {
  it('shows the founder price by the month and for the first year, and pays what it shows', async () => {
    h.offer = OFFER;
    const { container } = show(<PlatformPlanSection />);
    expect(await screen.findByText('Founder price')).toBeInTheDocument();
    expect(container.textContent).toMatch(/₪51.*₪612.*₪2,388/);
    fireEvent.click(screen.getByRole('button', { name: 'Monthly' }));
    expect(container.textContent).toMatch(/₪51.*for your first 3 months.*Then ₪139 a month for 3 months, then the normal price, ₪229 a month/);
    expect(container.textContent).not.toMatch(/₪149|₪1,788/);
    fireEvent.click(screen.getByRole('button', { name: /^Pay ₪51(\.00)?$/ }));
    await waitFor(() => expect(h.invoke).toHaveBeenCalledWith('platform-billing-card', { body: { interval: 'month', with_setup: false, help_parts: [] } }));
  });

  it('takes off what was paid for the set-up call, and says so', async () => {
    h.callPaid = 4_900;
    show(<PlatformPlanSection />);
    fireEvent.click(await screen.findByRole('button', { name: 'Monthly' }));
    expect(screen.getByText(/₪49(\.00)? you paid for your set-up call comes off this payment/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Pay ₪100(\.00)?$/ })).toBeEnabled();
    await i18n.changeLanguage('he');
    expect(await screen.findByText(/49.*על שיחת ההקמה יורדים מהתשלום הזה/)).toBeInTheDocument();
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

  // founder-link-trial-studio (1 Jan 2027): a founder link opened by a studio already on its trial.
  it('a founder link opens the box with its code filled in and its whole price shown, then uses it', async () => {
    window.history.replaceState(null, '', '/admin/settings?tab=plan&offer=founder-ab12');
    h.rpc.mockImplementation(async (name: string) => {
      if (name === 'my_studio_subscription') return { data: [h.sub], error: null };
      if (name === 'private_offer_by_code') return { data: [OFFER], error: null };
      if (name === 'my_private_offer') return { data: h.offer ? [h.offer] : [], error: null };
      if (name === 'claim_private_offer') {
        h.offer = OFFER;
        return { data: 'ok', error: null };
      }
      return { data: 0, error: null };
    });
    const { container } = show(<PlatformPlanSection />);
    expect(await screen.findByLabelText('Your code')).toHaveValue('FOUNDER-AB12');
    await waitFor(() => expect(container.textContent).toMatch(/With this code: ₪51.*₪139 a month for 3 months.*₪229 a month.*₪612.*Your set-up call is free/));
    fireEvent.click(screen.getByRole('button', { name: 'Use code' }));
    expect(await screen.findByText('Founder price')).toBeInTheDocument();
    expect(h.rpc).toHaveBeenCalledWith('claim_private_offer', { p_code: 'FOUNDER-AB12' });
    expect(window.location.search).toBe('?tab=plan');
    expect(rememberedPrivateCode()).toBeNull();
    window.history.replaceState(null, '', '/');
  });

  it('a founder link whose offer has ended says so before anything is pressed', async () => {
    window.history.replaceState(null, '', '/admin/settings?tab=plan&offer=founder-ab12');
    show(<PlatformPlanSection />);
    expect(await screen.findByLabelText('Your code')).toHaveValue('FOUNDER-AB12');
    expect(await screen.findByText('This offer has ended.')).toBeInTheDocument();
    window.history.replaceState(null, '', '/');
  });

  it('a founder link for another email: the claim is refused in friendly words, and a second press asks again', async () => {
    window.history.replaceState(null, '', '/admin/settings?tab=plan&offer=founder-ab12');
    h.claim = 'other_email';
    show(<PlatformPlanSection />);
    fireEvent.click(await screen.findByRole('button', { name: 'Use code' }));
    expect(await screen.findByText(/given to another email address/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use code' }));
    await waitFor(() => expect(h.rpc.mock.calls.filter(([n]) => n === 'claim_private_offer')).toHaveLength(2));
    expect(rememberedPrivateCode()).toBe('FOUNDER-AB12');
    window.history.replaceState(null, '', '/');
  });

  it('says when a code belongs to another email', async () => {
    h.claim = 'other_email';
    show(<PlatformPlanSection />);
    fireEvent.click(await screen.findByRole('button', { name: 'I have a code' }));
    fireEvent.change(screen.getByLabelText('Your code'), { target: { value: 'founder-ab12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use code' }));
    expect(await screen.findByText(/given to another email address/)).toBeInTheDocument();
  });
});

describe('trial-ending email', () => {
  it('names the founder price for 3 months and for the year, not the public launch offer', () => {
    for (const language of ['en', 'he'] as const) {
      const { html } = trialEmail({
        stage: 'before', language, studioName: 'Lens Studio', trialEndsAt: '2027-01-10T10:00:00Z', planUrl: 'https://x',
        price: { ownOverride: null, joining: { lastDay: '2026-12-29', monthlyAgorot: 5_100, yearAgorot: 61_200 }, offer: OFFER },
      });
      expect(html).toMatch(/51[^\d].*3.*229.*612/);
      // founder-price-transparent: the soft step, then the normal monthly and yearly prices.
      expect(html).toMatch(/139.*229.*612.*2,388/);
      expect(html).not.toMatch(/149|1,788/);
    }
  });
});

describe('what is charged', () => {
  function seed(offer: typeof OFFER | null, callPaid = 0) {
    const fake = makeFakeSupabase({
      tenants: [{ id: TENANT, name: 'Lens Studio', contact_email: 's@example.test', language_default: 'en', trial_ends_at: '2027-01-10T10:00:00Z', legal_profile: {} }],
      platform_payments: [],
      studio_subscriptions: [{ tenant_id: TENANT, monthly_amount_agorot: null, joining_price_until: null }],
    });
    const answers: Record<string, unknown> = {
      private_offer_for_studio: offer ? [offer] : [],
      setup_call_credit_for: callPaid ? [{ payment_id: 'call-pay', amount_agorot: callPaid }] : [],
    };
    const client = { ...fake.client, rpc: async (name: string) => ({ data: answers[name] ?? null, error: null }) };
    return { db: fake.db, client };
  }
  const start = (client: unknown, api: MockTakbullApi, interval: 'month' | 'year') =>
    startPlatformCardSetup(client as never, { tenantId: TENANT, returnBaseUrl: 'https://x', now: NOW, interval }, { api });
  async function pay(client: unknown, api: MockTakbullApi, row: Record<string, unknown>) {
    const uniqId = row.takbull_order_ref as string;
    const paid = await processPlatformBillingIpn(client as never, {
      uniqId, orderReference: `pb_${row.id}`, statusCode: 0, statusDescription: 'OK', action: null,
      transactionInternalNumber: api.transactionNumberFor(uniqId) as string,
    }, { api, now: () => NOW });
    expect(paid.status).toBe('succeeded');
  }

  it('the founder price: a month for 3 payments, and the 4th is the normal price', async () => {
    const { db, client } = seed(OFFER);
    const api = new MockTakbullApi();
    await start(client, api, 'month');
    const row = db.tables.platform_payments[0];
    expect(row).toMatchObject({ amount_agorot: 5_100, setup_agorot: 0, setup_call_agorot: 0, joining_price_agorot: 5_100, private_offer: true, billing_interval: 'month' });
    await pay(client, api, row);
    const sub = db.tables.studio_subscriptions[0];
    expect(sub).toMatchObject({ monthly_amount_agorot: 5_100, joining_price_until: '2027-04-10' });
    const saved = { billingInterval: 'month' as const, monthlyAmountAgorot: sub.monthly_amount_agorot as number, joiningPriceUntil: sub.joining_price_until as string };
    expect(savedPlanCharge(saved, '2027-03-10').overrideAgorot).toBe(5_100);
    expect(savedPlanCharge(saved, '2027-04-10')).toMatchObject({ overrideAgorot: null, joiningEnded: true });
    expect(PLAN_PRICE_AGOROT.month).toBeGreaterThan(5_100);
  });

  it('or the whole first year at once, then the normal yearly price', async () => {
    const { db, client } = seed(OFFER);
    const api = new MockTakbullApi();
    await start(client, api, 'year');
    const row = db.tables.platform_payments[0];
    expect(row).toMatchObject({ amount_agorot: 61_200, joining_price_agorot: 61_200, private_offer: true, billing_interval: 'year' });
    await pay(client, api, row);
    expect(db.tables.studio_subscriptions[0]).toMatchObject({ monthly_amount_agorot: 61_200, joining_price_until: '2028-01-10' });
  });

  it('the set-up call paid for comes off, said on the receipt line, and the next payments are whole', async () => {
    const { db, client } = seed(null, 4_900);
    const api = new MockTakbullApi();
    await start(client, api, 'month');
    const row = db.tables.platform_payments[0];
    expect(row).toMatchObject({ amount_agorot: 10_000, setup_call_agorot: 4_900, setup_call_payment_id: 'call-pay', joining_price_agorot: 14_900, private_offer: false });
    const lines = api.orders.get(row.takbull_order_ref as string)?.Products ?? [];
    expect(lines.map((p) => [p.ProductName, p.Price])).toEqual([[expect.stringMatching(/פחות .*49.* ששילמתם על שיחת ההקמה$/), 100]]);
    await pay(client, api, row);
    expect(db.tables.studio_subscriptions[0]).toMatchObject({ monthly_amount_agorot: 14_900 });
  });

  it('never takes the first payment to nothing', () => {
    expect(setupCallCreditAgorot(5_100, 4_900)).toBe(4_600);
    expect(setupCallCreditAgorot(100, 4_900)).toBe(0);
    expect(setupCallCreditAgorot(14_900, null)).toBe(0);
  });
});

describe('the set-up call in the set-up steps', () => {
  const CALL = { offering_id: 'off-1', subdomain: 'hq', price_minor: 4_900, currency: 'ILS', duration_mins: 20, free_code: null, email: 'dana@example.test', comes_off_plan: true };

  it('is offered with its price, and opens the booking page with the email filled in', async () => {
    h.call = CALL;
    show(<SetupCallCard />);
    expect(await screen.findByText('Want to do it together?')).toBeInTheDocument();
    expect(screen.getByText(/20-minute video call.*₪49(\.00)?, taken off your first plan payment/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pick a time' })).toHaveAttribute('href', expect.stringMatching(/\/\/hq\..*\/book\/off-1#email=dana%40example\.test$/));
  });

  it('is free for a founder, with the code in the link', async () => {
    h.call = { ...CALL, free_code: 'FOUNDER-AB12CD' };
    await i18n.changeLanguage('he');
    show(<SetupCallCard />);
    expect(await screen.findByText('שיחת ההקמה שלכם, 20 דקות, בחינם')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'בחירת שעה' })).toHaveAttribute('href', expect.stringMatching(/#email=dana%40example\.test&code=FOUNDER-AB12CD$/));
  });

  it('promises nothing off for a studio that already has a plan, and is not there with no call to book', async () => {
    h.call = { ...CALL, comes_off_plan: false };
    const { container, unmount } = show(<SetupCallCard />);
    await screen.findByText('Want to do it together?');
    expect(container.textContent).not.toMatch(/first plan payment/);
    unmount();
    h.call = null;
    const empty = show(<SetupCallCard />);
    await waitFor(() => expect(h.rpc).toHaveBeenLastCalledWith('my_setup_call'));
    expect(empty.container.textContent).toBe('');
  });
});

describe('Platform → Billing', () => {
  it('the link in HQ\'s new-studio email opens Founder places with that studio\'s email filled in', async () => {
    window.history.replaceState(null, '', '/platform/billing?founder_email=new%40example.test');
    show(<FounderPlaces />);
    expect(await screen.findByLabelText('Email addresses, one on each line')).toHaveValue('new@example.test');
    window.history.replaceState(null, '', '/');
  });

  it('reads addresses however they are typed, and says which one is wrong', () => {
    expect(parseEmails(' Dana@Example.test, tal@example.test\ndana@example.test ')).toEqual({ emails: ['dana@example.test', 'tal@example.test'], bad: null });
    expect(parseEmails('dana@example.test\nnot-an-email').bad).toBe('not-an-email');
  });

  it('gives each address a place, emails those who agreed, and says who to write to yourself', async () => {
    h.invoke.mockResolvedValue({ data: { ok: true, results: { 'id-dana@example.test': 'sent', 'id-tal@example.test': 'no_consent' } }, error: null });
    show(<FounderPlaces />);
    expect(await screen.findByText(/4 places · 1 used · ₪51(\.00)? a month for 3 months, or ₪612(\.00)? for the first year · free set-up call/)).toBeInTheDocument();
    expect(screen.getByLabelText('Last day to use the code')).toHaveValue('2027-01-12');
    fireEvent.change(screen.getByLabelText('Email addresses, one on each line'), { target: { value: 'dana@example.test\ntal@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send invitations' }));
    expect(await screen.findByText(/1 invitation sent\. 1 person hasn't agreed/)).toBeInTheDocument();
    expect(h.rpc).toHaveBeenCalledWith('add_platform_founder_place', { p_email: 'dana@example.test', p_code: expect.stringMatching(/^FOUNDER-[A-Z2-9]{6}$/), p_last_day: '2027-01-12' });
    expect(h.invoke).toHaveBeenCalledWith('run-platform-billing', { body: { action: 'invite_founders', place_ids: ['id-dana@example.test', 'id-tal@example.test'] } });
    expect(screen.getByLabelText('Email addresses, one on each line')).toHaveValue('');
  });

  it('keeps the addresses and the price that were typed until they are used', async () => {
    const first = show(<FounderPlaces />);
    fireEvent.change(await screen.findByLabelText('Email addresses, one on each line'), { target: { value: 'dana@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.change(screen.getByLabelText('Number of places'), { target: { value: '7' } });
    first.unmount();
    show(<FounderPlaces />);
    await waitFor(() => expect(screen.getByLabelText('Email addresses, one on each line')).toHaveValue('dana@example.test'));
    expect(screen.getByLabelText('Number of places')).toHaveValue(7);
    expect(screen.getAllByRole('button', { name: 'Start again' })).toHaveLength(2);
  });

  it('copies the link instead, and keeps the addresses when a place is refused', async () => {
    show(<FounderPlaces />);
    const box = await screen.findByLabelText('Email addresses, one on each line');
    fireEvent.change(box, { target: { value: 'dana@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Copy a link instead' }));
    await waitFor(() => expect(h.copied).toEqual([founderLink(window.location.origin, 'FOUNDER-AB12CD')]));
    expect(h.invoke).not.toHaveBeenCalled();
    h.addPlace = { message: 'founder_no_places' };
    fireEvent.change(box, { target: { value: 'gal@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send invitations' }));
    expect(await screen.findByText(/Every place is in use/)).toBeInTheDocument();
    expect(box).toHaveValue('gal@example.test');
  });

  it('shows where each place stands, and ends one only after asking', async () => {
    h.places = [
      place(),
      place({ id: 'c2', email: 'noa@example.test', invited_at: '2026-12-29T10:00:00Z', studio: 'paying', studio_name: 'Noa Art', call: 'booked', call_at: '2027-01-04T08:30:00Z' }),
      place({ id: 'c3', email: 'gal@example.test', running: false }),
    ];
    show(<FounderPlaces />);
    expect(await screen.findByText('Not sent')).toBeInTheDocument();
    expect(screen.getByText('Paying')).toBeInTheDocument();
    expect(screen.getByText(/Mon.*4 Jan.*10:30/)).toBeInTheDocument();
    expect(screen.getByText('Place is free again')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'End it' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'End it' }));
    expect(h.rpc).not.toHaveBeenCalledWith('end_platform_founder_place', expect.anything());
    fireEvent.click(screen.getByRole('button', { name: 'End it' }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('end_platform_founder_place', { p_id: 'c1' }));
  });

  it('starts with the price and places, saved in agorot', async () => {
    h.founderOffer = null;
    show(<FounderPlaces />);
    fireEvent.change(await screen.findByLabelText('Price a month (₪)'), { target: { value: '52' } });
    fireEvent.change(screen.getByLabelText('Number of places'), { target: { value: '5' } });
    expect(screen.queryByLabelText('Email addresses, one on each line')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save price and places' }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('save_platform_founder_offer', { p_monthly_agorot: 5_200, p_places: 5 }));
  });

  // Founder free-until (owner, 1 Jan 2027): a day the owner sets, copied by each place, never fixed in code.
  it('saves a free-until day with the price and places, and says it in the summary', async () => {
    show(<FounderPlaces />);
    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    fireEvent.change(screen.getByLabelText('Free until (optional)'), { target: { value: '2027-01-31' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save price and places' }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('save_platform_founder_free_until', { p_day: '2027-01-31' }));
    h.founderOffer = { ...h.founderOffer, free_until: '2027-01-31' };
    cleanup();
    show(<FounderPlaces />);
    expect(await screen.findByText(/Free until 31 Jan(uary)? 2027\./)).toBeInTheDocument();
  });

  it('refuses a free-until day that is today or past, and saves nothing', async () => {
    show(<FounderPlaces />);
    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    fireEvent.change(screen.getByLabelText('Free until (optional)'), { target: { value: '2026-12-29' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a day after today.');
    expect(screen.getByRole('button', { name: 'Save price and places' })).toBeDisabled();
  });

  it('each place shows its own day; Change and Clear save it, and a failure says so', async () => {
    h.places = [place({ free_until: '2027-01-31' })];
    show(<FounderPlaces />);
    expect(await screen.findByText(/^31 Jan(uary)? 2027$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('set_founder_place_free_until', { p_id: 'c1', p_day: null }));
    const changes = screen.getAllByRole('button', { name: 'Change' });
    fireEvent.click(changes[changes.length - 1]);
    fireEvent.change(screen.getByLabelText('Free until'), { target: { value: '2027-02-14' } });
    h.rpc.mockImplementationOnce(async () => ({ data: null, error: { message: 'boom' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/wasn't saved/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('set_founder_place_free_until', { p_id: 'c1', p_day: '2027-02-14' }));
  });

  it('a saved day that has passed is not brought back, so it never blocks saving the price', async () => {
    h.founderOffer = { ...h.founderOffer, free_until: '2026-12-20' };
    show(<FounderPlaces />);
    expect(await screen.findByRole('button', { name: 'Change' })).toBeInTheDocument();
    expect(screen.queryByText(/Free until 20 Dec/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByLabelText('Free until (optional)')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Save price and places' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Save price and places' }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('save_platform_founder_offer', expect.anything()));
  });

  it('a used place shows the day its studio is really free until, also after Clear', async () => {
    h.places = [place({ studio: 'open', studio_name: 'Studio', free_until: null, studio_free_until: '2027-02-14' })];
    show(<FounderPlaces />);
    expect(await screen.findByText(/^14 Feb(ruary)? 2027$/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    expect(screen.getByText("A studio's free time never gets shorter.")).toBeInTheDocument();
  });

  it('saves which HQ package is the set-up call as soon as it is picked', async () => {
    h.choices = [{ offering_id: 'off-1', name: 'Set-up call', booking_texts: { name: { he: 'שיחת הקמה' } }, price_minor: 4_900, currency: 'ILS', chosen: false }];
    await i18n.changeLanguage('he');
    show(<SetupCallSettings />);
    const select = await screen.findByLabelText('איזו חבילה ב־HQ היא שיחת ההקמה?');
    expect(screen.getByRole('option', { name: /שיחת הקמה · .*49/ })).toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'off-1' } });
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('save_platform_setup_call', { p_offering_id: 'off-1' }));
  });
});

describe('the invitation email', () => {
  it('is marked as an advertisement, in both languages, with the price, the code, the link and a way to stop', () => {
    const email = buildFounderInvitation({
      code: 'FOUNDER-7K2M9Q', monthlyAgorot: 5_100, step: { step_agorot: 13_900, step_months: 3 }, freeCall: true, lastDay: '2027-01-14',
      signUpUrl: founderLink('https://app.example.test/', 'FOUNDER-7K2M9Q'), senderDetails: 'OpalSwift, 1 Example St', unsubscribeUrl: 'https://hq.example.test/unsubscribe/x',
    });
    expect(email.subject).toMatch(/^פרסומת: Your founder place at OpalSwift \| מקום המייסדים שלכם/);
    for (const body of [email.html, email.text]) {
      expect(body).toMatch(/You have a founder place at OpalSwift/);
      expect(body).toMatch(/יש לכם מקום מייסדים ב־OpalSwift/);
      expect(body).toMatch(/₪51.*then ₪139 a month for 3 months, then the normal price, ₪229.*₪612.*then the normal ₪2,388 a year/);
      expect(body).toContain('FOUNDER-7K2M9Q');
      expect(body).toContain('https://app.example.test/create-studio?offer=FOUNDER-7K2M9Q');
      expect(body.split('https://hq.example.test/unsubscribe/x').length).toBeGreaterThan(2);
      expect(body).toContain('1 Example St');
    }
    expect(buildFounderInvitation({ code: 'FOUNDER-7K2M9Q', monthlyAgorot: 5_100, freeCall: false, lastDay: '2027-01-14', signUpUrl: 'https://x', senderDetails: 'OpalSwift', unsubscribeUrl: 'https://y' }).text).not.toMatch(/call|שיחת הקמה/);
  });

  it('says the place\'s free-until day in both languages, and nothing when it has none', () => {
    const base = { code: 'FOUNDER-7K2M9Q', monthlyAgorot: 5_100, freeCall: false, lastDay: '2027-01-14', signUpUrl: 'https://x', senderDetails: 'OpalSwift', unsubscribeUrl: 'https://y' };
    const text = buildFounderInvitation({ ...base, freeUntil: '2027-01-31' }).text;
    expect(text).toMatch(/Free until 31 Jan(uary)? 2027\./);
    expect(text).toMatch(/בחינם עד 31 ב?ינו(אר)?׳? 2027\./);
    expect(buildFounderInvitation(base).text).not.toMatch(/Free until|בחינם עד/);
  });
});
