/**
 * The Refund button, pressed for real (1 Jan 2027, from the reads of #1426 and #1431): a double
 * press, a retry, the payment changing between the read and the claim, a part refund with no key,
 * and a refund that stopped before it finished (the daily run). Runs processRefundRequest and
 * tellStuckRefunds against a small database with the same unique rules as the migrations; the
 * payment provider is stood in for, and counts every time money is asked to go back.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

type Row = Record<string, unknown>;
const h = vi.hoisted(() => ({
  adminsFail: false,
  asked: [] as number[],
  answer: 'ok' as 'ok' | 'timeout',
  gate: null as null | Promise<void>,
  failRefundRow: false,
  sent: [] as Array<{ to: string; subject: string; body: string }>,
  sendFails: false,
}));

vi.mock('../../../../supabase/functions/_shared/payments/refund-provider.ts', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  executeProviderRefund: async (_s: unknown, _p: unknown, amountMinor: number) => {
    h.asked.push(amountMinor);
    if (h.gate) await h.gate;
    if (h.answer === 'timeout') throw new Error('timed out');
  },
}));
vi.mock('../../../../supabase/functions/_shared/enqueue-document.ts', () => ({
  enqueueDocument: async () => ({ queued: true }),
}));
vi.mock('../../../../supabase/functions/_shared/enrolment-recipient.ts', () => ({
  resolveEnrolmentNotificationRecipient: async () => ({ email: 'client@example.test', name: 'Client A', personId: 'p1' }),
  readTenantAdminNotificationEmails: async () => {
    if (h.adminsFail) throw new Error("Could not read the studio's admins: broken");
    return ['studio@example.test'];
  },
}));
vi.mock('../../../../supabase/functions/_shared/logged-announcement.ts', () => ({
  sendLoggedAnnouncementOnce: async (_s: unknown, p: { key: string; to: string; subject: string; body: string }) => {
    if (h.sendFails) return 'failed';
    if (h.sent.some((m) => (m as unknown as { key: string }).key === p.key)) return 'already';
    h.sent.push({ ...p } as never);
    return 'sent';
  },
}));

import { processRefundRequest, REFRESH_MESSAGE, CHANGED_MESSAGE } from '../../../../supabase/functions/_shared/payments/process-refund-request';
import { tellStuckRefunds } from '../../../../supabase/functions/_shared/payments/stuck-refunds';

const T = 't1';
const PAY = '00000000-0000-4000-8000-0000000000a1';
const KEY_A = '00000000-0000-4000-8000-00000000000a';
const KEY_B = '00000000-0000-4000-8000-00000000000b';
const ctx = { tenantId: T, userId: 'admin-1' };

const hooks: { afterFirstRead?: () => void } = {};
/** refund_request_claims: (tenant, key) primary key and one working claim per payment; payments: unique record_request_key. */
function fakeDb(tables: Record<string, Row[]>) {
  let paymentReads = 0;
  const from = (table: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    let patch: Row | null = null;
    let del = false;
    const run = () => {
      const found = (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
      if (patch) for (const r of found) Object.assign(r, patch);
      if (del) tables[table] = (tables[table] ?? []).filter((r) => !found.includes(r));
      return { data: found.map((r) => ({ ...r })), error: null };
    };
    const one = () => {
      if (table === 'payments' && !patch && filters.length === 2) {
        paymentReads += 1;
        if (paymentReads === 2) hooks.afterFirstRead?.();
      }
      const r = run();
      return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error });
    };
    const fail = (code: string, message: string) => ({
      select: () => ({ single: () => Promise.resolve({ data: null, error: { code, message } }) }),
      then: (ok: (v: unknown) => void) => ok({ data: null, error: { code, message } }),
    });
    const q: Record<string, unknown> = {
      select: () => q,
      eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
      neq: (k: string, v: unknown) => (filters.push((r) => r[k] !== v), q),
      in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
      lt: (k: string, v: string) => (filters.push((r) => String(r[k]) < v), q),
      order: () => q,
      range: () => q,
      update: (p: Row) => ((patch = p), q),
      delete: () => ((del = true), q),
      insert: (row: Row) => {
        const rows = (tables[table] ??= []);
        if (table === 'refund_request_claims') {
          if (rows.some((r) => r.tenant_id === row.tenant_id && r.request_key === row.request_key)) return fail('23505', 'duplicate key refund_request_claims_pkey');
          if (rows.some((r) => r.original_payment_id === row.original_payment_id && r.state === 'working')) {
            return fail('23505', 'duplicate key refund_request_claims_one_working_per_payment');
          }
        }
        if (table === 'payments' && row.charge_type === 'refund') {
          if (h.failRefundRow) return fail('XX000', 'insert failed');
          if (row.record_request_key && rows.some((r) => r.record_request_key === row.record_request_key)) {
            return fail('23505', 'duplicate key payments_record_request_key');
          }
        }
        const made = { id: `${table}-${rows.length + 1}`, state: 'working', created_at: new Date().toISOString(), ...row };
        rows.push(made);
        const done = () => Promise.resolve({ data: { ...made }, error: null });
        return { select: () => ({ single: done }), single: done, then: (ok: (v: unknown) => void) => ok({ data: made, error: null }) };
      },
      single: one,
      maybeSingle: one,
      then: (ok: (v: unknown) => void, bad?: (e: unknown) => void) => Promise.resolve(run()).then(ok, bad),
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

function world(): Record<string, Row[]> {
  return {
    payments: [{ id: PAY, tenant_id: T, person_id: 'p1', status: 'succeeded', charge_type: 'initial', provider: 'takbull',
      provider_payment_ref: 'card-1', total_amount_minor: 10000, refund_amount_minor: 0, currency: 'ILS' }],
    refund_request_claims: [],
    audit_log: [],
    job_payment_requests: [],
    tenants: [{ id: T, name: 'Studio', currency: 'ILS', language_default: 'en' }],
  };
}
const refunds = (db: Record<string, Row[]>) => db.payments.filter((p) => p.charge_type === 'refund');

beforeEach(() => {
  h.asked.length = 0;
  h.answer = 'ok';
  h.gate = null;
  h.failRefundRow = false;
  h.sent.length = 0;
  h.sendFails = false;
  h.adminsFail = false;
  hooks.afterFirstRead = undefined;
});

describe('process-refund: presses', () => {
  it('the normal way: a part refund with its key gives back that amount once', async () => {
    const db = world();
    const r = await processRefundRequest(fakeDb(db), ctx, { payment_id: PAY, amount_minor: 3000, request_key: KEY_A });
    expect(r).toMatchObject({ status: 200, body: { ok: true } });
    expect(h.asked).toEqual([3000]);
    expect(db.payments[0]).toMatchObject({ status: 'partially_refunded', refund_amount_minor: 3000 });
    expect(db.refund_request_claims[0]).toMatchObject({ state: 'done' });
  });

  it('a double press (two at once, same key) gives back once', async () => {
    const db = world();
    const service = fakeDb(db);
    let open!: () => void;
    h.gate = new Promise((ok) => (open = ok));
    const first = processRefundRequest(service, ctx, { payment_id: PAY, amount_minor: 3000, request_key: KEY_A });
    await new Promise((ok) => setTimeout(ok, 0));
    const second = await processRefundRequest(service, ctx, { payment_id: PAY, amount_minor: 3000, request_key: KEY_A });
    open();
    expect(await first).toMatchObject({ status: 200 });
    expect('status' in second && [200, 409].includes(second.status)).toBe(true);
    expect(h.asked).toEqual([3000]);
    expect(refunds(db)).toHaveLength(1);
  });

  it('a retry after it finished (same key) answers with the refund made, and asks nothing', async () => {
    const db = world();
    const service = fakeDb(db);
    const first = await processRefundRequest(service, ctx, { payment_id: PAY, amount_minor: 3000, request_key: KEY_A });
    const again = await processRefundRequest(service, ctx, { payment_id: PAY, amount_minor: 3000, request_key: KEY_A });
    expect(again).toMatchObject({ status: 200, body: { alreadyRecorded: true, refundPaymentId: (first as { body: Row }).body.refundPaymentId } });
    expect(h.asked).toEqual([3000]);
  });

  it('a retry after an unclear answer is never sent again', async () => {
    const db = world();
    const service = fakeDb(db);
    h.answer = 'timeout';
    await processRefundRequest(service, ctx, { payment_id: PAY, amount_minor: 3000, request_key: KEY_A });
    h.answer = 'ok';
    const again = await processRefundRequest(service, ctx, { payment_id: PAY, amount_minor: 3000, request_key: KEY_A });
    expect(again).toMatchObject({ status: 409, body: { code: 'refund_unsure' } });
    expect(h.asked).toEqual([3000]);
  });

  it('the payment changed between the read and the claim: the refund works from now', async () => {
    const db = world();
    hooks.afterFirstRead = () => Object.assign(db.payments[0], { status: 'partially_refunded', refund_amount_minor: 8000 });
    const r = await processRefundRequest(fakeDb(db), ctx, { payment_id: PAY, request_key: KEY_A });
    expect(r).toMatchObject({ status: 200 });
    expect(h.asked).toEqual([2000]);
    expect(db.payments[0]).toMatchObject({ status: 'refunded', refund_amount_minor: 10000 });
  });

  it('another refund finished just before: a kind "it changed" answer, not "not refundable"', async () => {
    const db = world();
    hooks.afterFirstRead = () => Object.assign(db.payments[0], { status: 'refunded', refund_amount_minor: 10000 });
    const r = await processRefundRequest(fakeDb(db), ctx, { payment_id: PAY, amount_minor: 3000, request_key: KEY_A });
    expect(r).toEqual({ status: 409, body: { error: CHANGED_MESSAGE, code: 'payment_changed' } });
    expect(h.asked).toEqual([]);
    expect(db.refund_request_claims).toEqual([]);
  });

  it('refused: a part refund with no key (an old page) asks nothing and says to refresh', async () => {
    const db = world();
    const r = await processRefundRequest(fakeDb(db), ctx, { payment_id: PAY, amount_minor: 3000 });
    expect(r).toEqual({ status: 400, body: { error: REFRESH_MESSAGE, code: 'refund_needs_key' } });
    expect(h.asked).toEqual([]);
    expect(db.refund_request_claims).toEqual([]);
  });

  it('a full refund with no key is claimed by the payment id, once', async () => {
    const db = world();
    const service = fakeDb(db);
    await processRefundRequest(service, ctx, { payment_id: PAY });
    await processRefundRequest(service, ctx, { payment_id: PAY });
    expect(h.asked).toEqual([10000]);
    expect(db.refund_request_claims[0]).toMatchObject({ request_key: PAY, state: 'done' });
  });

  it('two different part refunds at once: the second waits, never two at the same time', async () => {
    const db = world();
    const service = fakeDb(db);
    let open!: () => void;
    h.gate = new Promise((ok) => (open = ok));
    const first = processRefundRequest(service, ctx, { payment_id: PAY, amount_minor: 3000, request_key: KEY_A });
    await new Promise((ok) => setTimeout(ok, 0));
    const second = await processRefundRequest(service, ctx, { payment_id: PAY, amount_minor: 3000, request_key: KEY_B });
    open();
    await first;
    expect(second).toMatchObject({ status: 409, body: { code: 'refund_busy' } });
    expect(h.asked).toEqual([3000]);
  });

  it('a failure: made but its refund row not saved is "may already have been made", and stays claimed', async () => {
    const db = world();
    h.failRefundRow = true;
    const r = await processRefundRequest(fakeDb(db), ctx, { payment_id: PAY, amount_minor: 3000, request_key: KEY_A });
    expect(r).toMatchObject({ status: 409, body: { code: 'refund_unsure' } });
    expect(db.refund_request_claims[0]).toMatchObject({ state: 'unsure' });
  });
});

describe('the daily run: refunds that stopped before they finished', () => {
  const old = new Date(Date.now() - 60 * 60_000).toISOString();
  const stuck = (db: Record<string, Row[]>) =>
    db.refund_request_claims.push({ tenant_id: T, request_key: KEY_A, original_payment_id: PAY, state: 'working', created_at: old });

  it('marks it unsure and tells the studio once, asking nothing of the provider', async () => {
    const db = world();
    stuck(db);
    await tellStuckRefunds(fakeDb(db));
    await tellStuckRefunds(fakeDb(db));
    expect(db.refund_request_claims[0]).toMatchObject({ state: 'unsure' });
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0].to).toBe('studio@example.test');
    expect(h.sent[0].body).toMatch(/check with your payment provider/);
    expect(h.asked).toEqual([]);
  });

  it('one that did finish (its refund row is there) is marked done, and nobody is emailed', async () => {
    const db = world();
    stuck(db);
    db.payments.push({ id: 'r1', tenant_id: T, charge_type: 'refund', record_request_key: KEY_A, total_amount_minor: -3000 });
    await tellStuckRefunds(fakeDb(db));
    expect(db.refund_request_claims[0]).toMatchObject({ state: 'done', payment_id: 'r1' });
    expect(h.sent).toEqual([]);
  });

  it('#1435: a late-payment booking\'s unfinished refund is told about too', async () => {
    const db = world();
    stuck(db);
    db.payments[0].engagement_id = 'e1';
    db.audit_log.push({ id: 'n1', tenant_id: T, action: 'payment_activation_skipped', entity_id: 'e1' });
    await tellStuckRefunds(fakeDb(db));
    expect(db.refund_request_claims[0]).toMatchObject({ state: 'unsure' });
    expect(h.sent).toHaveLength(1);
  });

  it('#1436: money recorded by hand is never sent to "your payment provider"', async () => {
    const db = world();
    stuck(db);
    Object.assign(db.payments[0], { provider: 'manual', provider_payment_ref: null });
    await tellStuckRefunds(fakeDb(db));
    expect(h.sent[0].body).toMatch(/may not have been recorded\.\s+Please look at the payment/);
    expect(h.sent[0].body).not.toMatch(/payment provider/);
  });

  it('names the refund it asked about, so a late payment\'s email leaves that amount out', async () => {
    const db = world();
    stuck(db);
    await tellStuckRefunds(fakeDb(db));
    expect((h.sent[0] as unknown as { variables: { refund_key: string } }).variables).toEqual({ refund_key: KEY_A });
  });

  it('a refund recorded by hand on a card payment is kept as by hand, asks no provider, and is never sent to "your payment provider"', async () => {
    const db = world();
    const r = await processRefundRequest(fakeDb(db), ctx, { payment_id: PAY, amount_minor: 3000, request_key: KEY_A, manual: true });
    expect(r).toMatchObject({ status: 200, body: { ok: true } });
    expect(h.asked).toEqual([]);
    expect(db.refund_request_claims[0]).toMatchObject({ by_hand: true, state: 'done' });

    // The same record stopped before it finished: the studio looks at the payment.
    const stuckDb = world();
    stuckDb.refund_request_claims.push({ tenant_id: T, request_key: KEY_A, original_payment_id: PAY, state: 'working', by_hand: true,
      created_at: new Date(Date.now() - 60 * 60_000).toISOString() });
    await tellStuckRefunds(fakeDb(stuckDb));
    expect(h.sent[0].body).toMatch(/may not have been recorded/);
    expect(h.sent[0].body).not.toMatch(/payment provider/);
  });

  it('a second press of a refund recorded by hand records it once, asking no provider', async () => {
    const db = world();
    const service = fakeDb(db);
    const body = { payment_id: PAY, amount_minor: 3000, request_key: KEY_A, manual: true };
    const first = await processRefundRequest(service, ctx, body);
    const again = await processRefundRequest(service, ctx, body);
    expect(first).toMatchObject({ status: 200, body: { ok: true } });
    expect(again).toMatchObject({ status: 200, body: { alreadyRecorded: true, refundPaymentId: (first as { body: Row }).body.refundPaymentId } });
    expect(h.asked).toEqual([]);
    expect(refunds(db)).toHaveLength(1);
    expect(db.payments[0]).toMatchObject({ refund_amount_minor: 3000 });
    expect(db.refund_request_claims).toHaveLength(1);
  });

  it('a claim still inside its time is left alone', async () => {
    const db = world();
    db.refund_request_claims.push({ tenant_id: T, request_key: KEY_A, original_payment_id: PAY, state: 'working', created_at: new Date().toISOString() });
    await tellStuckRefunds(fakeDb(db));
    expect(db.refund_request_claims[0]).toMatchObject({ state: 'working' });
    expect(h.sent).toEqual([]);
  });

  it('a failed read of the studio\'s admins leaves it stuck for the next run, never "unsure" with nobody told', async () => {
    const db = world();
    stuck(db);
    h.adminsFail = true;
    await expect(tellStuckRefunds(fakeDb(db))).rejects.toThrow(/1 of 1/);
    expect(db.refund_request_claims[0]).toMatchObject({ state: 'working' });
    expect(h.sent).toEqual([]);
    h.adminsFail = false;
    await tellStuckRefunds(fakeDb(db));
    expect(db.refund_request_claims[0]).toMatchObject({ state: 'unsure' });
    expect(h.sent).toHaveLength(1);
  });

  it('a failed email leaves it stuck for the next run, and the run fails', async () => {
    const db = world();
    stuck(db);
    h.sendFails = true;
    await expect(tellStuckRefunds(fakeDb(db))).rejects.toThrow(/1 of 1/);
    expect(db.refund_request_claims[0]).toMatchObject({ state: 'working' });
  });
});
