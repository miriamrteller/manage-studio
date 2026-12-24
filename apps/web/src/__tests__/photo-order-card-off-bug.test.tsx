// @vitest-environment jsdom
/**
 * Bug (24 Dec 2026): a photographer's photo shop had card off, yet a photo order sent in to pay
 * the studio directly still said "Pay by card instead", and the /pay page behind it offered card.
 * Card is now decided in one place, cardPaymentOffered (packages/shared/src/providerPairing.ts),
 * used by every screen and by the server that makes the charge.
 * Run: pnpm -C apps/web test photo-order-card-off-bug
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { cardPaymentOffered } from '@shared/providerPairing';
import {
  createJobPaymentRequestCharge,
  ONLINE_PAYMENT_UNAVAILABLE,
} from '../../../../supabase/functions/_shared/jobs/create-request-charge.ts';
import { photoShopTakesCards, requestTakesCards } from '../../../../supabase/functions/_shared/payments/card-offered.ts';
import { makeGrowFakeService } from './helpers/growFakeService';
import { ClientPhotoShop } from '@/features/jobs/components/ClientPhotoShop';
import type { ClientPhotoGallery } from '@/features/jobs/services/clientPhotoShopService';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock('@/hooks/useFeatureGate', () => ({
  useFeatureGate: () => ({ hasFeature: (k: string) => k === 'billing:photo_shop', isLoading: false }),
}));
const state = vi.hoisted(() => ({ gallery: null as ClientPhotoGallery | null }));
vi.mock('@/features/jobs/services/clientPhotoShopService', async (orig) => {
  const real = await orig<typeof import('@/features/jobs/services/clientPhotoShopService')>();
  return { ...real, ClientPhotoShopService: { gallery: async () => state.gallery, order: vi.fn(), sendProof: vi.fn() } };
});

describe('cardPaymentOffered: the one answer', () => {
  it('photo shop: only with the photo shop card switch on and a provider that takes cards', () => {
    expect(cardPaymentOffered({ paymentProvider: 'ypay' }, { kind: 'photo_shop', shopCardsOn: false })).toBe(false);
    expect(cardPaymentOffered({ paymentProvider: 'ypay' }, { kind: 'photo_shop', shopCardsOn: null })).toBe(false);
    expect(cardPaymentOffered({ paymentProvider: 'offline' }, { kind: 'photo_shop', shopCardsOn: true })).toBe(false);
    expect(cardPaymentOffered({ paymentProvider: 'ypay' }, { kind: 'photo_shop', shopCardsOn: true })).toBe(true);
  });
  it('a payment request follows the provider', () => {
    expect(cardPaymentOffered({ paymentProvider: 'ypay' })).toBe(true);
    expect(cardPaymentOffered({ paymentProvider: 'takbull' })).toBe(true);
    expect(cardPaymentOffered({ paymentProvider: 'offline' })).toBe(false);
    expect(cardPaymentOffered({ paymentProvider: null })).toBe(false);
  });
});

describe('server: no card for a photo order while the photo shop has card off', () => {
  const request = {
    id: 'jpr-photo', tenant_id: 't1', engagement_id: 'eng-1', status: 'sent', amount_minor: 7500,
    currency: 'ILS', max_installments: 1, label: '1 photo', public_token: 'tok',
  };
  const tables = (shopCardsOn: boolean) => ({
    tenants: [{ id: 't1', payment_provider: 'ypay' }],
    tenant_photo_shop_settings: [{ tenant_id: 't1', card_payments: shopCardsOn }],
    job_photo_orders: [{ id: 'o1', job_payment_request_id: 'jpr-photo' }],
  });

  it('the pay page is told card is off, and no charge is made', async () => {
    const { service, tables: t } = makeGrowFakeService({ tables: tables(false) });
    expect(await requestTakesCards(service as never, request)).toBe(false);
    expect(await photoShopTakesCards(service as never, 't1')).toBe(false);
    const result = await createJobPaymentRequestCharge(service as never, request as never);
    expect(result).toEqual({ ok: false, error: ONLINE_PAYMENT_UNAVAILABLE, status: 409 });
    expect(t.payments).toHaveLength(0);
  });

  it('with card on in the photo shop, card stays offered', async () => {
    const { service } = makeGrowFakeService({ tables: tables(true) });
    expect(await requestTakesCards(service as never, request)).toBe(true);
    expect(await photoShopTakesCards(service as never, 't1')).toBe(true);
  });

  it('a deposit or balance link (not a photo order) still follows the provider', async () => {
    const { service } = makeGrowFakeService({ tables: tables(false) });
    expect(await requestTakesCards(service as never, { id: 'jpr-deposit', tenant_id: 't1' })).toBe(true);
  });
});

describe('client: an order sent in to pay the studio', () => {
  beforeEach(async () => {
    setTenant('photographer');
    await setLanguage('en');
  });

  const gallery = (card_payments: boolean): ClientPhotoGallery => ({
    shop: {
      engagement_id: 'e1', has_shop: true, open: true, closes_at: '2027-02-20T21:59:59Z', currency: 'ILS',
      included_photos: 0, included_left: 0, price_per_photo_minor: 7500, all_photos_price_minor: null,
      spent_minor: 0, bought_image_keys: [], awaiting_image_keys: ['g-1'], cash_image_keys: ['g-1'],
      card_payments,
      orders: [{
        id: 'o1', status: 'awaiting_payment', photo_count: 1, included_count: 0, total_minor: 7500, currency: 'ILS',
        created_at: '2026-12-24T10:00:00Z', paid_at: null, delivered_at: null, pay_token: 'tok9', delivery_url: null,
        pay_by_cash: true,
      }],
    },
    photos: [{ key: 'g-1', fileName: 'IMG_0001.jpg', previewUrl: 'data:image/svg+xml,<svg/>' }],
  });

  it('card off: no "Pay by card instead"', async () => {
    state.gallery = gallery(false);
    renderInApp(<ClientPhotoShop engagementId="e1" />);
    expect(await screen.findByText(/Sent in, paying the studio directly/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Pay by card instead' })).toBeNull();
  });

  it('card on: the order still offers card', async () => {
    state.gallery = gallery(true);
    renderInApp(<ClientPhotoShop engagementId="e1" />);
    expect((await screen.findByRole('link', { name: 'Pay by card instead' })).getAttribute('href')).toBe('/pay/tok9');
  });
});

describe('Bug (24 Dec 2026): an unpaid photo order had no way to pay on the gallery', () => {
  beforeEach(async () => {
    setTenant('photographer');
    await setLanguage('en');
  });

  const unpaid = (over: Record<string, unknown> = {}) => ({
    id: 'o1', status: 'awaiting_payment' as const, photo_count: 1, included_count: 0, total_minor: 7500, currency: 'ILS',
    created_at: '2026-12-24T10:00:00Z', paid_at: null, delivered_at: null, pay_token: 'tok9', delivery_url: null,
    pay_by_cash: true, proof_requested: false, proof_sent_at: null, ...over,
  });
  const withOrders = (orders: unknown[], pay_direct: ClientPhotoGallery['shop']['pay_direct'] = null): ClientPhotoGallery => ({
    shop: {
      engagement_id: 'e1', has_shop: true, open: true, closes_at: '2027-02-20T21:59:59Z', currency: 'ILS',
      included_photos: 0, included_left: 0, price_per_photo_minor: 7500, all_photos_price_minor: null,
      spent_minor: 0, bought_image_keys: [], awaiting_image_keys: [], card_payments: false, pay_direct,
      orders: orders as ClientPhotoGallery['shop']['orders'],
    },
    photos: [{ key: 'g-1', fileName: 'IMG_0001.jpg', previewUrl: 'data:image/svg+xml,<svg/>' }],
  });

  it('an order sent in before the studio added Bit / bank gets Pay, and the screenshot is asked for', async () => {
    state.gallery = withOrders([unpaid()], { ways: [{ method: 'bit', details: '050-0000000' }, { method: 'bank', details: 'Bank 12' }] });
    renderInApp(<ClientPhotoShop engagementId="e1" />);
    const pay = await screen.findByRole('link', { name: /^Pay .*75.* and send the screenshot$/ });
    expect(pay.getAttribute('href')).toBe('/dashboard/portal/photo-order/e1/o1');
    expect(screen.getByText('Waiting for your payment screenshot.')).toBeTruthy();
  });

  it('cash only: Pay with the amount, no screenshot asked for', async () => {
    state.gallery = withOrders([unpaid()], { ways: [{ method: 'cash', details: null }] });
    renderInApp(<ClientPhotoShop engagementId="e1" />);
    expect((await screen.findByRole('link', { name: /^Pay .*75/ })).getAttribute('href')).toBe('/dashboard/portal/photo-order/e1/o1');
    expect(screen.queryByText('Waiting for your payment screenshot.')).toBeNull();
  });

  it('a paid order shows no Pay button', async () => {
    state.gallery = withOrders([unpaid({ status: 'paid', paid_at: '2026-12-24T11:00:00Z' })]);
    renderInApp(<ClientPhotoShop engagementId="e1" />);
    expect(await screen.findByText(/1 photo/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^Pay / })).toBeNull();
  });
});
