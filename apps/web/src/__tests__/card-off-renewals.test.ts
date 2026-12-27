/**
 * Owner, 24 Dec 2026: when a studio turns "Card (online)" off, monthly renewals stop charging
 * cards clients already saved. The month isn't lost: it stays owed on the plan (the plan doesn't
 * move on), with no failed payment and no reminders. Turning card back on never charges the
 * missed months at once: a month before this one that was never tried stays owed for the studio
 * to collect, and only the current month is charged to the card.
 * Fakes only; no provider or database calls. Run: pnpm -C apps/web test card-off-renewals
 */
import { describe, it, expect } from 'vitest';
import { makeGrowFakeService } from './helpers/growFakeService';
import { processBillingSchedule } from '../../../../supabase/functions/_shared/payments/renewal-billing.ts';

const TENANT = 'tenant-1';
const ENGAGEMENT = { id: 'eng-1', person_id: 'person-1', offering_id: 'off-1', billing_account_id: 'ba-1' };

function studio(o: { takesCards: boolean; due: string }) {
  return makeGrowFakeService({
    tables: {
      billing_schedules: [{
        id: 'sched-1', tenant_id: TENANT, engagement_id: ENGAGEMENT.id, billing_account_id: 'ba-1',
        next_billing_date: o.due, next_attempt_at: null, attempt_count: 0, last_error: null, status: 'active',
      }],
      engagements: [{ ...ENGAGEMENT, tenant_id: TENANT, status: 'active', provider_customer_ref: null }],
      offerings: [{ id: 'off-1', price_minor: 35000, currency: 'ILS', billing_mode: 'recurring' }],
      tenants: [{ id: TENANT, currency: 'ILS', payment_provider: 'grow', takes_cards: o.takesCards }],
      people: [{ id: 'person-1', account_id: 'acct-1' }],
      payments: [
        { id: 'pay-0', engagement_id: ENGAGEMENT.id, charge_type: 'initial', status: 'succeeded', provider: 'grow', created_at: '2026-11-01' },
      ],
      // The client saved a card.
      payment_method_tokens: [
        { id: 'tok-1', billing_account_id: 'ba-1', provider: 'grow', provider_token: 'tok', is_default: true, revoked_at: null },
      ],
    },
  });
}

const run = (service: never, due: string) =>
  processBillingSchedule(
    service,
    { id: 'sched-1', tenant_id: TENANT, engagement_id: ENGAGEMENT.id, billing_account_id: 'ba-1', attempt_count: 0, next_billing_date: due },
    '2026-12',
  );

describe('Card (online) off: saved cards are not charged, and the month stays owed', () => {
  it('card off: no charge, the plan stays on December (owed), no failed payment, looked at next month', async () => {
    const { service, tables } = studio({ takesCards: false, due: '2026-12-01' });
    expect(await run(service as never, '2026-12-01')).toEqual({ outcome: 'skipped' });
    expect(tables.billing_schedules[0]).toMatchObject({
      next_billing_date: '2026-12-01',
      attempt_count: 0,
      last_error: null,
      next_attempt_at: '2027-01-01T06:00:00.000Z',
    });
    expect(tables.payments).toHaveLength(1);
  });

  it('card back on: a month missed while it was off is not charged now (no catch-up)', async () => {
    const { service, tables } = studio({ takesCards: true, due: '2026-11-01' });
    expect(await run(service as never, '2026-11-01')).toEqual({ outcome: 'skipped' });
    expect(tables.billing_schedules[0]).toMatchObject({ next_billing_date: '2026-11-01', attempt_count: 0, last_error: null });
    expect(tables.payments).toHaveLength(1);
  });
});
