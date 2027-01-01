/**
 * A payment that came after its booking's time went (1 Jan 2027). The payment is always kept on
 * record. Only at the payment notice, and only for a package that lets unpaid times go, does money
 * go back by itself. The studio is always told, once, and in words that say what really happened;
 * the daily run tells whoever wasn't told and never refunds or asks a card company anything.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

type Row = Record<string, unknown>;
const h = vi.hoisted(() => ({
  noClientEmail: false,
  downFor: null as null | string,
  asked: [] as string[],
  answer: 'ok' as 'ok' | 'timeout' | 'refused',
  emailDown: false,
  failList: null as null | string,
  sent: [] as Array<{ to: string; subject: string; html: string }>,
}));

vi.mock('../../../../supabase/functions/_shared/payments/refund-provider.ts', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  // Stands in for the card company: every call is money asked to go back.
  executeProviderRefund: async (_s: unknown, p: { provider_payment_ref: string }) => {
    h.asked.push(p.provider_payment_ref);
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
vi.mock('../../../../supabase/functions/_shared/email-client.ts', () => ({
  sendHtmlEmail: async (m: { to: string; subject: string; html: string }) => {
    if (h.emailDown || h.downFor === m.to) throw new Error('email down');
    h.sent.push({ to: m.to, subject: m.subject, html: m.html });
    return { id: `msg-${h.sent.length}` };
  },
}));
vi.mock('../../../../supabase/functions/_shared/enrolment-recipient.ts', () => ({
  resolveEnrolmentNotificationRecipient: async () => (h.noClientEmail ? null : { email: 'client@x.test', name: 'Client', personId: 'p1' }),
  resolveTenantAdminNotificationEmails: async () => ['studio@x.test'],
}));
vi.mock('../../../../supabase/functions/_shared/resolve-email-language.ts', () => ({
  resolveEmailLanguage: async () => 'en',
}));

import { activateInitialEngagement } from '../../../../supabase/functions/_shared/payments/finalise-payment';
import {
  LATE_PAYMENT_SETTLE_MS,
  LATE_PAYMENT_UNFINISHED_WAIT_MS,
  returnLatePayment,
  tellLatePayments,
} from '../../../../supabase/functions/_shared/booking-late-payment';

const SENT = ['sent', 'delivered', 'read', 'pending'];

/**
 * A small database: refund_request_claims has its (tenant, key) primary key and notification_log
 * its unique dunning_key index, as in the migrations.
 */
function fakeDb(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    let patch: Row | null = null;
    let del = false;
    let slice: [number, number] | null = null;
    let tenantAsked: unknown = null;
    const val = (r: Row, k: string) => {
      const [col, inner] = k.split('->>');
      return inner ? (r[col] as Row | null)?.[inner] : r[k];
    };
    const run = () => {
      if (h.failList && table === 'audit_log' && slice && tenantAsked === h.failList) return { data: null, error: { message: 'list down' } };
      const all = (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
      const found = slice ? all.slice(slice[0], slice[1] + 1) : all;
      if (patch) for (const r of found) Object.assign(r, patch);
      if (del) tables[table] = (tables[table] ?? []).filter((r) => !found.includes(r));
      return { data: found.map((r) => ({ ...r })), error: null };
    };
    const q: Record<string, unknown> = {
      select: () => q,
      eq: (k: string, v: unknown) => { if (k === 'tenant_id') tenantAsked = v; filters.push((r) => r[k] === v); return q; },
      neq: (k: string, v: unknown) => (filters.push((r) => r[k] !== v), q),
      in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(val(r, k))), q),
      is: (k: string, v: unknown) => (filters.push((r) => (r[k] ?? null) === v), q),
      gte: (k: string, v: string) => (filters.push((r) => String(r[k] ?? '') >= v), q),
      lte: (k: string, v: string) => (filters.push((r) => String(r[k] ?? '') <= v), q),
      lt: (k: string, v: string) => (filters.push((r) => String(r[k] ?? '') < v), q),
      filter: () => q,
      limit: () => q,
      order: () => q,
      range: (a: number, b: number) => ((slice = [a, b]), q),
      update: (p: Row) => ((patch = p), q),
      delete: () => ((del = true), q),
      insert: (row: Row) => {
        const rows = (tables[table] ??= []);
        const clash = (table === 'refund_request_claims' && rows.some((r) => r.tenant_id === row.tenant_id && r.request_key === row.request_key))
          || (table === 'notification_log' && SENT.includes(row.status as string) && rows.some((r) =>
            r.tenant_id === row.tenant_id && r.template_name === row.template_name && SENT.includes(r.status as string)
            && (r.variables as Row)?.dunning_key === (row.variables as Row)?.dunning_key));
        const answer = clash ? { data: null, error: { code: '23505', message: 'duplicate key' } } : null;
        const made = { id: `${table}-${rows.length + 1}`, state: 'working', created_at: new Date().toISOString(), ...row };
        if (!clash) rows.push(made);
        const done = () => Promise.resolve(answer ?? { data: { ...made }, error: null });
        return { select: () => ({ single: done }), single: done, then: (ok: (v: unknown) => void) => done().then(ok) };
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
const PAY = '00000000-0000-4000-8000-0000000000a1';
const ids = { tenantId: T, engagementId: E };
const longAgo = () => new Date(Date.now() - LATE_PAYMENT_UNFINISHED_WAIT_MS - 60_000).toISOString();
const aDayAgo = () => new Date(Date.now() - LATE_PAYMENT_SETTLE_MS - 60_000).toISOString();

/** A paid booking whose time went: let go (release) or held when someone else booked (clash). */
function world(kind: 'release' | 'clash', opts: { reason?: 'slot_taken' | 'time_passed' } = {}): Record<string, Row[]> {
  return {
    tenants: [{ id: T, name: 'Studio', currency: 'ILS', language_default: 'en', subdomain: 's', contact_email: 'studio@x.test', created_at: '2026-01-01' }],
    engagements: [{ id: E, tenant_id: T, person_id: 'p1', offering_id: 'o1', status: 'cancelled',
      cancellation_reason: kind === 'release' ? 'unpaid_released' : 'slot_taken_on_payment',
      booked_starts_at: '2027-02-01T08:00:00Z', booked_ends_at: '2027-02-01T08:20:00Z' }],
    offerings: [{ id: 'o1', tenant_id: T, name: 'Call', booking_texts: null, release_unpaid: kind === 'release' }],
    payments: [{ id: PAY, tenant_id: T, engagement_id: E, status: 'succeeded', charge_type: 'initial', provider: 'takbull',
      provider_payment_ref: 'card-1', total_amount_minor: 4900, refund_amount_minor: 0, currency: 'ILS' }],
    platform_payments: [],
    refund_request_claims: [],
    notification_log: [],
    // What finalise writes before anything else.
    audit_log: [{ id: 'a1', tenant_id: T, action: 'payment_activation_skipped', entity_type: 'engagement', entity_id: E,
      after_state: { reason: opts.reason ?? 'slot_taken' }, created_at: longAgo() }],
  };
}
const to = (who: string) => h.sent.filter((m) => m.to === who);
const text = (who: string) => to(who).map((m) => m.html).join('\n');

beforeEach(() => {
  vi.stubEnv('APP_ROOT_DOMAIN', 'opalswift.com');
  h.asked.length = 0;
  h.sent.length = 0;
  h.answer = 'ok';
  h.emailDown = false;
  h.failList = null;
  h.noClientEmail = false;
  h.downFor = null;
});

it('a package that keeps unpaid times: the payment is kept, and only the studio is told what happened', async () => {
  const db = world('clash');
  await returnLatePayment(fakeDb(db), ids);
  expect(h.asked).toEqual([]);
  expect(db.payments[0].refund_amount_minor).toBe(0);
  expect(h.sent.map((m) => m.to)).toEqual(['studio@x.test']);
  expect(text('studio@x.test')).toMatch(/someone else already had that time/);
  expect(text('studio@x.test')).toMatch(/has been kept\. Please get in touch to offer another time, or give it back/);
});

it('a package that lets unpaid times go: the money goes back and both sides are told', async () => {
  await returnLatePayment(fakeDb(world('release')), ids);
  expect(h.asked).toEqual(['card-1']);
  expect(h.sent.map((m) => m.to).sort()).toEqual(['client@x.test', 'studio@x.test']);
  expect(text('studio@x.test')).toMatch(/after the time was let go, and someone else has taken it/);
  expect(text('studio@x.test')).toMatch(/went back to them by itself/);
});

it('a time that simply passed is never called taken by someone else', async () => {
  await returnLatePayment(fakeDb(world('release', { reason: 'time_passed' })), ids);
  expect(text('studio@x.test')).toMatch(/after their time had passed/);
  expect(text('client@x.test')).toMatch(/had passed/);
  expect(h.sent.map((m) => m.html).join('\n')).not.toMatch(/someone else|been taken/);
});

it('the notice again: nothing is given back or sent twice', async () => {
  for (const kind of ['clash', 'release'] as const) {
    h.sent.length = 0;
    h.asked.length = 0;
    const db = world(kind);
    await returnLatePayment(fakeDb(db), ids);
    const sent = h.sent.length;
    await returnLatePayment(fakeDb(db), ids);
    expect(h.sent.length).toBe(sent);
    expect(h.asked.length).toBe(kind === 'release' ? 1 : 0);
  }
});

it('the refund worked but the emails failed: the next run tells them, and nobody gets the same email twice', async () => {
  const db = world('release');
  h.emailDown = true;
  await returnLatePayment(fakeDb(db), ids);
  expect(h.asked).toEqual(['card-1']);
  expect(h.sent).toEqual([]);
  h.emailDown = false;
  await tellLatePayments(fakeDb(db));
  await tellLatePayments(fakeDb(db));
  expect(h.asked).toEqual(['card-1']);
  expect(to('client@x.test')).toHaveLength(1);
  expect(to('studio@x.test')).toHaveLength(1);
  expect(text('studio@x.test')).toMatch(/went back to them by itself/);
});

it('two daily runs at the same moment: one email each, and the card company is never asked', async () => {
  const db = world('clash');
  await Promise.all([tellLatePayments(fakeDb(db)), tellLatePayments(fakeDb(db))]);
  expect(h.asked).toEqual([]);
  expect(to('studio@x.test')).toHaveLength(1);
  expect(to('client@x.test')).toHaveLength(0);
});

it('the Refund button while the run goes: the run waits for it and never refunds itself', async () => {
  const db = world('release');
  db.refund_request_claims.push({ tenant_id: T, request_key: PAY, original_payment_id: PAY, state: 'working' });
  await tellLatePayments(fakeDb(db));
  expect(h.asked).toEqual([]);
  expect(h.sent).toEqual([]);
});

it('after a refusal the run never asks again: the studio is told to give it back, the client that it will come', async () => {
  const db = world('release');
  h.answer = 'refused';
  h.emailDown = true;
  await returnLatePayment(fakeDb(db), ids);
  expect(h.asked).toEqual(['card-1']);
  h.answer = 'ok';
  h.emailDown = false;
  await tellLatePayments(fakeDb(db));
  expect(h.asked).toEqual(['card-1']);
  expect(text('studio@x.test')).toMatch(/We couldn't return ₪49 by ourselves/);
  expect(text('client@x.test')).toMatch(/Studio will send your ₪49 back/);
});

it('the studio gave some back by hand: the run leaves it alone and never refunds the rest', async () => {
  const db = world('release');
  Object.assign(db.payments[0], { status: 'partially_refunded', refund_amount_minor: 1000 });
  db.payments.push({ id: 'r1', tenant_id: T, charge_type: 'refund', refunds_payment_id: PAY, total_amount_minor: -1000, created_by: 'admin-1', status: 'succeeded' });
  db.refund_request_claims.push({ tenant_id: T, request_key: '11111111-1111-4111-8111-111111111111', original_payment_id: PAY, state: 'done' });
  await tellLatePayments(fakeDb(db));
  expect(h.asked).toEqual([]);
  expect(h.sent).toEqual([]);
});

it('"let unpaid times go" switched on later: the run goes by what happened, never refunds, never tells the client', async () => {
  const db = world('clash');
  db.offerings[0].release_unpaid = true;
  await tellLatePayments(fakeDb(db));
  expect(h.asked).toEqual([]);
  expect(to('client@x.test')).toHaveLength(0);
  expect(text('studio@x.test')).toMatch(/has been kept/);
});

it('an unclear refund: the run never asks again, and the studio is told to check', async () => {
  const db = world('release');
  h.answer = 'timeout';
  h.emailDown = true;
  await returnLatePayment(fakeDb(db), ids);
  h.answer = 'ok';
  h.emailDown = false;
  await tellLatePayments(fakeDb(db));
  expect(h.asked).toEqual(['card-1']);
  expect(text('studio@x.test')).toMatch(/couldn't confirm it went through/);
});

it('a set-up call that came off a plan payment is not counted as kept', async () => {
  const db = world('clash');
  db.platform_payments.push({ tenant_id: T, setup_call_payment_id: PAY, status: 'succeeded' });
  await tellLatePayments(fakeDb(db));
  expect(h.sent).toEqual([]);
});

it('a note this fresh is left to its payment notice; another studio\'s notes are never read as this one\'s', async () => {
  const db = world('clash');
  db.audit_log[0].created_at = new Date(Date.now() - 60 * 60_000).toISOString();
  expect(await tellLatePayments(fakeDb(db))).toEqual({ looked: 0, failed: 0 });
  db.audit_log[0].created_at = longAgo();
  db.audit_log[0].tenant_id = 'other';
  expect(await tellLatePayments(fakeDb(db))).toEqual({ looked: 0, failed: 0 });
});

it('a list that fails is never "nothing to do": the other studios still run, then it says so', async () => {
  const db = world('clash');
  db.tenants.unshift({ id: 'broken', name: 'B', created_at: '2025-01-01' });
  h.failList = 'broken';
  await expect(tellLatePayments(fakeDb(db))).rejects.toThrow(/Could not list the late payments \(1 studios\)/);
  expect(to('studio@x.test')).toHaveLength(1);
});

it('every page of notes is read', async () => {
  const db = world('clash');
  for (let i = 0; i < 600; i++) {
    db.audit_log.unshift({ id: `b${i}`, tenant_id: T, action: 'payment_activation_skipped', entity_id: `other-${i}`,
      after_state: { reason: 'slot_taken' }, created_at: longAgo() });
  }
  expect((await tellLatePayments(fakeDb(db))).looked).toBe(601);
  expect(to('studio@x.test')).toHaveLength(1);
});

it('a second payment notice for a booking already set aside writes the note the daily run needs, and refunds nothing', async () => {
  const db = world('clash');
  db.audit_log = [];
  const r = await activateInitialEngagement(fakeDb(db), T, E);
  expect(r).toMatchObject({ status: 'cancelled', skipped: true });
  expect(r.timeGone).toBeUndefined();
  expect(db.audit_log).toMatchObject([{ action: 'payment_activation_skipped', after_state: { reason: 'slot_taken' } }]);
});

it('a notice that has not finished is waited for (it may still give the money back); once it has, the studio is told', async () => {
  const db = world('clash');
  db.audit_log[0].created_at = aDayAgo();
  await tellLatePayments(fakeDb(db));
  expect(h.sent).toEqual([]);
  db.audit_log.push({ id: 'a2', tenant_id: T, action: 'late_payment_notice_done', entity_id: E, created_at: aDayAgo() });
  await tellLatePayments(fakeDb(db));
  expect(to('studio@x.test')).toHaveLength(1);
});

it('two payments that ended differently: each line names its own amount', async () => {
  const db = world('release');
  const PAY2 = '00000000-0000-4000-8000-0000000000a2';
  db.payments.push({ id: PAY2, tenant_id: T, engagement_id: E, status: 'succeeded', charge_type: 'initial', provider: 'takbull',
    provider_payment_ref: 'card-2', total_amount_minor: 2000, refund_amount_minor: 0, currency: 'ILS' });
  // The first went back by itself; the second got an unclear answer.
  Object.assign(db.payments[0], { status: 'refunded', refund_amount_minor: 4900 });
  db.payments.push({ id: 'r1', tenant_id: T, charge_type: 'refund', refunds_payment_id: PAY, total_amount_minor: -4900, created_by: null, status: 'succeeded' });
  db.refund_request_claims.push({ tenant_id: T, request_key: PAY, original_payment_id: PAY, state: 'done' },
    { tenant_id: T, request_key: PAY2, original_payment_id: PAY2, state: 'unsure' });
  db.audit_log.push({ id: 'a2', tenant_id: T, action: 'late_payment_refund_tried', entity_id: E, created_at: longAgo() });
  await tellLatePayments(fakeDb(db));
  expect(text('studio@x.test')).toMatch(/₪49 went back to them by itself/);
  expect(text('studio@x.test')).toMatch(/return ₪20, but couldn't confirm/);
  expect(text('client@x.test')).toMatch(/sent your ₪49 back/);
  expect(text('client@x.test')).toMatch(/be in touch about your ₪20/);
});

it('part went back by itself and the rest is held: the rest is said as the rest', async () => {
  const db = world('clash');
  Object.assign(db.payments[0], { status: 'partially_refunded', refund_amount_minor: 900 });
  db.payments.push({ id: 'r1', tenant_id: T, charge_type: 'refund', refunds_payment_id: PAY, total_amount_minor: -900, created_by: null, status: 'succeeded' });
  await tellLatePayments(fakeDb(db));
  expect(text('studio@x.test')).toMatch(/₪9 went back to them by itself/);
  expect(text('studio@x.test')).toMatch(/The other ₪40 has been kept/);
});

it("a refund the studio made with its own Refund button is never called 'by itself', and it isn't told again", async () => {
  const db = world('clash');
  Object.assign(db.payments[0], { status: 'refunded', refund_amount_minor: 4900 });
  db.payments.push({ id: 'r1', tenant_id: T, charge_type: 'refund', refunds_payment_id: PAY, total_amount_minor: -4900, created_by: 'admin-1', status: 'succeeded' });
  db.refund_request_claims.push({ tenant_id: T, request_key: PAY, original_payment_id: PAY, state: 'done' });
  await tellLatePayments(fakeDb(db));
  expect(h.sent).toEqual([]);
});

it('a booking that could not be read is a failed run, never a quiet success', async () => {
  const db = world('clash');
  const svc = fakeDb(db) as unknown as { from: (t: string) => unknown };
  const real = svc.from;
  svc.from = (t: string) => (t === 'engagements'
    ? { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: { message: 'down' } }) }) }) }) }
    : real(t));
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  await expect(tellLatePayments(svc as unknown as SupabaseClient)).rejects.toThrow(/Could not tell about 1 of 1/);
  log.mockRestore();
});

it('in Hebrew too: what happened and the amount', async () => {
  const db = world('release', { reason: 'time_passed' });
  db.tenants[0].language_default = 'he';
  h.answer = 'refused';
  await returnLatePayment(fakeDb(db), ids);
  const he = text('studio@x.test');
  expect(h.sent.find((m) => m.to === 'studio@x.test')!.subject).toMatch(/הזמנה ששולמה לא אושרה/);
  expect(he).toMatch(/אחרי שהשעה כבר עברה/);
  expect(he).toMatch(/לא הצלחנו להחזיר/);
  expect(he).not.toMatch(/תפס|תפוסה/);
});

it("the studio's own refund came back unclear: never 'we asked', and the client isn't emailed by us", async () => {
  const db = world('clash');
  await returnLatePayment(fakeDb(db), ids);
  h.sent.length = 0;
  db.notification_log.length = 0;
  db.refund_request_claims.push({ tenant_id: T, request_key: PAY, original_payment_id: PAY, state: 'unsure' });
  await tellLatePayments(fakeDb(db));
  expect(h.asked).toEqual([]);
  expect(to('client@x.test')).toEqual([]);
  expect(text('studio@x.test')).toMatch(/The refund of ₪49 you started couldn't be confirmed/);
  expect(text('studio@x.test')).not.toMatch(/We asked your payment provider/);
});

it('money went back but the client has no email address: the studio is never told "we emailed them"', async () => {
  h.noClientEmail = true;
  await returnLatePayment(fakeDb(world('release')), ids);
  expect(h.sent.map((m) => m.to)).toEqual(['studio@x.test']);
  expect(text('studio@x.test')).toMatch(/We have no email address for them, so please let them know/);
  expect(text('studio@x.test')).not.toMatch(/we emailed them/);
});

it('#1437: the email to the client failed: the studio is never told "we emailed them"', async () => {
  h.downFor = 'client@x.test';
  await returnLatePayment(fakeDb(world('release')), ids);
  expect(to('client@x.test')).toEqual([]);
  expect(text('studio@x.test')).toMatch(/but our email to them didn't go through, so please let them know/);
  expect(text('studio@x.test')).not.toMatch(/we emailed them/);
});

it('an unfinished refund the studio was already asked to check is not said again: one email per amount', async () => {
  const db = world('clash');
  db.refund_request_claims.push({ tenant_id: T, request_key: PAY, original_payment_id: PAY, state: 'unsure' });
  // The unfinished-refund run already asked the studio to check this payment's refund.
  db.notification_log.push({ id: 'n1', tenant_id: T, template_name: 'refund_check_studio', status: 'sent',
    variables: { dunning_key: `refund_check_studio:${PAY}:studio@x.test`, refund_key: PAY } });
  await tellLatePayments(fakeDb(db));
  expect(to('studio@x.test')).toHaveLength(1);
  expect(text('studio@x.test')).not.toMatch(/₪49/);
  expect(text('studio@x.test')).not.toMatch(/couldn't confirm/);
});

it('OpalSwift asked, the answer was unclear, and the studio was already asked to check: the client still hears about their money', async () => {
  const db = world('release');
  h.answer = 'timeout';
  h.emailDown = true;
  await returnLatePayment(fakeDb(db), ids);
  h.answer = 'ok';
  h.emailDown = false;
  db.notification_log.push({ id: 'n9', tenant_id: T, template_name: 'refund_check_studio', status: 'sent',
    variables: { dunning_key: `refund_check_studio:${PAY}:studio@x.test`, refund_key: PAY } });
  await tellLatePayments(fakeDb(db));
  expect(h.asked).toEqual(['card-1']);
  expect(text('client@x.test')).toMatch(/will be in touch about your ₪49/);
  // The studio isn't asked about the same amount twice.
  expect(text('studio@x.test')).not.toMatch(/couldn't confirm it went through/);
});

it('an unfinished refund the studio was NOT asked to check yet is still said, with its amount', async () => {
  const db = world('clash');
  db.refund_request_claims.push({ tenant_id: T, request_key: PAY, original_payment_id: PAY, state: 'unsure' });
  db.notification_log.push({ id: 'n1', tenant_id: T, template_name: 'refund_check_studio', status: 'failed',
    variables: { dunning_key: `refund_check_studio:${PAY}:studio@x.test`, refund_key: PAY } });
  await tellLatePayments(fakeDb(db));
  expect(text('studio@x.test')).toMatch(/₪49/);
});
