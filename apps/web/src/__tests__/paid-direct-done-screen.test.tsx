// @vitest-environment jsdom
/**
 * "You're done" after paying the studio directly (a client's ask, 24 Dec 2026: "a screen that
 * says CONFIRMED, so it's obvious they're done"). One shared screen, on photo orders and on pay
 * links. It says the order (or the step) is done, never that the payment is confirmed, because
 * the studio still checks it. Screenshot sent, cash chosen, screenshot still to send. EN + HE.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import PhotoOrderPaymentPage from '@/pages/PhotoOrderPaymentPage';
import { PayDirectChoice } from '@/features/pay-direct/PayDirectChoice';
import type { PhotoOrderPayment } from '@/features/jobs/services/clientPhotoShopService';
import type { PayDirectView } from '@/features/pay-direct/payDirectService';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } } }));

const state = vi.hoisted(() => ({
  page: null as PhotoOrderPayment | null,
  view: null as PayDirectView | null,
}));
vi.mock('@/features/jobs/services/clientPhotoShopService', async (orig) => {
  const real = await orig<typeof import('@/features/jobs/services/clientPhotoShopService')>();
  return {
    ...real,
    ClientPhotoShopService: { payment: async () => state.page, sendProof: vi.fn(), chooseMethod: vi.fn() },
  };
});
vi.mock('@/features/pay-direct/payDirectService', async (orig) => {
  const real = await orig<typeof import('@/features/pay-direct/payDirectService')>();
  return {
    ...real,
    PayDirectService: { ...real.PayDirectService, get: async () => state.view, choose: vi.fn(), sendProof: vi.fn() },
  };
});

const order = {
  id: 'o1', status: 'awaiting_payment' as const, photo_count: 2, included_count: 0, total_minor: 15000, currency: 'ILS',
  created_at: '2026-12-24T10:00:00Z', paid_at: null, delivered_at: null, pay_token: null, delivery_url: null,
  pay_by_cash: true, proof_requested: true, pay_method: null as string | null, proof_sent_at: null as string | null,
};
const ways = [
  { method: 'bit' as const, details: '050-0000000' },
  { method: 'cash' as const, details: 'At the studio' },
];
const photoPage = (over: Partial<typeof order>): PhotoOrderPayment =>
  ({ studioName: 'Studio', order: { ...order, ...over }, card_payments: false, pay_direct: { ways } }) as PhotoOrderPayment;

const openPhotoOrder = () =>
  renderInApp(<PhotoOrderPaymentPage />, {
    path: '/dashboard/portal/photo-order/:engagementId/:orderId',
    initialEntry: '/dashboard/portal/photo-order/e1/o1',
  });

describe('"You\'re done" screen after paying the studio directly', () => {
  beforeEach(async () => {
    setTenant('photographer');
    await setLanguage('en');
  });

  it('photo order, screenshot sent: order confirmed, nothing more to do, what happens next', async () => {
    state.page = photoPage({ pay_method: 'bit', proof_sent_at: '2026-12-24T11:00:00Z' });
    openPhotoOrder();
    expect(await screen.findByRole('heading', { name: 'Your order is confirmed' })).toBeTruthy();
    expect(screen.getByText("We've got your payment screenshot. There's nothing more you need to do.")).toBeTruthy();
    expect(screen.getByText('What happens next')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to my photos' })).toBeTruthy();
    expect(screen.getByLabelText('Send a different screenshot')).toBeTruthy();
    // Never claims the payment itself is confirmed.
    expect(screen.queryByText(/payment (is )?confirmed/i)).toBeNull();
  });

  it('photo order, cash chosen: order confirmed, one thing left is to pay the studio', async () => {
    state.page = photoPage({ pay_method: 'cash' });
    openPhotoOrder();
    expect(await screen.findByRole('heading', { name: 'Your order is confirmed' })).toBeTruthy();
    expect(screen.getByText("You told the studio you'll pay in cash. There's nothing more to do here.")).toBeTruthy();
    expect(screen.getByText(/Pay the studio ₪150(\.00)? in cash\./)).toBeTruthy();
    // They can still change their mind.
    fireEvent.click(screen.getByRole('button', { name: 'Choose a different way' }));
    expect(screen.getByRole('radio', { name: 'Pay by Bit' })).toBeTruthy();
  });

  it('photo order, no screenshot yet: "Your order is in", one step left, the upload is right there', async () => {
    state.page = photoPage({});
    openPhotoOrder();
    expect(await screen.findByRole('heading', { name: 'Your order is in' })).toBeTruthy();
    expect(screen.getByText(/One step left: once you've paid by Bit/)).toBeTruthy();
    expect(screen.getByLabelText('Send payment screenshot')).toBeTruthy();
  });

  it('pay link: "All done" once the screenshot is sent, or cash is chosen', async () => {
    state.view = { ways, amountMinor: 25000, currency: 'ILS', payable: true, chosen: 'bit', proofSentAt: '2026-12-24T11:00:00Z' };
    const first = renderInApp(<PayDirectChoice target={{ token: 't'.repeat(48) }} />, { path: '/pay/x' });
    expect(await screen.findByRole('heading', { name: 'All done' })).toBeTruthy();
    expect(screen.getByText("We've got your payment screenshot. There's nothing more you need to do.")).toBeTruthy();
    first.unmount();
    state.view = { ...state.view, chosen: 'cash', proofSentAt: null };
    renderInApp(<PayDirectChoice target={{ token: 'u'.repeat(48) }} />, { path: '/pay/x' });
    await waitFor(() => expect(screen.getByRole('heading', { name: 'All done' })).toBeTruthy());
    expect(screen.getByText(/Pay the studio ₪250(\.00)? in cash\./)).toBeTruthy();
  });

  it('Hebrew', async () => {
    await setLanguage('he');
    state.page = photoPage({ pay_method: 'bit', proof_sent_at: '2026-12-24T11:00:00Z' });
    openPhotoOrder();
    expect(await screen.findByRole('heading', { name: 'ההזמנה שלכם אושרה' })).toBeTruthy();
    expect(screen.getByText('קיבלנו את צילום המסך של התשלום. אין צורך לעשות שום דבר נוסף.')).toBeTruthy();
  });
});
