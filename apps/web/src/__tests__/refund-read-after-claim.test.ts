/**
 * A refund reads the payment again once its claim is held (1 Jan 2027, from the read of #1428).
 * Both ways of refunding read the payment before the claim, so a refund that finished in between
 * (the studio's own, say) left an old "given back so far" to work from. And a part refund sent with
 * no key of its own was never claimed: now the server makes one from the payment, the amount and
 * what had gone back before. Since then (1 Jan, later) such a part refund is refused with "please
 * refresh the page": process-refund-presses.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
const hooks: { onClaim?: () => void } = {};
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
        if (table === 'refund_request_claims') hooks.onClaim?.();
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

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { derivedRefundKey } from '../../../../supabase/functions/_shared/payments/record-request-key';

const T = 't1';
const E = 'e1';
const PAY = '00000000-0000-4000-8000-0000000000a1';
const ids = { tenantId: T, engagementId: E, reason: 'Paid after the time was let go' };
function world(): Record<string, Row[]> {
  return {
    engagements: [{ id: E, tenant_id: T, status: 'cancelled', cancellation_reason: 'unpaid_released' }],
    payments: [{ id: PAY, tenant_id: T, engagement_id: E, status: 'succeeded',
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
  hooks.onClaim = undefined;
});

it('the automatic refund: given back in full by the studio just before the claim, nothing is asked', async () => {
  const db = world();
  hooks.onClaim = () => Object.assign(db.payments[0], { status: 'refunded', refund_amount_minor: 4900 });
  const r = await refundBooking(fakeDb(db), ids);
  expect(h.asked).toEqual([]);
  expect(r.refundedMinor).toBe(0);
  expect(db.refund_request_claims).toEqual([]);
});

it('the automatic refund: a part given back just before the claim, only the rest is asked for', async () => {
  const db = world();
  hooks.onClaim = () => Object.assign(db.payments[0], { status: 'partially_refunded', refund_amount_minor: 1000 });
  const r = await refundBooking(fakeDb(db), ids);
  expect(h.asked).toEqual(['card-1']);
  expect(r.refundedMinor).toBe(3900);
});

it('the automatic refund: a payment no longer refundable with money left is the studio\'s to sort, never "nothing"', async () => {
  const db = world();
  hooks.onClaim = () => Object.assign(db.payments[0], { status: 'failed' });
  const r = await refundBooking(fakeDb(db), ids);
  expect(h.asked).toEqual([]);
  expect(r).toMatchObject({ refundedMinor: 0, leftForStudioMinor: 4900, uncertainMinor: 0 });
  expect(db.refund_request_claims).toEqual([]);
});

it('the automatic refund: after an unsure refund it never asks the card company again', async () => {
  const db = world();
  db.refund_request_claims.push({ tenant_id: T, request_key: PAY, original_payment_id: PAY, state: 'unsure' });
  const r = await refundBooking(fakeDb(db), ids);
  expect(h.asked).toEqual([]);
  expect(r.uncertainMinor).toBe(4900);
});

describe('a part refund sent without a key', () => {
  it('the same press again, or two at once, makes the same key', async () => {
    const [a, b] = await Promise.all([derivedRefundKey(PAY, 1000, 0), derivedRefundKey(PAY, 1000, 0)]);
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('a second part refund started on purpose after the first finished has a new key', async () => {
    expect(await derivedRefundKey(PAY, 1000, 1000)).not.toBe(await derivedRefundKey(PAY, 1000, 0));
    expect(await derivedRefundKey(PAY, 2000, 0)).not.toBe(await derivedRefundKey(PAY, 1000, 0));
  });
});

describe('process-refund', () => {
  // The press moved to process-refund-request.ts (1 Jan 2027), where it is also run for real
  // (process-refund-presses.test.ts).
  const src = readFileSync(resolve(__dirname, '../../../../supabase/functions/_shared/payments/process-refund-request.ts'), 'utf8');

  it('every refund has a key and is claimed: never a refund without one', () => {
    // A part refund without its own key is refused before anything is claimed or asked (stricter
    // than a made-up key, which couldn't tell a repeated press from a second part refund).
    expect(src).toMatch(/body\.amount_minor != null && !body\.request_key\) \{\s*return \{ status: 400/);
    expect(src).toMatch(/const key = body\.request_key \?\? \(first\.id as string\)/);
    expect(src).not.toMatch(/if \(key\)/);
  });

  it('reads the payment again after the claim, and refunds from that read', () => {
    const claim = src.indexOf('await claimRefundKey(');
    const again = src.indexOf('await readPayment()', claim);
    const refund = src.indexOf('await refundPayment(service, original');
    expect(claim).toBeGreaterThan(0);
    expect(again).toBeGreaterThan(claim);
    expect(refund).toBeGreaterThan(again);
  });
});
