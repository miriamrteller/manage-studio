/**
 * Bug, 24 Dec 2026: a client in a live gallery pressed "Get these photos" with nothing in the
 * cart. It was greyed out and nothing said why, so it looked broken. Card was off for the
 * studio and an earlier order was still unpaid.
 *
 * Kept for good: with nothing chosen, the empty cart names the button that adds a photo, and
 * "Get these photos" answers with a polite "choose a photo first", taking the client to the
 * photos. Once a photo is chosen, the same button sends the order in. EN + HE.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { ClientPhotoShop } from '@/features/jobs/components/ClientPhotoShop';
import type { ClientPhotoGallery, ClientPhotoShopView } from '@/features/jobs/services/clientPhotoShopService';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } } }));

const state = vi.hoisted(() => ({
  gallery: null as ClientPhotoGallery | null,
  order: vi.fn(),
  payBy: [] as string[],
}));
vi.mock('@/hooks/useFeatureGate', () => ({
  useFeatureGate: () => ({ hasFeature: (k: string) => k === 'billing:photo_shop', isLoading: false }),
}));
vi.mock('@/features/jobs/services/clientPhotoShopService', async (orig) => {
  const real = await orig<typeof import('@/features/jobs/services/clientPhotoShopService')>();
  return {
    ...real,
    ClientPhotoShopService: {
      gallery: async () => state.gallery,
      order: (id: string, keys: string[], all: boolean, payBy = 'card') => {
        state.payBy.push(payBy);
        return state.order(id, keys, all);
      },
      sendProof: vi.fn(),
    },
  };
});

const photos = Array.from({ length: 4 }, (_, i) => ({
  key: `g-${i + 1}`,
  fileName: `IMG_000${i + 1}.jpg`,
  previewUrl: 'data:image/svg+xml,<svg/>',
}));

/** As in the live gallery: card off, Bit / bank, prints on sale, one earlier order unpaid. */
function shop(over: Partial<ClientPhotoShopView> = {}): ClientPhotoShopView {
  return {
    engagement_id: 'e1', has_shop: true, open: true, closes_at: '2027-02-02T21:59:59Z', currency: 'ILS',
    included_photos: 0, included_left: 0, price_per_photo_minor: 7500, all_photos_price_minor: null,
    spent_minor: 0, bought_image_keys: [], awaiting_image_keys: ['g-3'], cash_image_keys: ['g-3'],
    card_payments: false,
    pay_direct: { ways: [{ method: 'bit', details: '050-0000000' }, { method: 'bank', details: 'Bank 12' }] },
    products: [{ id: 'p-canvas', name_en: 'Canvas print', name_he: 'הדפסה על קנבס', size: '20x30 cm', price_minor: 14000 }],
    orders: [{
      id: 'o-old', status: 'awaiting_payment', photo_count: 1, included_count: 0, total_minor: 7500, currency: 'ILS',
      created_at: '2026-12-20T10:00:00Z', paid_at: null, delivered_at: null, pay_token: 'tok-old', delivery_url: null,
      pay_by_cash: true,
    }],
    ...over,
  } as ClientPhotoShopView;
}

describe('Bug 24 Dec 2026: "Get these photos" looked broken with nothing in the cart', () => {
  beforeEach(async () => {
    setTenant('photographer');
    await setLanguage('en');
    state.payBy = [];
    state.gallery = { shop: shop(), photos };
    state.order.mockReset().mockResolvedValue({
      orderId: 'o-new', status: 'awaiting_payment', totalMinor: 7500, currency: 'ILS', payToken: 'tok-new', payByCash: true,
    });
  });

  it('the empty cart names the button that adds a photo', async () => {
    renderInApp(<ClientPhotoShop engagementId="e1" />);
    expect(await screen.findByText(/Nothing chosen yet\. Tap “Digital ₪75(\.00)?” under a photo/)).toBeTruthy();
    expect(screen.queryByText(/0 photos in your cart/)).toBeNull();
  });

  it('pressed with nothing chosen, it asks politely and takes the client to the photos', async () => {
    renderInApp(<ClientPhotoShop engagementId="e1" />);
    const get = await screen.findByRole('button', { name: 'Get these photos' });
    expect((get as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(get);
    expect(screen.getByText(/Please choose a photo first: tap “Digital ₪75(\.00)?”/)).toBeTruthy();
    // Focus lands on the first photo's button, so the next tap adds it.
    expect(document.activeElement?.getAttribute('aria-pressed')).toBe('false');
    expect(state.order).not.toHaveBeenCalled();
  });

  it('with a photo chosen, the same button sends the order in (card off, an earlier order unpaid)', async () => {
    renderInApp(<ClientPhotoShop engagementId="e1" />);
    fireEvent.click((await screen.findAllByRole('button', { name: /^Digital ₪75/ }))[0]);
    expect(screen.queryByText(/Please choose a photo first/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Continue to payment/ }));
    await waitFor(() => expect(state.order).toHaveBeenCalledWith('e1', ['g-1'], false));
    expect(state.payBy).toEqual(['direct']);
  });

  it('says it in Hebrew too', async () => {
    await setLanguage('he');
    renderInApp(<ClientPhotoShop engagementId="e1" />);
    expect(await screen.findByText(/עוד לא נבחרו תמונות/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'קבלת התמונות האלה' }));
    expect(screen.getByText(/קודם בוחרים תמונה/)).toBeTruthy();
  });
});
