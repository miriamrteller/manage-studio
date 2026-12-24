/**
 * Bug 24 Dec 2026 (workflow audit): Owed to you said a payment due was owed "since" the last time
 * it was sent, so a balance due on 20 Dec showed "since 24 Dec" after one reminder and
 * "Oldest first" sorted it wrongly. Now "since" is when it was asked for, or when it fell due if
 * that came first, and a reminder never moves it.
 * Run: pnpm -C apps/web test owed-since-moves-with-reminders
 */
import { describe, expect, it } from 'vitest';
import { owedItemsFrom, requestOwedSince, type OwedRequestRow } from '@shared/owed';

const row = (over: Partial<OwedRequestRow>): OwedRequestRow => ({
  id: 'r1', label: 'Balance', amount_minor: 50000, currency: 'ILS', status: 'sent',
  due_date: '2026-12-20', sent_at: '2026-12-24T09:00:00Z', created_at: '2026-12-01T10:00:00Z',
  public_token: 't', class_card_id: null, shop_order_id: null,
  engagement: { id: 'e1', person_id: 'p1', person: { name: 'A' }, offering: { name: 'Facial' } },
  ...over,
});

describe('owed since never moves with a reminder', () => {
  it('a reminder sent later does not change when it was owed from', () => {
    const before = owedItemsFrom({ requests: [row({ sent_at: '2026-12-01T10:00:00Z' })], engagements: [], engagementsWithRequests: new Set(), photoOrderRequests: new Set(), proofs: new Set(), defaultCurrency: 'ILS' });
    const after = owedItemsFrom({ requests: [row({ sent_at: '2026-12-24T09:00:00Z' })], engagements: [], engagementsWithRequests: new Set(), photoOrderRequests: new Set(), proofs: new Set(), defaultCurrency: 'ILS' });
    expect(after[0].since).toBe(before[0].since);
    expect(after[0].since).toBe('2026-12-01T10:00:00Z');
  });

  it('a payment that fell due before it was asked for is owed from the day it fell due', () => {
    expect(requestOwedSince({ due_date: '2026-11-20', created_at: '2026-12-01T10:00:00Z' })).toBe('2026-11-20');
  });
});
