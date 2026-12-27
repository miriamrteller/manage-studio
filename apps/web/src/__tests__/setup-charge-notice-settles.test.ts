/**
 * Same kind as repeat-charge-notice-refused (27 Dec 2026): set-up bought later (sp_), help with
 * one part (hp_) and the ₪99 set-up offer (so_) are charged on the saved card. When Takbull's answer
 * was unclear the row stayed pending, and no notice handler settled it. Now Takbull's notice does,
 * once, after confirming the order is ours (GetOrder) and the amount. Fake database and the mock
 * Takbull only.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { MockTakbullApi } from '../../../../supabase/functions/_shared/payments/takbull/mock';
import {
  buyHelpPartsLater,
  buySetupLater,
  isSetupChargeNotice,
  paySetupOffer,
  processSetupChargeIpn,
  type OwnerEvent,
} from '../../../../supabase/functions/_shared/payments/takbull/platform-setup-offer';
import { SETUP_OFFER_PRICE_AGOROT } from '@shared/platformPlan';

const TENANT = '00000000-0000-4000-8000-0000000000aa';
const ROW_ID = '11111111-2222-4333-8444-555555555555';
const NOW = new Date('2027-01-05T10:00:00Z');

beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: (k: string) => (k === 'SUPABASE_URL' ? 'https://db.example.test' : undefined) } });
});

function seed({ offer = true } = {}) {
  const fake = makeFakeSupabase({
    tenants: [{ id: TENANT, name: 'Lens Studio', contact_email: 'studio@example.test', language_default: 'en', legal_profile: {} }],
    studio_subscriptions: [{ tenant_id: TENANT, card_last4: '1111', setup_included: false, help_parts: [] }],
    platform_payments: [{ id: 'pay-1', tenant_id: TENANT, status: 'succeeded', takbull_transaction_id: 'tx-1', setup_agorot: 0 }],
    platform_setup_purchases: [],
    platform_help_purchases: [],
    platform_setup_offers: offer ? [{
      id: ROW_ID, tenant_id: TENANT, kind: 'offer', status: 'accepted', first_payment_id: 'pay-1',
      price_agorot: SETUP_OFFER_PRICE_AGOROT, expires_at: '2027-01-10T10:00:00Z', charge_status: 'none',
      refund_agorot: null, refund_status: 'none', refund_attempts: 0, managed_alone: null, chosen_part: null,
    }] : [],
    hq_payments: [],
  } as Record<string, Array<Record<string, unknown>>>);
  const rpc = vi.fn(async (name: string): Promise<{ data: unknown; error: null }> => (name === 'get_studio_card_token' ? { data: 'tok-1', error: null } : { data: [], error: null }));
  (fake.client as unknown as { rpc: typeof rpc }).rpc = rpc;
  const events: OwnerEvent[] = [];
  const api = new MockTakbullApi();
  const deps = { api, now: () => NOW, notifyOwner: async (e: OwnerEvent) => { events.push(e); } };
  return { ...fake, rpc, events, api, deps, sub: fake.db.tables.studio_subscriptions[0] };
}

/** The notice for the last saved-card charge, with the row given a live (UUID) id. */
function noticeFor(s: ReturnType<typeof seed>, row: Record<string, unknown>, prefix: string) {
  const order = s.api.tokenOrders[s.api.tokenOrders.length - 1];
  row.id = ROW_ID;
  s.api.orders.get(order.uniqId)!.order_reference = `${prefix}${ROW_ID}`;
  const ipn = {
    uniqId: order.uniqId, orderReference: `${prefix}${ROW_ID}`, statusCode: 0, statusDescription: '', action: null,
    transactionInternalNumber: order.transactionInternalNumber,
  };
  return (over: Record<string, unknown> = {}) => processSetupChargeIpn(s.client as never, { ...ipn, ...over } as never, s.deps);
}

describe('setup-charge-notice-settles', () => {
  it('set-up bought later (sp_): an unclear charge is settled by its notice, once', async () => {
    const s = seed({ offer: false });
    s.api.nextTokenAnswer = { orderStatus: 2 };
    expect(await buySetupLater(s.client as never, TENANT, s.deps)).toEqual({ ok: false, code: 'unclear' });
    const row = s.db.tables.platform_setup_purchases[0];
    expect(row.status).toBe('pending');
    const notice = noticeFor(s, row, 'sp_');

    expect(await notice()).toEqual({ status: 'succeeded', id: ROW_ID, duplicate: false });
    expect(row.status).toBe('succeeded');
    expect(s.sub.setup_included).toBe(true);
    expect(s.events.filter((e) => e.type === 'setup_bought_later')).toHaveLength(1);

    expect(await notice()).toMatchObject({ status: 'succeeded', duplicate: true });
    expect(s.events.filter((e) => e.type === 'setup_bought_later')).toHaveLength(1);
    expect(s.api.tokenCharges).toHaveLength(1);
  });

  it('help with one part (hp_): an unclear charge is settled by its notice', async () => {
    const s = seed();
    s.api.nextTokenAnswer = { orderStatus: 2 };
    expect(await buyHelpPartsLater(s.client as never, TENANT, ['data'], s.deps)).toEqual({ ok: false, code: 'unclear' });
    const row = s.db.tables.platform_help_purchases[0];
    const notice = noticeFor(s, row, 'hp_');
    expect(await notice()).toEqual({ status: 'succeeded', id: ROW_ID, duplicate: false });
    expect(row.status).toBe('succeeded');
    expect(s.rpc).toHaveBeenCalledWith('add_studio_help_parts', { p_tenant_id: TENANT, p_parts: ['data'] });
    expect(s.events).toContainEqual({ type: 'help_paid', tenantId: TENANT, parts: ['data'], later: true });
  });

  it('the ₪99 offer (so_): an unclear charge is settled by its notice', async () => {
    const s = seed();
    s.api.nextTokenAnswer = { orderStatus: 2 };
    expect(await paySetupOffer(s.client as never, TENANT, 'full', s.deps)).toEqual({ ok: false, code: 'unclear' });
    const offer = s.db.tables.platform_setup_offers[0];
    expect(offer.charge_status).toBe('pending');
    const notice = noticeFor(s, offer, 'so_');
    expect(await notice()).toEqual({ status: 'succeeded', id: ROW_ID, duplicate: false });
    expect(offer).toMatchObject({ status: 'paid', charge_status: 'succeeded', charge_error: null });
    expect(s.sub.setup_included).toBe(true);
    expect(s.events).toContainEqual(expect.objectContaining({ type: 'paid', tenantId: TENANT, choice: 'full' }));
  });

  it("an order that isn't ours is refused and nothing moves", async () => {
    const s = seed({ offer: false });
    s.api.nextTokenAnswer = { orderStatus: 2 };
    await buySetupLater(s.client as never, TENANT, s.deps);
    const row = s.db.tables.platform_setup_purchases[0];
    const notice = noticeFor(s, row, 'sp_');
    s.api.orders.get(s.api.tokenOrders[0].uniqId)!.order_reference = 'sp_someone-else';
    expect(await notice()).toMatchObject({ status: 'unverified' });
    expect(row.status).toBe('pending');
    expect(s.sub.setup_included).toBe(false);
  });

  it('a declined transaction marks the charge failed, once', async () => {
    const s = seed();
    s.api.nextTokenAnswer = { orderStatus: 2 };
    await paySetupOffer(s.client as never, TENANT, 'full', s.deps);
    const offer = s.db.tables.platform_setup_offers[0];
    const notice = noticeFor(s, offer, 'so_');
    const tx = s.api.transactions.get(s.api.tokenOrders[0].transactionInternalNumber)!;
    Object.assign(tx, { status: 2, statusCode: 4 });
    expect(await notice({ statusDescription: 'declined' })).toEqual({ status: 'failed', id: ROW_ID, duplicate: false });
    expect(offer).toMatchObject({ charge_status: 'failed', status: 'accepted' });
    expect(s.sub.setup_included).toBe(false);
  });

  it('only set-up, help and offer notices come here; others are not ours', async () => {
    expect(isSetupChargeNotice({ orderReference: `so_${ROW_ID}` })).toBe(true);
    expect(isSetupChargeNotice({ orderReference: `pb_${ROW_ID}` })).toBe(false);
    expect(await processSetupChargeIpn(seed().client as never, { orderReference: 'sp_not-a-uuid' } as never)).toEqual({ status: 'unknown_order' });
  });
});
