/**
 * A payment that came after its time was taken (1 Jan 2027). The money is always kept on record;
 * nothing goes back by itself unless the package lets unpaid times go; the studio is always told;
 * and a failure is saved and tried again every day, never only logged.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

type Row = Record<string, unknown>;
const h = vi.hoisted(() => ({
  sent: [] as Array<{ key: string; to: string; body: string }>,
  refunds: [] as string[],
  failRead: '' as string,
}));

vi.mock('../../../../supabase/functions/_shared/logged-announcement.ts', () => ({
  sendLoggedAnnouncement: async (_s: unknown, m: { key: string; to: string; body: string }) => {
    if (!h.sent.some((x) => x.key === m.key)) h.sent.push({ key: m.key, to: m.to, body: m.body });
    return true;
  },
}));
vi.mock('../../../../supabase/functions/_shared/enrolment-recipient.ts', () => ({
  resolveEnrolmentNotificationRecipient: async () => ({ email: 'client@x.test', name: 'Client', personId: 'p1' }),
  resolveTenantAdminNotificationEmails: async () => ['studio@x.test'],
}));
vi.mock('../../../../supabase/functions/_shared/resolve-email-language.ts', () => ({
  resolveEmailLanguage: async () => 'en',
}));
vi.mock('../../../../supabase/functions/_shared/payments/refund-payment.ts', () => ({
  REFUNDABLE_PAYMENT_STATUSES: ['succeeded', 'partially_refunded'],
  refundPayment: async (_s: unknown, row: Row) => {
    h.refunds.push(row.id as string);
    row.refund_amount_minor = row.total_amount_minor;
    return { ok: true, amountMinor: row.total_amount_minor };
  },
}));

import {
  recordLatePaymentFailure,
  retryFailedLatePayments,
  returnLatePayment,
} from '../../../../supabase/functions/_shared/booking-late-payment';

function fakeService(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    const rows = () => (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
    const failed = () => (h.failRead === table ? { message: 'down' } : null);
    const q: Record<string, unknown> = {
      select: () => q,
      eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
      neq: (k: string, v: unknown) => (filters.push((r) => r[k] !== v), q),
      in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
      gte: () => q,
      limit: () => q,
      insert: (row: Row) => ((tables[table] ??= []).push(row), Promise.resolve({ error: null })),
      single: () => Promise.resolve({ data: failed() ? null : rows()[0] ?? null, error: failed() }),
      maybeSingle: () => Promise.resolve({ data: failed() ? null : rows()[0] ?? null, error: failed() }),
      then: (ok: (v: unknown) => void) => ok({ data: failed() ? null : rows(), error: failed() }),
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

const T = 't1';
const E = 'e1';
function world(releaseUnpaid: boolean): Record<string, Row[]> {
  return {
    engagements: [{ id: E, tenant_id: T, person_id: 'p1', offering_id: 'o1', status: 'cancelled',
      booked_starts_at: '2027-02-01T08:00:00Z', booked_ends_at: '2027-02-01T08:20:00Z' }],
    offerings: [{ id: 'o1', name: 'Call', booking_texts: null, release_unpaid: releaseUnpaid }],
    tenants: [{ id: T, name: 'Studio', currency: 'ILS', language_default: 'en', subdomain: 's' }],
    payments: [{ id: 'pay1', tenant_id: T, engagement_id: E, status: 'succeeded', charge_type: 'initial',
      total_amount_minor: 4900, refund_amount_minor: 0, currency: 'ILS', provider: 'takbull', provider_payment_ref: 'r1' }],
    platform_payments: [],
    audit_log: [],
  };
}

beforeEach(() => {
  vi.stubEnv('APP_ROOT_DOMAIN', 'opalswift.com');
  h.sent.length = 0;
  h.refunds.length = 0;
  h.failRead = '';
});

it('a package that keeps unpaid times: the payment is kept and the studio is told clearly', async () => {
  const w = world(false);
  await returnLatePayment(fakeService(w), { tenantId: T, engagementId: E });
  expect(h.refunds).toEqual([]);
  expect(w.payments[0].refund_amount_minor).toBe(0);
  expect(h.sent.map((m) => m.to)).toEqual(['studio@x.test']);
  expect(h.sent[0].key).toBe(`late_payment_kept_studio:${E}:studio@x.test`);
  expect(h.sent[0].body).toMatch(/wasn't confirmed/);
  expect(h.sent[0].body).toMatch(/has been kept/);
});

it('a package that lets unpaid times go: the money goes back and both sides are told, as before', async () => {
  const w = world(true);
  await returnLatePayment(fakeService(w), { tenantId: T, engagementId: E });
  expect(h.refunds).toEqual(['pay1']);
  expect(h.sent.map((m) => m.to).sort()).toEqual(['client@x.test', 'studio@x.test']);
});

it('run again, nothing is refunded or sent twice', async () => {
  for (const release of [false, true]) {
    h.sent.length = 0;
    h.refunds.length = 0;
    const w = world(release);
    const svc = fakeService(w);
    await returnLatePayment(svc, { tenantId: T, engagementId: E });
    const first = h.sent.length;
    await returnLatePayment(svc, { tenantId: T, engagementId: E });
    expect(h.sent.length).toBe(first);
    expect(h.refunds.length).toBe(release ? 1 : 0);
  }
});

it('a failed read stops with an error, never "nothing was paid"', async () => {
  for (const table of ['engagements', 'offerings', 'payments', 'tenants']) {
    for (const release of [false, true]) {
      h.failRead = table;
      await expect(returnLatePayment(fakeService(world(release)), { tenantId: T, engagementId: E })).rejects.toThrow();
    }
  }
  expect(h.sent).toEqual([]);
  expect(h.refunds).toEqual([]);
});

it('a failure is saved and the daily run finishes it', async () => {
  const w = world(false);
  const svc = fakeService(w);
  h.failRead = 'payments';
  await expect(returnLatePayment(svc, { tenantId: T, engagementId: E })).rejects.toThrow();
  await recordLatePaymentFailure(svc, { tenantId: T, engagementId: E, message: 'down' });
  expect(w.audit_log.map((r) => r.action)).toEqual(['late_payment_return_failed']);
  h.failRead = '';
  expect(await retryFailedLatePayments(svc)).toEqual({ tried: 1, failed: 0 });
  expect(h.sent.map((m) => m.to)).toEqual(['studio@x.test']);
});
