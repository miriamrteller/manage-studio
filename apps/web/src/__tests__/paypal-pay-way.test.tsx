// @vitest-environment jsdom
/**
 * PayPal as a way to pay the studio directly (owner yes, 24 Dec 2026: "build it as drawn").
 * The studio pastes its own PayPal.Me link on Settings › Online payments. Clients open it with
 * the amount and currency already at the end (paypal.me/name/250ILS, as PayPal's help page
 * shows), pay, then send a screenshot, as for Bit. Nothing goes through OpalSwift. EN + HE.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  PAY_DIRECT_METHODS,
  PAY_WAYS_COLUMNS,
  PROOF_METHODS,
  payDirectFromSettings,
  payPalMeName,
  payPalMeUrl,
} from '@shared/paymentMethods';
import { RELEASES } from '@shared/releases';
import { PayWaysSetting } from '@/features/settings/components/PayWaysSetting';
import { PayDirectChoice } from '@/features/pay-direct/PayDirectChoice';
import type { PayDirectView } from '@/features/pay-direct/payDirectService';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } } }));

const state = vi.hoisted(() => ({
  released: true,
  saveWays: vi.fn(),
  ways: {} as Record<string, unknown>,
  view: null as unknown,
  proof: vi.fn(async (..._a: unknown[]) => undefined),
}));

vi.mock('@/features/whats-new/useEarlyFeatures', () => ({
  useIsReleased: () => (id: string) => id === 'paypal' && state.released,
}));
vi.mock('@/legal/useLegalDocument', () => ({ useTenantLegalProfile: () => ({ data: { profile: { phone: '' } } }) }));
vi.mock('@/features/jobs/hooks/usePhotoShop', async (orig) => ({
  ...(await orig<typeof import('@/features/jobs/hooks/usePhotoShop')>()),
  usePhotoShopEnabled: () => false,
}));
vi.mock('@/features/pay-direct/useStudioPayWays', () => ({
  useStudioPayWays: () => ({
    ways: {
      data: {
        accepts_bit: false, bit_phone: null, accepts_paypal: false, paypal_me: null, accepts_bank: false,
        bank_details: null, accepts_cash: false, cash_instructions: null, accepts_cheque: false,
        cheque_instructions: null, ...state.ways,
      },
      isLoading: false,
    },
    save: { mutateAsync: state.saveWays, isPending: false },
  }),
}));
vi.mock('@/features/pay-direct/payDirectService', async (orig) => {
  const real = await orig<typeof import('@/features/pay-direct/payDirectService')>();
  return {
    ...real,
    PayDirectService: {
      ...real.PayDirectService,
      get: async () => state.view,
      choose: async () => undefined,
      sendProof: (...a: unknown[]) => state.proof(...a),
    },
  };
});

describe('PayPal link rules (packages/shared)', () => {
  it('takes the PayPal.Me name from what studios paste, and refuses anything else', () => {
    expect(payPalMeName('paypal.me/MyStudio')).toBe('MyStudio');
    expect(payPalMeName('https://www.paypal.me/MyStudio/')).toBe('MyStudio');
    expect(payPalMeName('https://www.paypal.com/paypalme/my.studio')).toBe('my.studio');
    expect(payPalMeName('  my_studio-1 ')).toBe('my_studio-1');
    expect(payPalMeName('@mystudio')).toBe('mystudio');
    expect(payPalMeName('paypal.me')).toBeNull();
    expect(payPalMeName('https://evil.example/x')).toBeNull();
    expect(payPalMeName('name with spaces')).toBeNull();
    expect(payPalMeName('<script>')).toBeNull();
    expect(payPalMeName('')).toBeNull();
    expect(payPalMeName(null)).toBeNull();
  });

  it('puts the amount and currency at the end of the link, as PayPal shows (paypal.me/name/25AUD)', () => {
    expect(payPalMeUrl('MyStudio', 25000, 'ILS')).toBe('https://paypal.me/MyStudio/250ILS');
    expect(payPalMeUrl('MyStudio', 25050, 'ILS')).toBe('https://paypal.me/MyStudio/250.50ILS');
    expect(payPalMeUrl('MyStudio')).toBe('https://paypal.me/MyStudio');
    expect(payPalMeUrl('MyStudio', 0, 'ILS')).toBe('https://paypal.me/MyStudio');
  });

  it('is a pay-direct way that asks for a screenshot, read with the other ways', () => {
    expect(PAY_DIRECT_METHODS).toContain('paypal');
    expect(PROOF_METHODS).toContain('paypal');
    expect(PAY_WAYS_COLUMNS).toContain('accepts_paypal, paypal_me');
    expect(payDirectFromSettings({ accepts_paypal: true, paypal_me: 'MyStudio', accepts_cash: true })).toEqual({
      ways: [{ method: 'paypal', details: 'MyStudio' }, { method: 'cash', details: null }],
    });
    // Off, or no valid name: clients don't see PayPal.
    expect(payDirectFromSettings({ accepts_paypal: false, paypal_me: 'MyStudio' })).toBeNull();
    expect(payDirectFromSettings({ accepts_paypal: true, paypal_me: 'bad name' })).toBeNull();
  });

  it('is on the release list with notes in EN and HE', () => {
    expect(RELEASES.find((r) => r.id === 'paypal')).toBeTruthy();
    expect(en.whats_new.items.paypal.title).toBeTruthy();
    expect(he.whats_new.items.paypal.title).toBeTruthy();
  });
});

describe('Settings › Online payments: PayPal', () => {
  beforeEach(() => {
    setTenant('dance');
    setLanguage('en');
    state.released = true;
    state.ways = {};
    state.saveWays.mockReset();
  });

  const preview = () => within(screen.getByRole('region', { name: 'What your client sees' }));

  it('pasting a link shows it to clients, offers "Test my link", and saves the name alone', async () => {
    renderInApp(<PayWaysSetting />, { path: '/admin/settings' });
    fireEvent.click(screen.getByRole('switch', { name: 'PayPal' }));
    expect(screen.getByText('Add your PayPal.Me link so clients can see PayPal.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Your PayPal.Me link'), { target: { value: 'https://paypal.me/MyStudio' } });
    expect(preview().getByText('Pay by PayPal')).toBeTruthy();
    expect(preview().getByText('paypal.me/MyStudio')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Test my link/ }).getAttribute('href')).toBe('https://paypal.me/MyStudio');
    expect(screen.getByText(/PayPal takes a fee from each payment you receive/)).toBeTruthy();
    // The switch saved the moment it was tapped; Save then keeps the link (the name alone).
    expect(state.saveWays.mock.calls[0][0]).toMatchObject({ accepts_paypal: true });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.saveWays).toHaveBeenCalledTimes(2));
    expect(state.saveWays.mock.calls[1][0]).toMatchObject({ accepts_paypal: true, paypal_me: 'MyStudio' });
  });

  it('a link that is not PayPal.Me: a friendly note, and clients don\'t see PayPal', () => {
    renderInApp(<PayWaysSetting />, { path: '/admin/settings' });
    fireEvent.click(screen.getByRole('switch', { name: 'PayPal' }));
    fireEvent.change(screen.getByLabelText('Your PayPal.Me link'), { target: { value: 'my studio' } });
    expect(screen.getByText(/doesn't look like a PayPal.Me link/)).toBeTruthy();
    expect(preview().queryByText('Pay by PayPal')).toBeNull();
  });

  it('not released yet: no PayPal card, unless the studio already has it on', () => {
    state.released = false;
    const { unmount } = renderInApp(<PayWaysSetting />, { path: '/admin/settings' });
    expect(screen.queryByRole('switch', { name: 'PayPal' })).toBeNull();
    unmount();
    state.ways = { accepts_paypal: true, paypal_me: 'MyStudio' };
    renderInApp(<PayWaysSetting />, { path: '/admin/settings' });
    expect((screen.getByRole('switch', { name: 'PayPal' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Your PayPal.Me link') as HTMLInputElement).value).toBe('paypal.me/MyStudio');
  });

  it('Hebrew', () => {
    setLanguage('he');
    renderInApp(<PayWaysSetting />, { path: '/admin/settings' });
    fireEvent.click(screen.getByRole('switch', { name: 'PayPal' }));
    expect(screen.getByLabelText('קישור ה-PayPal.Me שלך')).toBeTruthy();
  });
});

describe('Payment page: Pay with PayPal', () => {
  const view = (): PayDirectView => ({
    ways: [{ method: 'bit', details: '000-000-0000' }, { method: 'paypal', details: 'MyStudio' }],
    amountMinor: 25000,
    currency: 'ILS',
    payable: true,
    chosen: null,
    proofSentAt: null,
  });

  beforeEach(() => {
    setTenant('dance');
    setLanguage('en');
    state.view = view();
    state.proof.mockClear();
  });

  it('opens the studio\'s PayPal with the amount filled in, then asks for a screenshot', async () => {
    renderInApp(<PayDirectChoice target={{ token: 't'.repeat(48) }} alsoOnline />, { path: '/pay/x' });
    fireEvent.click(await screen.findByRole('radio', { name: 'Pay by PayPal' }));
    const link = screen.getByRole('link', { name: /with PayPal/ });
    expect(link.getAttribute('href')).toBe('https://paypal.me/MyStudio/250ILS');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(screen.getByText(/Opens PayPal with/)).toBeTruthy();
    expect(screen.getByText(/please send a screenshot/)).toBeTruthy();
    const file = new File(['x'], 'pay.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Send payment screenshot'), { target: { files: [file] } });
    await waitFor(() => expect(state.proof).toHaveBeenCalled());
    expect(state.proof.mock.calls[0][2]).toBe('paypal');
  });

  it('Hebrew', async () => {
    setLanguage('he');
    renderInApp(<PayDirectChoice target={{ token: 't'.repeat(48) }} />, { path: '/pay/x' });
    fireEvent.click(await screen.findByRole('radio', { name: /PayPal/ }));
    expect(screen.getByRole('link', { name: /ב-PayPal/ }).getAttribute('href')).toBe('https://paypal.me/MyStudio/250ILS');
  });
});
