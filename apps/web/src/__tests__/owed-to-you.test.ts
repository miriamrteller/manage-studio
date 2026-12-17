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
} from '@/features/finance-admin/lib/owed';
import { payLinkFor } from '@/features/finance-admin/components/OwedItemRow';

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
  discount_minor: 0,
  first_discount_minor: 0,
  discount_lines: [],
  person: { name: over.person_id.toUpperCase() },
  offering: { name: 'Ballet Tuesday', price_minor: 32000, currency: 'ILS' },
  billing_schedule: null,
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
    // Owed since it was sent (else made).
    expect(items[0].since).toBe('2026-11-12T10:00:00Z');
  });

  it('a class place waiting for payment owes its first payment, less discounts', () => {
    const items = owedItemsFrom(
      inputs({ engagements: [engagement({ id: 'e1', person_id: 'a', discount_minor: 3200, first_discount_minor: 1000 })] }),
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ key: 'first:e1', kind: 'class_place', amountMinor: 32000 - 3200 - 1000 });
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

  it('a failed monthly payment owes one month, less the class discount', () => {
    const items = owedItemsFrom(
      inputs({
        engagements: [
          engagement({
            id: 'e2',
            person_id: 'b',
            status: 'active',
            billing_status: 'past_due',
            discount_minor: 2000,
            billing_schedule: [{ last_attempt_at: '2026-12-01T05:00:00Z' }],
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
            request({ id: 'r1', person: 'a', amount_minor: 90000, sent_at: '2026-11-12T10:00:00Z' }),
            request({ id: 'r2', person: 'a', amount_minor: 35000, sent_at: '2026-12-02T10:00:00Z' }),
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
            request({ id: 'r1', person: 'zoe', amount_minor: 1000, sent_at: '2026-11-01T00:00:00Z' }),
            request({ id: 'r2', person: 'amy', amount_minor: 5000, sent_at: '2026-12-01T00:00:00Z' }),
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
