/**
 * Bug repeat-charge-notice-refused (27 Dec 2026): Takbull's payment notice for a saved-card plan
 * charge carries the order's uniqId, but the charge is stored under Takbull's order number, so the
 * notice was always refused ("order id mismatch"). A charge left pending by an unclear answer then
 * stayed pending for good (money taken, the month never moving on), and a paid one never got its
 * transaction number. The notice now checks the order is ours (GetOrder) and settles the charge
 * the same way the charge itself does. Fake database and the mock Takbull only.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { runPlatformBilling, UNCLEAR_STATUS } from '../../../../supabase/functions/_shared/payments/takbull/platform-billing-charge';
import { processPlatformBillingIpn } from '../../../../supabase/functions/_shared/payments/takbull/platform-billing';
import { MockTakbullApi } from '../../../../supabase/functions/_shared/payments/takbull/mock';

const TENANT = '00000000-0000-4000-8000-0000000000aa';
const NOW = new Date('2026-12-01T05:00:00Z');

beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: (k: string) => (k === 'SUPABASE_URL' ? 'https://db.example.test' : undefined) } });
});

function seed() {
  const fake = makeFakeSupabase({
    platform_billing_settings: [{ id: true, charging_enabled: true }],
    tenants: [{
      id: TENANT, name: 'Lens Studio', contact_email: 'studio@example.test', language_default: 'he',
      legal_profile: { legal_name: 'Lens Studio Ltd', business_number: '515555555' },
    }],
    studio_subscriptions: [{
      tenant_id: TENANT, monthly_amount_agorot: null, founder: false, free_until: null,
      next_charge_on: '2026-12-01', failed_attempts: 0, card_token_enc: 'enc', billing_interval: 'month',
    }],
    platform_payments: [],
  } as Record<string, Array<Record<string, unknown>>>);
  const rpc = vi.fn(async (name: string) => ({ data: name === 'get_studio_card_token' ? 'tok-1' : null, error: null }));
  (fake.client as unknown as { rpc: typeof rpc }).rpc = rpc;
  return { ...fake, sub: fake.db.tables.studio_subscriptions[0] };
}

/** One saved-card charge, then the notice Takbull sends for it. */
async function chargeThenNotice(answer: Record<string, unknown> | null) {
  const fake = seed();
  const api = new MockTakbullApi();
  if (answer) api.nextTokenAnswer = answer;
  await runPlatformBilling(fake.client as never, {}, { api, now: () => NOW });
  const row = fake.db.tables.platform_payments[0];
  const order = api.tokenOrders[0];
  // Live payment ids are UUIDs (the fake database numbers them): give this one a real one.
  row.id = '11111111-2222-4333-8444-555555555555';
  api.orders.get(order.uniqId)!.order_reference = `pb_${row.id}`;
  const ipn = {
    uniqId: order.uniqId, orderReference: `pb_${row.id}`, statusCode: 0, statusDescription: '', action: null,
    transactionInternalNumber: order.transactionInternalNumber,
  };
  const notice = (over: Record<string, unknown> = {}) => processPlatformBillingIpn(fake.client as never, { ...ipn, ...over } as never, { api, now: () => NOW });
  return { ...fake, api, row, ipn, notice };
}

describe('repeat-charge-notice-refused', () => {
  it('a charge left pending by an unclear answer is settled by its notice, once', async () => {
    const { row, sub, notice, ipn, api, client } = await chargeThenNotice({ orderStatus: 2 });
    expect(row).toMatchObject({ status: 'pending', error_code: UNCLEAR_STATUS });
    expect(sub.next_charge_on).toBe('2026-12-01');

    const r = await notice();
    expect(r).toEqual({ status: 'succeeded', paymentId: row.id, duplicate: false });
    expect(row).toMatchObject({ status: 'succeeded', error_code: null, takbull_transaction_id: ipn.transactionInternalNumber });
    expect(row.document_url).toBeTruthy();
    expect(sub).toMatchObject({ next_charge_on: '2027-01-01', paid_through: '2027-01-01', failed_attempts: 0 });

    // The second notice changes nothing, and the month is not charged again.
    expect(await notice()).toMatchObject({ status: 'succeeded', duplicate: true });
    expect(sub.next_charge_on).toBe('2027-01-01');
    await runPlatformBilling(client as never, {}, { api, now: () => NOW });
    expect(api.tokenCharges).toHaveLength(1);
  });

  it('a charge already paid gets its transaction number from the notice, and nothing else moves', async () => {
    const { row, sub, notice, ipn } = await chargeThenNotice(null);
    expect(row.status).toBe('succeeded');
    expect(row.takbull_transaction_id ?? null).toBeNull();
    expect(sub.next_charge_on).toBe('2027-01-01');

    const r = await notice();
    expect(r).toMatchObject({ status: 'succeeded', duplicate: true });
    expect(row.takbull_transaction_id).toBe(ipn.transactionInternalNumber);
    expect(sub.next_charge_on).toBe('2027-01-01');
  });

  it('a notice for an order that is not this payment changes nothing', async () => {
    const { row, notice, api } = await chargeThenNotice({ orderStatus: 2 });
    api.orders.get(api.tokenOrders[0].uniqId)!.order_reference = 'pb_someone-else';
    const r = await notice();
    expect(r).toMatchObject({ status: 'unverified' });
    expect(row).toMatchObject({ status: 'pending', error_code: UNCLEAR_STATUS });
  });

  it('a notice with another amount changes nothing', async () => {
    const { row, notice, api, ipn } = await chargeThenNotice({ orderStatus: 2 });
    api.transactions.get(ipn.transactionInternalNumber)!.amount = 0.5;
    expect((await notice()).status).toBe('amount_mismatch');
    expect(row.status).toBe('pending');
  });

  it('an unclear charge whose transaction was declined ends that attempt, like a decline', async () => {
    const { row, sub, notice, api, ipn } = await chargeThenNotice({ orderStatus: 2 });
    api.transactions.get(ipn.transactionInternalNumber)!.status = 2;
    expect(await notice()).toMatchObject({ status: 'failed', duplicate: false });
    expect(row.status).toBe('failed');
    expect(sub).toMatchObject({ next_charge_on: '2026-12-01', failed_attempts: 1 });
  });
});
