// @vitest-environment jsdom
/**
 * Card payments in onboarding (owner, 23 Dec 2026): Settings → Payments → Card payments, the
 * Home card, and the ready-written WhatsApp message to UPay.
 * Run: pnpm -C apps/web test card-payments.test.tsx
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { upayStatusMessage, upayWhatsAppUrl, UPAY_CONTACT, cardOnboardingShown } from '@shared/cardOnboarding';

const h = vi.hoisted(() => ({
  row: { card_payments_state: null as string | null, takbull_account_opened_at: null as string | null, payment_provider: 'offline' },
  rpc: vi.fn(),
  invoke: vi.fn(),
  devSite: true,
  testFeature: true,
}));

vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't-1', subdomain: 'harbour' }) }));
// The platform owner's test switch: card accounts open only with it until card onboarding is live.
vi.mock('@/hooks/useFeatureGate', () => ({ useFeatureGate: () => ({ hasFeature: () => h.testFeature }) }));
vi.mock('@/lib/devStudioPicker', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/devStudioPicker')>()),
  isDevSite: () => h.devSite,
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: h.rpc,
    functions: { invoke: h.invoke },
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: h.row, error: null }) }) }) }),
  },
}));

import i18n from '@/i18n/i18n';
import { CardPaymentsSettingsCard } from '@/features/card-payments/CardPaymentsSettingsCard';
import { CardPaymentsHomeCard } from '@/features/card-payments/CardPaymentsHomeCard';
import { PoweredByTakbull } from '@/features/card-payments/PoweredByTakbull';

const PREFILL = {
  opened: false, openedAt: null, businessName: 'Harbour Yoga', businessNumber: '512345678', businessStatus: 'osek_murshe',
  businessType: 1, businessEmail: 'hello@harbour.test', phone: '050-555-0123', street: '', city: '', ownerFirstName: '', ownerLastName: '',
};

function renderWith(ui: React.ReactElement) {
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  h.devSite = true;
  h.testFeature = true;
  h.row = { card_payments_state: null, takbull_account_opened_at: null, payment_provider: 'offline' };
  h.rpc.mockReset();
  h.rpc.mockResolvedValue({ data: null, error: null });
  h.invoke.mockReset();
  h.invoke.mockResolvedValue({ data: { ok: true, prefill: PREFILL }, error: null });
  window.localStorage.clear();
});

describe('UPay WhatsApp message', () => {
  const he = { greeting: 'שלום,', ask: 'מה מצב הבקשה?', businessName: 'שם העסק', businessNumber: 'מספר עסק', phone: 'טלפון', email: 'מייל', thanks: 'תודה!' };
  const en = { greeting: 'Hello,', ask: 'Status?', businessName: 'Business name', businessNumber: 'Business number', phone: 'Phone', email: 'Email', thanks: 'Thanks!' };

  it('Hebrew first, English underneath; a missing detail leaves its line out', () => {
    const text = upayStatusMessage({ businessName: 'Harbour Yoga', businessNumber: '', phone: '050-555-0123', email: null }, he, en);
    expect(text).toBe(
      'שלום,\nמה מצב הבקשה?\nשם העסק: Harbour Yoga\nטלפון: 050-555-0123\nתודה!\n\nHello,\nStatus?\nBusiness name: Harbour Yoga\nPhone: 050-555-0123\nThanks!',
    );
  });

  it('opens WhatsApp to the number on UPay\'s website, with the message filled in', () => {
    expect(UPAY_CONTACT.whatsappInternational).toBe(`972${UPAY_CONTACT.whatsapp.replace(/^0|-/g, '')}`);
    expect(upayWhatsAppUrl('a b\nc')).toBe('https://wa.me/972559763169?text=a%20b%0Ac');
  });

  it('shows on the dev website only until it is confirmed for live', () => {
    expect(cardOnboardingShown(true)).toBe(true);
    expect(cardOnboardingShown(false)).toBe(false);
    expect(cardOnboardingShown(false, true)).toBe(true);
  });
});

describe('Settings → Payments → Card payments', () => {
  it('not set up: a status line (not a tick) and one action', async () => {
    renderWith(<CardPaymentsSettingsCard />);
    expect(await screen.findByText('Not set up yet')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add card payments' }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('set_card_payments_state', { p_tenant_id: 't-1', p_state: 'wanted' }));
  });

  it('waiting for your details: the form, naming the provider only in "powered by", with "Not now"', async () => {
    h.row.card_payments_state = 'wanted';
    renderWith(<CardPaymentsSettingsCard />);
    expect(await screen.findByText('Waiting for your details')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Open my card account' })).toBeInTheDocument();
    expect(screen.getByText(/OpalSwift doesn't save them anywhere/)).toBeInTheDocument();
    // Takbull is named only in the "powered by" line (owner, 23 Dec 2026), shown with the card steps.
    expect(screen.getByText('Card payments and receipts powered by Takbull')).toBeInTheDocument();
    expect(document.body.textContent!.replace('Card payments and receipts powered by Takbull', '')).not.toMatch(/Takbull/);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('set_card_payments_state', { p_tenant_id: 't-1', p_state: null }));
  });

  it('before launch, a studio without the test switch sees a note instead of the form', async () => {
    h.row.card_payments_state = 'wanted';
    h.testFeature = false;
    renderWith(<CardPaymentsSettingsCard />);
    expect(await screen.findByText("Card payments aren't open for your studio yet.")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open my card account' })).toBeNull();
  });

  it('before launch, a studio without the test switch is not offered card payments', async () => {
    h.testFeature = false;
    const { container } = renderWith(<CardPaymentsSettingsCard />);
    await waitFor(() => expect(container.textContent).toBe(''));
  });

  it('the database lock flips together with CARD_ONBOARDING_LIVE', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const dir = path.resolve(__dirname, '../../../../supabase/migrations');
    const last = fs.readdirSync(dir).sort().filter((f) => /FUNCTION card_onboarding_live\(\)/.test(fs.readFileSync(path.join(dir, f), 'utf8'))).pop()!;
    const sql = fs.readFileSync(path.join(dir, last), 'utf8');
    const body = sql.slice(sql.lastIndexOf('CREATE OR REPLACE FUNCTION card_onboarding_live()'));
    const { CARD_ONBOARDING_LIVE } = await import('@shared/cardOnboarding');
    expect(body).toMatch(new RegExp(`\\$\\$ SELECT ${CARD_ONBOARDING_LIVE} \\$\\$`));
  });

  it('waiting for UPay: contacts, a WhatsApp link with our details only, and "UPay approved me"', async () => {
    h.row = { card_payments_state: 'waiting', takbull_account_opened_at: '2026-12-23T08:00:00Z', payment_provider: 'offline' };
    renderWith(<CardPaymentsSettingsCard />);
    expect(await screen.findByText('Waiting for UPay')).toBeInTheDocument();
    expect(screen.getByText('03-8008729')).toBeInTheDocument();
    expect(screen.getByText('055-9763169')).toBeInTheDocument();
    const link = await screen.findByRole('link', { name: 'Message UPay on WhatsApp' });
    await waitFor(() => expect(decodeURIComponent(link.getAttribute('href') ?? '')).toContain('512345678'));
    const href = decodeURIComponent(link.getAttribute('href') ?? '');
    expect(href).toMatch(/^https:\/\/wa\.me\/972559763169\?text=/);
    expect(href.indexOf('שלום')).toBeLessThan(href.indexOf('Hello'));
    expect(href).toContain('hello@harbour.test');
    fireEvent.click(screen.getByRole('button', { name: 'UPay approved me: turn on cards' }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('set_card_payments_state', { p_tenant_id: 't-1', p_state: 'on' }));
  });

  it('on: says clients can pay by card', async () => {
    h.row = { card_payments_state: 'on', takbull_account_opened_at: '2026-12-23T08:00:00Z', payment_provider: 'takbull' };
    renderWith(<CardPaymentsSettingsCard />);
    expect(await screen.findByText('On')).toBeInTheDocument();
    expect(screen.getByText('Clients can pay by card on your payment pages.')).toBeInTheDocument();
  });

  it('a receipts account already open without cards: nothing offered until adding cards later is confirmed', async () => {
    h.row = { card_payments_state: null, takbull_account_opened_at: '2026-12-01T08:00:00Z', payment_provider: 'takbull' };
    const { container } = renderWith(<CardPaymentsSettingsCard />);
    await waitFor(() => expect(h.invoke).not.toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });

  it('"Powered by Takbull" stays off the live website until the card steps go live there', () => {
    h.devSite = false;
    const { container } = renderWith(<PoweredByTakbull />);
    expect(container.textContent).toBe('');
  });

  it('live website: hidden until CARD_ONBOARDING_LIVE', async () => {
    h.devSite = false;
    const { container } = renderWith(<CardPaymentsSettingsCard />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });

  it('reads well in Hebrew', async () => {
    await i18n.changeLanguage('he');
    renderWith(<CardPaymentsSettingsCard />);
    expect(await screen.findByText('עדיין לא הופעל')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'הוספת תשלום באשראי' })).toBeInTheDocument();
  });
});

describe('Home card', () => {
  it('asked for cards: points to the details in Settings and can be closed', async () => {
    h.row.card_payments_state = 'wanted';
    renderWith(<CardPaymentsHomeCard />);
    const link = await screen.findByRole('link', { name: 'Fill in the details' });
    expect(link).toHaveAttribute('href', '/admin/settings/payments#card-payments');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('link', { name: 'Fill in the details' })).not.toBeInTheDocument();
  });

  it('waiting for UPay: the same next steps and contacts', async () => {
    h.row = { card_payments_state: 'waiting', takbull_account_opened_at: '2026-12-23T08:00:00Z', payment_provider: 'offline' };
    renderWith(<CardPaymentsHomeCard />);
    expect(await screen.findByText('Card payments: what happens next')).toBeInTheDocument();
    expect(screen.getByText(/UPay may phone you, probably in Hebrew/)).toBeInTheDocument();
  });

  it('nothing asked for, or already on: no card', async () => {
    h.row.card_payments_state = 'on';
    const { container } = renderWith(<CardPaymentsHomeCard />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });
});
