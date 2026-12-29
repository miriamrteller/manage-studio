/**
 * HQ takes OpalSwift's plan payments: billing uses HQ's saved Takbull keys (Platform → Billing's
 * keys only while HQ has none), each paying studio becomes one HQ client, and each payment and
 * refund is recorded in HQ once, linked to Takbull's own receipt, with no document queued.
 * HQ's automatic client emails leave these clients out: auto-email-send.test.ts.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { platformBillingHq } from '../../../../supabase/functions/_shared/payments/takbull/index';
import { recordHqPayment, recordHqRefund } from '../../../../supabase/functions/_shared/payments/takbull/platform-hq-ledger';

const HQ = '00000000-0000-4000-8000-0000000000f0';
const STUDIO = '00000000-0000-4000-8000-0000000000aa';

beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
});

function seed(hqKeys = true) {
  const fake = makeFakeSupabase({
    tenants: [
      { id: HQ, subdomain: 'hq', name: 'OpalSwift' },
      { id: STUDIO, subdomain: 'lens', name: 'Lens Studio', contact_email: 'studio@example.test' },
    ],
    people: [],
    payments: [],
    platform_hq_clients: [],
    document_queue: [],
  } as Record<string, Array<Record<string, unknown>>>);
  const rpc = vi.fn(async (name: string, args: { p_tenant_id?: string }) =>
    name === 'get_tenant_takbull_credentials' && hqKeys && args.p_tenant_id === HQ
      ? { data: [{ api_key: 'hq-key', api_secret: 'hq-secret' }], error: null }
      : name === 'get_platform_takbull_credentials'
      ? { data: [{ api_key: 'platform-key', api_secret: 'platform-secret' }], error: null }
      : { data: [], error: null });
  (fake.client as unknown as { rpc: typeof rpc }).rpc = rpc;
  return { ...fake, rpc };
}

describe("HQ's account takes the plan payments", () => {
  it("uses HQ's saved keys; without them (the dev site) nothing is recorded in HQ", async () => {
    const s = seed();
    expect(await platformBillingHq(s.client as never)).toEqual({ tenantId: HQ, credentials: { apiKey: 'hq-key', apiSecret: 'hq-secret' } });
    const none = seed(false);
    expect(await platformBillingHq(none.client as never)).toBeNull();
    expect(await recordHqPayment(none.client as never, { studioTenantId: STUDIO, chargeType: 'initial', amountAgorot: 22900, description: 'x', providerRef: 'tx-1' })).toBeNull();
    expect(none.db.tables.payments).toHaveLength(0);
  });

  it('a paying studio becomes one HQ client; each payment is recorded once, with Takbull\'s receipt and no document queued', async () => {
    const s = seed();
    const first = await recordHqPayment(s.client as never, {
      studioTenantId: STUDIO, chargeType: 'initial', amountAgorot: 61900, description: 'OpalSwift monthly plan and set-up',
      providerRef: 'tx-1', documentId: 'doc-uniq-1', documentNumber: '40001',
    });
    expect(first).toBeTruthy();
    await recordHqPayment(s.client as never, { studioTenantId: STUDIO, chargeType: 'initial', amountAgorot: 61900, description: 'again', providerRef: 'tx-1' });
    await recordHqPayment(s.client as never, { studioTenantId: STUDIO, chargeType: 'renewal', amountAgorot: 22900, description: 'OpalSwift monthly plan', providerRef: 'takbull_order_700001' });
    expect(s.db.tables.people).toEqual([expect.objectContaining({ tenant_id: HQ, name: 'Lens Studio', email: 'studio@example.test' })]);
    expect(s.db.tables.platform_hq_clients).toEqual([expect.objectContaining({ tenant_id: STUDIO, hq_tenant_id: HQ })]);
    expect(s.db.tables.payments).toHaveLength(2);
    expect(s.db.tables.payments[0]).toMatchObject({
      tenant_id: HQ, provider: 'takbull', status: 'succeeded', total_amount_minor: 61900, vat_amount_minor: 0,
      external_document_id: 'doc-uniq-1', external_document_number: '40001', charge_type: 'initial',
    });
    expect(s.db.tables.document_queue).toHaveLength(0);
  });

  it('someone who already booked a call in HQ stays one client; a second studio with that address gets its own', async () => {
    const s = seed();
    s.db.tables.people.push({ id: 'caller', tenant_id: HQ, name: 'Dana', email: 'Studio@example.test' });
    const pay = (studioTenantId: string, providerRef: string) =>
      recordHqPayment(s.client as never, { studioTenantId, chargeType: 'initial', amountAgorot: 10_000, description: 'plan', providerRef });
    expect(await pay(STUDIO, 'tx-1')).toBeTruthy();
    expect(s.db.tables.people).toHaveLength(1);
    expect(s.db.tables.payments[0]).toMatchObject({ person_id: 'caller' });
    const second = '00000000-0000-4000-8000-0000000000bb';
    s.db.tables.tenants.push({ id: second, subdomain: 'lens2', name: 'Lens Two', contact_email: 'studio@example.test' });
    expect(await pay(second, 'tx-2')).toBeTruthy();
    expect(s.db.tables.people[1]).toMatchObject({ name: 'Lens Two', email: null });
    expect(s.db.tables.payments[1].person_id).toBe(s.db.tables.people[1].id);
  });

  it('a refund is a refund row against the payment, once', async () => {
    const s = seed();
    await recordHqPayment(s.client as never, { studioTenantId: STUDIO, chargeType: 'initial', amountAgorot: 61900, description: 'plan and set-up', providerRef: 'tx-1' });
    const refund = { studioTenantId: STUDIO, originalRef: 'tx-1', amountAgorot: 29100, refundRef: 'refund_setup_o1', description: 'set-up difference' };
    await recordHqRefund(s.client as never, refund);
    await recordHqRefund(s.client as never, refund);
    const [original, back] = s.db.tables.payments;
    expect(original).toMatchObject({ status: 'partially_refunded', refund_amount_minor: 29100 });
    expect(back).toMatchObject({ charge_type: 'refund', total_amount_minor: -29100, refunds_payment_id: original.id });
    expect(s.db.tables.payments).toHaveLength(2);
  });
});
