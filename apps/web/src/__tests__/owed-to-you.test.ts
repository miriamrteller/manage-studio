/**
 * Finance > Owed to you: what clients owe, one list for the page, the client's Owes box,
 * the clients list column and Home.
 * Run: pnpm -C apps/web test owed-to-you.test.ts
 */
import { describe, expect, it } from 'vitest';
import {
  filterOwedClients,
  groupOwedByClient,
  owedItemsFrom,
  owedTotalMinor,
  type OwedEngagementRow,
  type OwedInputs,
  type OwedRequestRow,
} from '@shared/owed';
import { payLinkFor } from '@/features/finance-admin/components/OwedItemRow';
import { makeGrowFakeService } from './helpers/growFakeService';
import { loadOwedItems } from '../../../../supabase/functions/_shared/owed/load-owed.ts';

const request = (over: Partial<OwedRequestRow> & { id: string; person: string }): OwedRequestRow => ({
  label: 'Deposit',
  amount_minor: 30000,
  currency: 'ILS',
  status: 'sent',
  due_date: null,
  sent_at: '2026-11-12T10:00:00Z',
  created_at: '2026-11-10T10:00:00Z',
  public_token: `tok-${over.id}`,
  class_card_id: null,
  shop_order_id: null,
  engagement: { id: `eng-${over.id}`, person_id: over.person, person: { name: over.person.toUpperCase() }, offering: { name: 'Family package' } },
  ...over,
});

const engagement = (over: Partial<OwedEngagementRow> & { id: string; person_id: string }): OwedEngagementRow => ({
  status: 'pending_payment',
  billing_status: null,
  created_at: '2026-12-10T08:00:00Z',
  updated_at: null,
  person: { name: over.person_id.toUpperCase() },
  offering: { name: 'Ballet Tuesday', currency: 'ILS' },
  last_attempt_at: null,
  owed_minor: 32000,
  ...over,
});

const inputs = (over: Partial<OwedInputs>): OwedInputs => ({
  requests: [],
  engagements: [],
  engagementsWithRequests: new Set(),
  photoOrderRequests: new Set(),
  proofs: new Set(),
  defaultCurrency: 'ILS',
  ...over,
});

describe('what clients owe', () => {
  it('never shows the hidden pay-through record as the context of an Ask for a payment', () => {
    const items = owedItemsFrom(
      inputs({
        requests: [
          request({
            id: 'ask1',
            person: 'a',
            label: 'Private lesson',
            engagement: { id: 'eng-hidden', person_id: 'a', person: { name: 'A' }, offering: { name: 'Shop', offering_type: 'shop' } },
          }),
        ],
      }),
    );
    expect(items[0]).toMatchObject({ name: 'Private lesson', context: null, forWhat: 'other' });
  });

  it('counts open payment requests only, and says what each is for', () => {
    const items = owedItemsFrom(
      inputs({
        requests: [
          request({ id: 'r1', person: 'a' }),
          request({ id: 'r2', person: 'a', status: 'paid' }),
          request({ id: 'r3', person: 'a', status: 'cancelled' }),
          request({ id: 'r4', person: 'b', label: 'Leotard ×2', shop_order_id: 'so1' }),
          request({ id: 'r5', person: 'b', label: '10 classes', class_card_id: 'cc1' }),
          request({ id: 'r6', person: 'c', label: 'Prints' }),
        ],
        photoOrderRequests: new Set(['r6']),
      }),
    );
    expect(items.map((i) => i.key)).toEqual(['job:r1', 'job:r4', 'job:r5', 'job:r6']);
    expect(items.map((i) => i.forWhat)).toEqual(['other', 'shop_order', 'class_card', 'photo_order']);
    // A project payment names its package; shop lines name themselves.
    expect(items[0].context).toBe('Family package');
    expect(items[1].context).toBeNull();
    // Owed since it was asked for, never the last time it was sent (a reminder moves that).
    expect(items[0].since).toBe('2026-11-10T10:00:00Z');
  });

  it('a class place waiting for payment owes what checkout will charge', () => {
    const items = owedItemsFrom(inputs({ engagements: [engagement({ id: 'e1', person_id: 'a', owed_minor: 27800 })] }));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ key: 'first:e1', kind: 'class_place', amountMinor: 27800 });
  });

  it('leaves out anything that owes nothing', () => {
    expect(owedItemsFrom(inputs({ engagements: [engagement({ id: 'e1', person_id: 'a', owed_minor: 0 })] }))).toEqual([]);
  });

  it('a waiting place with a payment request is owed through the request, never twice', () => {
    const items = owedItemsFrom(
      inputs({
        engagements: [engagement({ id: 'eng-r1', person_id: 'a' })],
        requests: [request({ id: 'r1', person: 'a' })],
        engagementsWithRequests: new Set(['eng-r1']),
      }),
    );
    expect(items.map((i) => i.key)).toEqual(['job:r1']);
  });

  it('a failed monthly payment owes that month', () => {
    const items = owedItemsFrom(
      inputs({
        engagements: [
          engagement({
            id: 'e2',
            person_id: 'b',
            status: 'active',
            billing_status: 'past_due',
            owed_minor: 30000,
            last_attempt_at: '2026-12-01T05:00:00Z',
          }),
          engagement({ id: 'e3', person_id: 'b', status: 'active', billing_status: 'current' }),
        ],
      }),
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ key: 'monthly:e2', kind: 'monthly_failed', amountMinor: 30000, since: '2026-12-01T05:00:00Z' });
  });

  it('flags a payment screenshot waiting to be confirmed', () => {
    const items = owedItemsFrom(
      inputs({ requests: [request({ id: 'r1', person: 'a' })], proofs: new Set(['r1']) }),
    );
    expect(items[0].proofSent).toBe(true);
  });

  it('groups by client, oldest debt first, with totals', () => {
    const clients = groupOwedByClient(
      owedItemsFrom(
        inputs({
          requests: [
            request({ id: 'r1', person: 'a', amount_minor: 90000, created_at: '2026-11-12T10:00:00Z' }),
            request({ id: 'r2', person: 'a', amount_minor: 35000, created_at: '2026-12-02T10:00:00Z' }),
          ],
          engagements: [engagement({ id: 'e1', person_id: 'c', created_at: '2026-12-10T08:00:00Z' })],
        }),
      ),
    );
    expect(clients.map((c) => [c.personId, c.totalMinor, c.items.length])).toEqual([
      ['a', 125000, 2],
      ['c', 32000, 1],
    ]);
    expect(clients[0].since).toBe('2026-11-12T10:00:00Z');
    expect(owedTotalMinor(clients)).toBe(157000);
  });

  it('searches by name and sorts', () => {
    const clients = groupOwedByClient(
      owedItemsFrom(
        inputs({
          requests: [
            request({ id: 'r1', person: 'zoe', amount_minor: 1000, created_at: '2026-11-01T00:00:00Z' }),
            request({ id: 'r2', person: 'amy', amount_minor: 5000, created_at: '2026-12-01T00:00:00Z' }),
          ],
        }),
      ),
    );
    expect(filterOwedClients(clients, '', 'oldest').map((c) => c.personId)).toEqual(['zoe', 'amy']);
    expect(filterOwedClients(clients, '', 'biggest').map((c) => c.personId)).toEqual(['amy', 'zoe']);
    expect(filterOwedClients(clients, '', 'name').map((c) => c.personId)).toEqual(['amy', 'zoe']);
    expect(filterOwedClients(clients, 'zo', 'oldest').map((c) => c.personId)).toEqual(['zoe']);
  });

  it('builds the public pay link of a request', () => {
    expect(payLinkFor('abc', 'https://studio.example')).toBe('https://studio.example/pay/abc');
  });
});

describe('what clients owe, worked out on the server', () => {
  const TENANT = 'tenant-1';
  const ballet = { name: 'Ballet Tuesday', price_minor: 32000, currency: 'ILS' };
  const enrolment = (over: Record<string, unknown> & { id: string; person_id: string }) => ({
    tenant_id: TENANT,
    status: 'pending_payment',
    billing_status: null,
    created_at: '2026-12-10T08:00:00Z',
    updated_at: null,
    discount_minor: 0,
    first_discount_minor: 0,
    discount_lines: [],
    term_price: null,
    person: { name: over.person_id.toUpperCase() },
    offering: ballet,
    billing_schedule: null,
    ...over,
  });
  const load = (tables: Record<string, Record<string, unknown>[]>, personId: string | null = null) =>
    loadOwedItems(makeGrowFakeService({ tables }).service, { tenantId: TENANT, currency: 'ILS', personId });

  it('a waiting class place owes its first payment, less its discounts', async () => {
    const items = await load({
      engagements: [enrolment({ id: 'e1', person_id: 'a', discount_minor: 3200, first_discount_minor: 1000 })],
    });
    expect(items).toMatchObject([{ key: 'first:e1', amountMinor: 32000 - 3200 - 1000 }]);
  });

  it('a failed month owes the amount set for that pupil', async () => {
    const items = await load({
      engagements: [
        enrolment({
          id: 'e2',
          person_id: 'b',
          status: 'active',
          billing_status: 'past_due',
          billing_schedule: [{ id: 's2', last_attempt_at: '2026-12-01T05:00:00Z', next_billing_date: '2026-12-01' }],
        }),
      ],
      billing_schedules: [{ id: 's2', engagement_id: 'e2', amount_minor: 25000, amount_note: null }],
    });
    expect(items).toMatchObject([{ key: 'monthly:e2', amountMinor: 25000, since: '2026-12-01T05:00:00Z' }]);
  });

  it('a class place with a payment request is owed through the request only', async () => {
    const items = await load({
      engagements: [enrolment({ id: 'e1', person_id: 'a' })],
      job_payment_requests: [
        {
          ...request({ id: 'r1', person: 'a', amount_minor: 12000 }),
          tenant_id: TENANT,
          engagement_id: 'e1',
        },
      ],
    });
    expect(items.map((i) => [i.key, i.amountMinor])).toEqual([['job:r1', 12000]]);
  });

  it('flags a payment screenshot waiting to be confirmed', async () => {
    const items = await load({
      engagements: [enrolment({ id: 'e1', person_id: 'a' })],
      client_payment_proofs: [
        { engagement_id: 'e1', proof_sent_at: '2026-12-11T09:00:00Z' },
        { engagement_id: 'e9', proof_sent_at: null },
      ],
    });
    expect(items[0].proofSent).toBe(true);
  });

  it('what is left of a month paid in parts is owed (owner, 17 Dec 2026)', async () => {
    const items = await load({
      enrolment_month_balances: [
        {
          tenant_id: TENANT,
          engagement_id: 'e3',
          period: '2026-12',
          due_minor: 19000,
          paid_minor: 10000,
          left_minor: 9000,
          first_paid_at: '2026-12-17T08:00:00Z',
          engagement: { id: 'e3', person_id: 'c', status: 'active', person: { name: 'C' }, offering: ballet },
        },
        {
          tenant_id: TENANT,
          engagement_id: 'e3',
          period: '2026-11',
          due_minor: 19000,
          paid_minor: 19000,
          left_minor: 0,
          first_paid_at: '2026-11-17T08:00:00Z',
          engagement: { id: 'e3', person_id: 'c', status: 'active', person: { name: 'C' }, offering: ballet },
        },
      ],
    });
    expect(items).toMatchObject([{ key: 'part:e3:2026-12', kind: 'month_part', amountMinor: 9000, paidMinor: 10000 }]);
  });

  it('can be narrowed to one client', async () => {
    const items = await load(
      {
        engagements: [enrolment({ id: 'e1', person_id: 'a' }), enrolment({ id: 'e2', person_id: 'b' })],
        job_payment_requests: [
          { ...request({ id: 'r1', person: 'a' }), tenant_id: TENANT },
          { ...request({ id: 'r2', person: 'b' }), tenant_id: TENANT },
        ],
      },
      'b',
    );
    expect(items.map((i) => i.key)).toEqual(['job:r2', 'first:e2']);
  });
});
