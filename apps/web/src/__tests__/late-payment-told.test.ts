/**
 * A payment that came after its time was taken (1 Jan 2027). The payment is always kept on record;
 * nothing goes back by itself unless the package lets unpaid times go; the studio is always told,
 * clearly; and a failure is saved and tried again every day, never only logged, and never gives
 * money back twice.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

type Row = Record<string, unknown>;
const h = vi.hoisted(() => ({
  asked: [] as string[],
  answer: 'ok' as 'ok' | 'timeout',
  failSave: false,
  failList: false,
  gate: null as null | Promise<void>,
  sent: [] as Array<{ key: string; to: string; body: string }>,
}));

vi.mock('../../../../supabase/functions/_shared/payments/refund-provider.ts', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  // Stands in for the payment provider: every call is money asked to go back.
  executeProviderRefund: async (_s: unknown, p: { provider_payment_ref: string }) => {
    h.asked.push(p.provider_payment_ref);
    if (h.answer === 'timeout') throw new Error('timed out');
  },
}));
vi.mock('../../../../supabase/functions/_shared/enqueue-document.ts', () => ({
  enqueueDocument: async () => ({ queued: true }),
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

import { activateInitialEngagement } from '../../../../supabase/functions/_shared/payments/finalise-payment';
import {
  recordLatePaymentFailure,
  retryFailedLatePayments,
  returnLatePayment,
} from '../../../../supabase/functions/_shared/booking-late-payment';

/** A small database: refund_request_claims has its (tenant, key) primary key, as in the migration. */
function fakeDb(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    let patch: Row | null = null;
    let del = false;
    let slice: [number, number] | null = null;
    const run = () => {
      if (h.failList && table === 'audit_log' && !patch && !del) return { data: null, error: { message: 'list down' } };
      const all = (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
      const found = slice ? all.slice(slice[0], slice[1] + 1) : all;
      if (patch && table === 'payments' && h.failSave && 'refund_amount_minor' in patch) {
        return { data: null, error: { message: 'save failed' } };
      }
      if (patch) for (const r of found) Object.assign(r, patch);
      if (del) tables[table] = (tables[table] ?? []).filter((r) => !found.includes(r));
      return { data: found.map((r) => ({ ...r })), error: null };
    };
    const q: Record<string, unknown> = {
      select: () => q,
      eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
      neq: (k: string, v: unknown) => (filters.push((r) => r[k] !== v), q),
      in: (k: string, v: unknown[]) => {
        const [col, inner] = k.split('->>');
        filters.push((r) => v.includes(inner ? (r[col] as Row | null)?.[inner] : r[k]));
        return q;
      },
      is: (k: string, v: unknown) => (filters.push((r) => (r[k] ?? null) === v), q),
      gte: () => q,
      limit: () => q,
      order: () => q,
      range: (a: number, b: number) => ((slice = [a, b]), q),
      update: (p: Row) => ((patch = p), q),
      delete: () => ((del = true), q),
      insert: (row: Row) => {
        const rows = (tables[table] ??= []);
        if (table === 'refund_request_claims' && rows.some((r) => r.tenant_id === row.tenant_id && r.request_key === row.request_key)) {
          return { ...q, then: (ok: (v: unknown) => void) => ok({ data: null, error: { code: '23505', message: 'duplicate key' } }) };
        }
        const made = { id: `${table}-${rows.length + 1}`, state: 'working', ...row };
        rows.push(made);
        const done = () => Promise.resolve({ data: { ...made }, error: null });
        return { select: () => ({ single: done }), single: done, then: (ok: (v: unknown) => void) => ok({ data: made, error: null }) };
      },
      single: () => { const r = run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error }); },
      maybeSingle: () => { const r = run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error }); },
      then: (ok: (v: unknown) => void, bad?: (e: unknown) => void) => Promise.resolve(run()).then(ok, bad),
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

const T = 't1';
const E = 'e1';
const ids = { tenantId: T, engagementId: E };
function world(releaseUnpaid: boolean): Record<string, Row[]> {
  return {
    engagements: [{ id: E, tenant_id: T, person_id: 'p1', offering_id: 'o1', status: 'cancelled',
      cancellation_reason: releaseUnpaid ? 'unpaid_released' : 'slot_taken_on_payment',
      booked_starts_at: '2027-02-01T08:00:00Z', booked_ends_at: '2027-02-01T08:20:00Z' }],
    offerings: [{ id: 'o1', name: 'Call', booking_texts: null, release_unpaid: releaseUnpaid }],
    tenants: [{ id: T, name: 'Studio', currency: 'ILS', language_default: 'en', subdomain: 's' }],
    payments: [{ id: '00000000-0000-4000-8000-0000000000a1', tenant_id: T, engagement_id: E, status: 'succeeded',
      charge_type: 'initial', provider: 'takbull', provider_payment_ref: 'card-1', total_amount_minor: 4900,
      refund_amount_minor: 0, currency: 'ILS' }],
    platform_payments: [],
    refund_request_claims: [],
    audit_log: [],
  };
}

beforeEach(() => {
  vi.stubEnv('APP_ROOT_DOMAIN', 'opalswift.com');
  h.asked.length = 0;
  h.sent.length = 0;
  h.answer = 'ok';
  h.failSave = false;
  h.failList = false;
});

it('a package that keeps unpaid times: the payment is kept, and only the studio is told, clearly', async () => {
  const db = world(false);
  await returnLatePayment(fakeDb(db), ids);
  expect(h.asked).toEqual([]);
  expect(db.payments[0].refund_amount_minor).toBe(0);
  expect(h.sent.map((m) => m.to)).toEqual(['studio@x.test']);
  expect(h.sent[0].key).toBe(`late_payment_kept_studio:${E}:studio@x.test`);
  expect(h.sent[0].body).toMatch(/wasn't confirmed/);
  expect(h.sent[0].body).toMatch(/has been kept\. Please get in touch to offer another time, or give it back/);
});

it('a package that lets unpaid times go: the money goes back and both sides are told, as before', async () => {
  await returnLatePayment(fakeDb(world(true)), ids);
  expect(h.asked).toEqual(['card-1']);
  expect(h.sent.map((m) => m.to).sort()).toEqual(['client@x.test', 'studio@x.test']);
});

it('run again, nothing is given back or sent twice', async () => {
  for (const release of [false, true]) {
    h.sent.length = 0;
    h.asked.length = 0;
    const db = world(release);
    await returnLatePayment(fakeDb(db), ids);
    const sent = h.sent.length;
    await returnLatePayment(fakeDb(db), ids);
    expect(h.sent.length).toBe(sent);
    expect(h.asked.length).toBe(release ? 1 : 0);
  }
});

it('a failure is saved, and the daily run finishes it without giving anything back twice', async () => {
  for (const release of [false, true]) {
    h.sent.length = 0;
    h.asked.length = 0;
    const db = world(release);
    const svc = fakeDb(db) as unknown as { from: (t: string) => unknown };
    const real = svc.from;
    let down = true;
    svc.from = (t: string) => (down && t === 'tenants'
      ? { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: null, error: { message: 'down' } }) }) }) }
      : real(t));
    await expect(returnLatePayment(svc as unknown as SupabaseClient, ids)).rejects.toThrow(/Could not read the studio/);
    expect(h.asked).toEqual([]);
    await recordLatePaymentFailure(svc as unknown as SupabaseClient, { ...ids, message: 'down' });
    expect(db.audit_log.map((r) => r.action)).toEqual(['late_payment_return_failed']);
    down = false;
    const svcOk = svc as unknown as SupabaseClient;
    expect(await retryFailedLatePayments(svcOk)).toEqual({ tried: 1, failed: 0 });
    // The next day's run again: nothing new.
    expect(await retryFailedLatePayments(svcOk)).toEqual({ tried: 1, failed: 0 });
    expect(h.asked.length).toBe(release ? 1 : 0);
    expect(h.sent.some((m) => m.to === 'studio@x.test')).toBe(true);
  }
});

it('an unclear refund: the daily run never asks the provider again, and the studio is told to check', async () => {
  const db = world(true);
  h.answer = 'timeout';
  await returnLatePayment(fakeDb(db), ids);
  expect(h.asked).toEqual(['card-1']);
  expect(h.sent.find((m) => m.to === 'studio@x.test')!.body).toMatch(/couldn't confirm it went through/);
  h.answer = 'ok';
  await recordLatePaymentFailure(fakeDb(db), { ...ids, message: 'x' });
  await retryFailedLatePayments(fakeDb(db));
  expect(h.asked).toEqual(['card-1']);
});

it('a late payment is never lost: the daily run finds it from the booking note alone, even when no failure was saved', async () => {
  for (const release of [false, true]) {
    h.sent.length = 0;
    h.asked.length = 0;
    const db = world(release);
    // What finalise writes before it asks for the money to go back; the run stopped straight after.
    db.audit_log.push({ id: 'a1', tenant_id: T, action: 'payment_activation_skipped', entity_type: 'engagement',
      entity_id: E, after_state: { reason: release ? 'time_passed' : 'slot_taken' } });
    expect(await retryFailedLatePayments(fakeDb(db))).toEqual({ tried: 1, failed: 0 });
    expect(h.asked.length).toBe(release ? 1 : 0);
    expect(h.sent.some((m) => m.to === 'studio@x.test')).toBe(true);
  }
});

it('the daily run leaves alone a paid booking that was cancelled for another reason', async () => {
  const db = world(true);
  db.engagements[0].cancellation_reason = 'client_cancelled';
  db.audit_log.push({ id: 'a1', tenant_id: T, action: 'payment_activation_skipped', entity_type: 'engagement',
    entity_id: E, after_state: { reason: 'terminal_status', status: 'cancelled' } });
  expect(await retryFailedLatePayments(fakeDb(db))).toEqual({ tried: 0, failed: 0 });
  expect(h.asked).toEqual([]);
  expect(h.sent).toEqual([]);
});

it('the daily run reads every page of late payments', async () => {
  const db = world(false);
  for (let i = 0; i < 501; i++) {
    db.audit_log.push({ id: `a${i}`, tenant_id: T, action: 'payment_activation_skipped', entity_type: 'engagement',
      entity_id: i === 500 ? E : `other-${i}`, after_state: { reason: 'slot_taken' } });
  }
  const r = await retryFailedLatePayments(fakeDb(db));
  expect(r.tried).toBe(501);
  expect(h.sent.some((m) => m.key === `late_payment_kept_studio:${E}:studio@x.test`)).toBe(true);
});

it('not being able to list them is never "nothing to do": the daily run says so', async () => {
  h.failList = true;
  await expect(retryFailedLatePayments(fakeDb(world(true)))).rejects.toThrow(/Could not list the late payments/);
});

it('a second payment notice for a booking already set aside because its time was taken sorts the money out again', async () => {
  const db = world(false);
  const r = await activateInitialEngagement(fakeDb(db), T, E);
  expect(r).toMatchObject({ status: 'cancelled', skipped: true, timeGone: true });
  expect(db.audit_log).toMatchObject([{ action: 'payment_activation_skipped', after_state: { reason: 'slot_taken' } }]);
  // Any other cancelled booking: kept as it is, and never sent to be refunded.
  const other = world(false);
  other.engagements[0].cancellation_reason = 'client_cancelled';
  expect((await activateInitialEngagement(fakeDb(other), T, E)).timeGone).toBeUndefined();
});
