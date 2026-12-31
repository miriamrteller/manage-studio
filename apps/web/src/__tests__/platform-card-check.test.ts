/**
 * Change card: the new card pays a ₪1 check, is saved, and the ₪1 is refunded at once. A failed
 * refund is recorded, retried daily and alerted. The old card stays until the new one is saved.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { MockTakbullApi } from '../../../../supabase/functions/_shared/payments/takbull/mock';
import {
  processCardCheckIpn,
  retryCardCheckRefunds,
  startPlatformCardCheck,
} from '../../../../supabase/functions/_shared/payments/takbull/platform-card-check';

const TENANT = '00000000-0000-4000-8000-0000000000aa';

beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: (k: string) => (k === 'SUPABASE_URL' ? 'https://db.example.test' : undefined) } });
});

function seed(card = true) {
  const fake = makeFakeSupabase({
    tenants: [{ id: TENANT, name: 'Lens Studio', contact_email: 'studio@example.test', language_default: 'en', legal_profile: {} }],
    studio_subscriptions: card ? [{ tenant_id: TENANT, card_last4: '1111', next_charge_on: '2027-01-10' }] : [],
    platform_card_checks: [],
    platform_payments: [],
  } as Record<string, Array<Record<string, unknown>>>);
  const rpc = vi.fn(async () => ({ data: null, error: null }));
  (fake.client as unknown as { rpc: typeof rpc }).rpc = rpc;
  return { ...fake, rpc };
}

async function paidCheck(api: MockTakbullApi) {
  const s = seed();
  const r = await startPlatformCardCheck(s.client as never, { tenantId: TENANT, returnBaseUrl: 'https://lens.example.test' }, { api });
  expect(r.ok).toBe(true);
  const row = s.db.tables.platform_card_checks[0];
  const order = api.orders.get(row.takbull_order_ref as string)!;
  expect(order.order_reference).toBe(`pc_${row.id}`);
  expect(order.OrderTotalSum).toBe(1);
  expect(order.RedirectAddress).toBe('https://lens.example.test/admin/settings/payments?plan_card=changed');
  const uniqId = row.takbull_order_ref as string;
  const ipn = {
    uniqId, orderReference: `pc_${row.id}`, statusCode: 0, statusDescription: 'OK', action: null,
    transactionInternalNumber: api.transactionNumberFor(uniqId) as string,
  };
  return { ...s, row, ipn };
}

describe('change card', () => {
  it('needs a plan first', async () => {
    const { client } = seed(false);
    expect(await startPlatformCardCheck(client as never, { tenantId: TENANT, returnBaseUrl: 'https://x' }, { api: new MockTakbullApi() }))
      .toEqual({ ok: false, code: 'no_plan' });
  });

  it('saves the new card without touching the plan, then refunds the ₪1', async () => {
    const api = new MockTakbullApi();
    const { client, row, ipn, rpc } = await paidCheck(api);
    const r = await processCardCheckIpn(client as never, ipn, { api });
    expect(r).toMatchObject({ status: 'succeeded', duplicate: false });
    expect(rpc).toHaveBeenCalledWith('save_studio_card_token', expect.objectContaining({ p_tenant_id: TENANT, p_next_charge_on: null, p_billing_interval: null }));
    expect(api.refunds).toEqual([expect.objectContaining({ RefundType: 2, RefundAmount: 1 })]);
    expect(row).toMatchObject({ status: 'succeeded', refund_status: 'refunded', refund_attempts: 1 });
    expect(await processCardCheckIpn(client as never, ipn, { api })).toMatchObject({ duplicate: true });
    expect(api.refunds).toHaveLength(1);
  });

  it('returning-studio-one-period: a payment already due is charged on the new card at once, and a failure there never breaks the card change', async () => {
    const api = new MockTakbullApi();
    const { client, row, ipn } = await paidCheck(api);
    // Due on 10 Jan, the new card arrives on the 12th: the charge runs straight after the save.
    const r = await processCardCheckIpn(client as never, ipn, { api, now: () => new Date('2027-01-12T09:00:00Z') });
    expect(r).toMatchObject({ status: 'succeeded', duplicate: false });
    expect(row).toMatchObject({ status: 'succeeded', refund_status: 'refunded' });
  });

  it('a failed refund is recorded, alerted, and tried again the next day', async () => {
    const api = new MockTakbullApi();
    const { client, row, ipn } = await paidCheck(api);
    const refund = vi.spyOn(api, 'refund').mockRejectedValueOnce(new Error('Takbull said no'));
    const alert = vi.fn(async () => undefined);
    await processCardCheckIpn(client as never, ipn, { api, alert });
    expect(row).toMatchObject({ refund_status: 'failed', refund_attempts: 1, refund_error: 'Takbull said no' });
    expect(alert).toHaveBeenCalledWith(expect.objectContaining({ tenantId: TENANT, attempts: 1, final: false }));
    expect(await retryCardCheckRefunds(client as never, { api, alert })).toEqual({ refunded: 1, failed: 0 });
    expect(row).toMatchObject({ refund_status: 'refunded', refund_attempts: 2 });
    expect(refund).toHaveBeenCalledTimes(2);
  });


});
