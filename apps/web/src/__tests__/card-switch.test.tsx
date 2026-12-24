// @vitest-environment jsdom
/**
 * One "Card (online)" switch for the whole studio (owner yes, 24 Dec 2026; release card_switch).
 * Off: card is offered nowhere (pay links, checkout, the shop, photos), decided by
 * cardPaymentOffered only. The photo shop's own card line sits under it and shows only while
 * it is on. Card off with no other way: a polite, closable ask to add Bit or bank details, in
 * Settings and on Home. Existing studios keep card on (the column starts true).
 * Run: pnpm -C apps/web test card-switch
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cardPaymentOffered, studioHasNoWayToBePaid } from '@shared/providerPairing';
import { PayWaysSetting } from '@/features/settings/components/PayWaysSetting';
import { NoWayToBePaidHomeCard } from '@/features/pay-direct/NoWayToBePaidHomeCard';
import { OfflinePaymentsSettingsForm } from '@/features/settings/components/OfflinePaymentsSettingsForm';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => (id: string) => id === 'card_switch' }));

const state = vi.hoisted(() => ({
  ways: {} as Record<string, unknown>,
  saveWays: vi.fn(),
  saveCards: vi.fn(),
  cardsOn: true,
}));
vi.mock('@/legal/useLegalDocument', () => ({ useTenantLegalProfile: () => ({ data: { profile: { phone: '' } } }) }));
vi.mock('@/features/jobs/hooks/usePhotoShop', async (orig) => {
  const real = await orig<typeof import('@/features/jobs/hooks/usePhotoShop')>();
  return {
    ...real,
    usePhotoShopEnabled: () => true,
    useStudioPhotoShopDefaults: () => ({
      defaults: { data: { card_payments: false }, isLoading: false },
      save: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false, error: null },
    }),
  };
});
vi.mock('@/features/pay-direct/useStudioCardSwitch', () => ({
  useStudioCardSwitch: () => ({ on: state.cardsOn, save: state.saveCards }),
}));
vi.mock('@/features/pay-direct/useStudioPayWays', () => ({
  useStudioPayWays: () => ({
    ways: {
      data: {
        accepts_bit: false, bit_phone: null, accepts_bank: false, bank_details: null,
        accepts_cash: false, cash_instructions: null, accepts_cheque: false, cheque_instructions: null,
        ...state.ways,
      },
      isLoading: false,
      isError: false,
    },
    save: { mutateAsync: state.saveWays, isPending: false },
  }),
}));

describe('cardPaymentOffered with the studio switch', () => {
  it('off: no card anywhere, whatever the provider or the photo shop line', () => {
    const off = { paymentProvider: 'ypay', takesCards: false };
    expect(cardPaymentOffered(off)).toBe(false);
    expect(cardPaymentOffered(off, { kind: 'checkout' })).toBe(false);
    expect(cardPaymentOffered(off, { kind: 'shop' })).toBe(false);
    expect(cardPaymentOffered(off, { kind: 'photo_shop', shopCardsOn: true })).toBe(false);
  });
  it('on (or not read yet): as before the switch', () => {
    expect(cardPaymentOffered({ paymentProvider: 'ypay', takesCards: true })).toBe(true);
    expect(cardPaymentOffered({ paymentProvider: 'ypay' })).toBe(true);
    expect(cardPaymentOffered({ paymentProvider: 'stripe' }, { kind: 'checkout' })).toBe(true);
    expect(cardPaymentOffered({ paymentProvider: 'offline' }, { kind: 'checkout' })).toBe(false);
  });
  it('no way to be paid: card off and no other way on', () => {
    expect(studioHasNoWayToBePaid({ paymentProvider: 'ypay', takesCards: false }, 0)).toBe(true);
    expect(studioHasNoWayToBePaid({ paymentProvider: 'ypay', takesCards: false }, 1)).toBe(false);
    expect(studioHasNoWayToBePaid({ paymentProvider: 'ypay', takesCards: true }, 0)).toBe(false);
  });
  it('existing studios keep card on: the column starts true', () => {
    const dir = join(__dirname, '../../../../supabase/migrations');
    const file = readdirSync(dir).find((f) => f.endsWith('_studio_takes_cards.sql'))!;
    expect(readFileSync(join(dir, file), 'utf8')).toMatch(/takes_cards BOOLEAN NOT NULL DEFAULT true/);
  });
});

describe('Settings: Card (online)', () => {
  beforeEach(() => {
    setTenant('photographer', { payment_provider: 'ypay' });
    setLanguage('en');
    state.ways = {};
    state.cardsOn = true;
    state.saveWays.mockReset().mockResolvedValue(undefined);
    state.saveCards.mockReset().mockResolvedValue(undefined);
  });

  it('one switch, the photo shop line under it only while it is on', () => {
    renderInApp(<PayWaysSetting />, { path: '/admin/settings' });
    expect((screen.getByRole('switch', { name: 'Card (online)' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole('switch', { name: 'Also in the photo shop' })).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Card in the photo shop' })).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Card (online)' }));
    expect(screen.queryByRole('switch', { name: 'Also in the photo shop' })).toBeNull();
  });

  it('card off with no other way: asks politely; Add Bit switches Bit on; Save saves the switch', async () => {
    renderInApp(<PayWaysSetting />, { path: '/admin/settings' });
    fireEvent.click(screen.getByRole('switch', { name: 'Card (online)' }));
    expect(screen.getByText(/Could you add Bit or your bank details\?/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add Bit' }));
    expect((screen.getByRole('switch', { name: 'Bit' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(state.saveCards).toHaveBeenCalledWith(false));
  });

  it('the ask can be closed with Not now', () => {
    state.cardsOn = false;
    renderInApp(<PayWaysSetting />, { path: '/admin/settings' });
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByText(/Could you add Bit or your bank details\?/)).toBeNull();
  });

  it('no card account (pays at the studio): no switch', () => {
    setTenant('photographer', { payment_provider: 'offline' });
    renderInApp(<PayWaysSetting />, { path: '/admin/settings' });
    expect(screen.queryByRole('switch', { name: 'Card (online)' })).toBeNull();
  });

  it('Hebrew', async () => {
    await setLanguage('he');
    renderInApp(<PayWaysSetting />, { path: '/admin/settings' });
    expect(screen.getByRole('switch', { name: 'כרטיס אשראי (אונליין)' })).toBeTruthy();
  });
});

describe('Home: the same ask for any studio with no way to be paid', () => {
  beforeEach(() => {
    window.localStorage.clear();
    setLanguage('en');
    state.ways = {};
  });

  it('card off, nothing else: shows, with a link to the settings', () => {
    setTenant('photographer', { payment_provider: 'ypay', takes_cards: false });
    renderInApp(<NoWayToBePaidHomeCard />);
    expect(screen.getByText('Let your clients know how to pay you')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Add a way to pay' }).getAttribute('href')).toBe('/admin/settings/payments#how-clients-pay');
  });

  it('pays at the studio with nothing set: shows too', () => {
    setTenant('photographer', { payment_provider: 'offline' });
    renderInApp(<NoWayToBePaidHomeCard />);
    expect(screen.getByText('Let your clients know how to pay you')).toBeTruthy();
  });

  it('Bit on, or card on: nothing shown', () => {
    setTenant('photographer', { payment_provider: 'ypay', takes_cards: false });
    state.ways = { accepts_bit: true, bit_phone: '050-0000000' };
    const { unmount } = renderInApp(<NoWayToBePaidHomeCard />);
    expect(screen.queryByText('Let your clients know how to pay you')).toBeNull();
    unmount();
    state.ways = {};
    setTenant('photographer', { payment_provider: 'ypay', takes_cards: true });
    renderInApp(<NoWayToBePaidHomeCard />);
    expect(screen.queryByText('Let your clients know how to pay you')).toBeNull();
  });

  it('Not now closes it', () => {
    setTenant('photographer', { payment_provider: 'ypay', takes_cards: false });
    renderInApp(<NoWayToBePaidHomeCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByText('Let your clients know how to pay you')).toBeNull();
  });
});

describe('the "pay at the studio" tick shows and changes the same switch', () => {
  beforeEach(() => {
    setLanguage('en');
    state.saveCards.mockReset().mockResolvedValue(undefined);
  });
  const tick = () => screen.getByRole('checkbox', { name: /pay at the studio|pay you directly/i }) as HTMLInputElement;

  it('card studio, card on: unticked; ticking turns card off, never the provider', async () => {
    setTenant('photographer', { payment_provider: 'ypay', invoicing_provider: 'ypay', takes_cards: true });
    renderInApp(<OfflinePaymentsSettingsForm />, { path: '/admin/settings' });
    expect(tick().checked).toBe(false);
    expect(tick().disabled).toBe(false);
    fireEvent.click(tick());
    await vi.waitFor(() => expect(state.saveCards).toHaveBeenCalledWith(false));
  });

  it('card studio, card off: ticked; unticking turns card back on', async () => {
    setTenant('photographer', { payment_provider: 'ypay', invoicing_provider: 'ypay', takes_cards: false });
    renderInApp(<OfflinePaymentsSettingsForm />, { path: '/admin/settings' });
    expect(tick().checked).toBe(true);
    fireEvent.click(tick());
    await vi.waitFor(() => expect(state.saveCards).toHaveBeenCalledWith(true));
  });
});
