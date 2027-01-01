/**
 * A late payment is given back once, never twice (bug 1 Jan 2027). refundBooking asked the payment
 * provider with no key, and a failed save of the refunded amount was passed over, so two payment
 * notices at once, or a try after a failed save, gave the money back again.
 *
 * Now the payment's own id is claimed as the refund key before the provider is asked (the same key
 * a full refund from the studio's Refund button uses). A claim that is being worked on, or ended
 * unclear, is never asked again: the studio is told to check.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

type Row = Record<string, unknown>;
const h = vi.hoisted(() => ({
  asked: [] as string[],
  answer: 'ok' as 'ok' | 'timeout' | 'refused',
  failSave: false,
  gate: null as null | Promise<void>,
}));

vi.mock('../../../../supabase/functions/_shared/payments/refund-provider.ts', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  // Stands in for the payment provider: every call is money asked to go back.
  executeProviderRefund: async (_s: unknown, p: { provider_payment_ref: string }) => {
    h.asked.push(p.provider_payment_ref);
    if (h.gate) await h.gate;
    if (h.answer === 'timeout') throw new Error('timed out');
    if (h.answer === 'refused') {
      const { RefundNotMadeError } = await import('../../../../supabase/functions/_shared/payments/refund-errors');
      throw new RefundNotMadeError('takbull', 'Takbull said no');
    }
  },
}));
vi.mock('../../../../supabase/functions/_shared/enqueue-document.ts', () => ({
  enqueueDocument: async () => ({ queued: true }),
}));

import { refundBooking } from '../../../../supabase/functions/_shared/payments/refund-booking';

/** A small database: refund_request_claims has its (tenant, key) primary key, as in the migration. */
function fakeDb(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    let patch: Row | null = null;
    let del = false;
    const run = () => {
      const found = (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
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
      in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
      is: (k: string, v: unknown) => (filters.push((r) => (r[k] ?? null) === v), q),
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
const ids = { tenantId: T, engagementId: E, reason: 'Paid after the time was let go' };
function world(): Record<string, Row[]> {
  return {
    engagements: [{ id: E, tenant_id: T, status: 'cancelled', cancellation_reason: 'unpaid_released' }],
    payments: [{ id: '00000000-0000-4000-8000-0000000000a1', tenant_id: T, engagement_id: E, status: 'succeeded',
      charge_type: 'initial', provider: 'takbull', provider_payment_ref: 'card-1', total_amount_minor: 4900,
      refund_amount_minor: 0, currency: 'ILS' }],
    platform_payments: [],
    refund_request_claims: [],
    audit_log: [],
  };
}

beforeEach(() => {
  h.asked.length = 0;
  h.answer = 'ok';
  h.failSave = false;
  h.gate = null;
});

it('gives a late payment back once', async () => {
  const db = world();
  const r = await refundBooking(fakeDb(db), ids);
  expect([r.refundedMinor, r.uncertainMinor]).toEqual([4900, 0]);
  expect(h.asked).toEqual(['card-1']);
  // Asked again (a second notice, the next day): nothing left, never asked again.
  const again = await refundBooking(fakeDb(db), ids);
  expect(again.refundedMinor + again.leftForStudioMinor).toBe(0);
  expect(h.asked).toEqual(['card-1']);
});

it('two notices at the same moment: the provider is asked once, and the second says "check"', async () => {
  const db = world();
  let open!: () => void;
  h.gate = new Promise((r) => (open = r));
  const first = refundBooking(fakeDb(db), ids);
  await new Promise((r) => setTimeout(r, 0));
  const second = await refundBooking(fakeDb(db), ids);
  open();
  const one = await first;
  expect(h.asked).toEqual(['card-1']);
  expect(one.refundedMinor).toBe(4900);
  expect([second.refundedMinor, second.uncertainMinor]).toEqual([0, 4900]);
});

it('an answer that was lost, or a refund made but not saved: never asked again, the studio checks', async () => {
  for (const lost of ['timeout', 'save'] as const) {
    h.asked.length = 0;
    h.answer = lost === 'timeout' ? 'timeout' : 'ok';
    h.failSave = lost === 'save';
    const db = world();
    const r = await refundBooking(fakeDb(db), ids);
    expect(h.asked).toEqual(['card-1']);
    expect(r.uncertainMinor).toBe(4900);
    expect(db.refund_request_claims[0].state).toBe('unsure');
    // The next try, with everything working: still never asked again.
    h.answer = 'ok';
    h.failSave = false;
    const again = await refundBooking(fakeDb(db), ids);
    expect(h.asked).toEqual(['card-1']);
    expect(again.uncertainMinor).toBe(4900);
  }
});

it('a failed read gives nothing back and says so', async () => {
  const db = world();
  const svc = fakeDb(db) as unknown as { from: (t: string) => unknown };
  const real = svc.from;
  svc.from = (t: string) => (t === 'payments'
    ? { ...(real(t) as object), select: () => ({ eq: () => ({ eq: () => ({ in: () => ({ neq: () => Promise.resolve({ data: null, error: { message: 'down' } }) }) }) }) }) }
    : real(t));
  await expect(refundBooking(svc as unknown as SupabaseClient, ids)).rejects.toThrow(/Could not read what was paid/);
  expect(h.asked).toEqual([]);
});

it('a late payment on a booking that was kept or brought back is never given back', async () => {
  vi.doMock('../../../../supabase/functions/_shared/logged-announcement.ts', () => ({ sendLoggedAnnouncement: async () => true }));
  const { returnLatePayment } = await import('../../../../supabase/functions/_shared/booking-late-payment');
  for (const status of ['active', 'pending_payment', 'pending_waiver']) {
    const db = world();
    Object.assign(db.engagements[0], { status, cancellation_reason: null, booked_starts_at: '2027-02-01T08:00:00Z', offering_id: 'o1' });
    db.offerings = [{ id: 'o1', release_unpaid: true }];
    await returnLatePayment(fakeDb(db), { tenantId: T, engagementId: E });
    expect(h.asked).toEqual([]);
    expect(db.refund_request_claims).toEqual([]);
  }
});

it('a clear "no" from the provider frees the claim, so the refund can be pressed or tried again', async () => {
  const db = world();
  h.answer = 'refused';
  const r = await refundBooking(fakeDb(db), ids);
  expect(h.asked).toEqual(['card-1']);
  // No money moved: it is the studio's to give back, and not "check first".
  expect([r.refundedMinor, r.leftForStudioMinor, r.uncertainMinor]).toEqual([0, 4900, 0]);
  expect(db.refund_request_claims).toEqual([]);
  // Tried again once the provider can do it: asked again, and given back.
  h.answer = 'ok';
  const again = await refundBooking(fakeDb(db), ids);
  expect(h.asked).toEqual(['card-1', 'card-1']);
  expect(again.refundedMinor).toBe(4900);
});

it('after an earlier part refund, the rest can still be given back', async () => {
  const db = world();
  // The studio gave 1,000 back earlier with the Refund button's own key.
  Object.assign(db.payments[0], { status: 'partially_refunded', refund_amount_minor: 1000 });
  db.refund_request_claims.push({ tenant_id: T, request_key: '11111111-1111-4111-8111-111111111111',
    original_payment_id: db.payments[0].id, state: 'done' });
  const r = await refundBooking(fakeDb(db), ids);
  expect(h.asked).toEqual(['card-1']);
  expect([r.refundedMinor, r.uncertainMinor]).toEqual([3900, 0]);
});
