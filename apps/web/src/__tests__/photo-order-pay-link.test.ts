import { describe, expect, it } from 'vitest';
import { photoOrderByToken } from '../../../../supabase/functions/_shared/photo-shop/order-by-token.ts';
import { photoOrderPayLinkPath } from '@shared/appPaths';

/**
 * Photo order pay link with no sign-in (owner, 23 Dec 2026: fewest steps to payment, signed
 * links). The token opens one order's payment only: never the download link.
 */
const TOKEN = 'a'.repeat(48);

function fakeService(tables: Record<string, Array<Record<string, unknown>>>) {
  return {
    from(table: string) {
      const filters: Array<[string, unknown]> = [];
      const q = {
        select: () => q,
        eq: (col: string, value: unknown) => {
          filters.push([col, value]);
          return q;
        },
        maybeSingle: async () => ({
          data: (tables[table] ?? []).find((r) => filters.every(([c, v]) => r[c] === v)) ?? null,
          error: null,
        }),
      };
      return q;
    },
  };
}

const request = { id: 'r1', tenant_id: 't1', engagement_id: 'e1', label: 'Photos', amount_minor: 6000, currency: 'ILS', status: 'sent', public_token: TOKEN };
const order = (over: Record<string, unknown> = {}) => ({
  id: 'o1', engagement_id: 'e1', person_id: 'p1', tenant_id: 't1', status: 'awaiting_payment', photo_count: 2,
  product_count: 0, included_count: 0, total_minor: 6000, currency: 'ILS', created_at: '2026-12-01', paid_at: null,
  delivered_at: null, pay_by_cash: true, delivery_url: 'https://downloads.example/secret', job_payment_request_id: 'r1',
  ...over,
});

describe('photo order pay link', () => {
  it('opens the order behind the token, without its download link', async () => {
    const found = await photoOrderByToken(fakeService({ job_payment_requests: [request], job_photo_orders: [order()] }), TOKEN);
    expect(found).toMatchObject({ engagementId: 'e1', orderId: 'o1', personId: 'p1', tenantId: 't1' });
    expect(found?.order.delivery_url).toBeNull();
    expect(found?.order.pay_token).toBe(TOKEN);
  });

  it('never hands back a download link, even once delivered', async () => {
    const found = await photoOrderByToken(
      fakeService({ job_payment_requests: [request], job_photo_orders: [order({ status: 'delivered' })] }),
      TOKEN,
    );
    expect(found?.order.delivery_url).toBeNull();
    expect(found?.order.pay_token).toBeNull();
  });

  it('opens nothing for a wrong, malformed or cancelled order token', async () => {
    const tables = { job_payment_requests: [request], job_photo_orders: [order()] };
    expect(await photoOrderByToken(fakeService(tables), 'b'.repeat(48))).toBeNull();
    expect(await photoOrderByToken(fakeService(tables), 'not-a-token')).toBeNull();
    expect(
      await photoOrderByToken(fakeService({ ...tables, job_photo_orders: [order({ status: 'cancelled' })] }), TOKEN),
    ).toBeNull();
  });

  it('builds the emailed link from the token', () => {
    expect(photoOrderPayLinkPath('tok')).toBe('/photo-order/tok');
  });
});
