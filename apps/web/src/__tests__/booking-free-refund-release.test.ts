/**
 * Free bookings, money back on a cancel in time, and unpaid times that are let go (owner, 29 Dec
 * 2026). Money rules: nothing is confirmed free while something is owed, nothing is called returned
 * when it wasn't, and no unpaid booking is let go unless the studio chose that for the package.
 */
import { expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { confirmFreeBooking } from '../../../../supabase/functions/_shared/confirm-free-booking';
import { letUnpaidTimeGo } from '../../../../supabase/functions/_shared/let-unpaid-time-go';
import { activateInitialEngagement } from '../../../../supabase/functions/_shared/payments/finalise-payment';
import { refundBooking } from '../../../../supabase/functions/_shared/payments/refund-booking';
import { refundPayment } from '../../../../supabase/functions/_shared/payments/refund-payment';

const same = (now: unknown, wanted: unknown) => expect(now).toEqual(wanted);

type Row = Record<string, unknown>;

/** A small in-memory stand-in for the queries these helpers make. */
function fakeService(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    let max = Infinity;
    let patch: Row | null = null;
    let inserted: Row | null = null;
    const get = (r: Row, k: string) => r[k] ?? null;
    const run = () => {
      if (inserted) return [inserted];
      const rows = (tables[table] ?? []).filter((r) => filters.every((f) => f(r))).slice(0, max);
      if (patch) for (const r of rows) Object.assign(r, patch);
      return rows;
    };
    const one = () => {
      const row = run()[0] ?? null;
      return Promise.resolve({ data: row ? { ...row } : null, error: null });
    };
    const q = {
      select: () => q,
      eq: (k: string, v: unknown) => (filters.push((r) => get(r, k) === v), q),
      neq: (k: string, v: unknown) => (filters.push((r) => get(r, k) !== v), q),
      is: (k: string, v: unknown) => (filters.push((r) => get(r, k) === v), q),
      not: (k: string, _op: string, v: unknown) => (filters.push((r) => get(r, k) !== v), q),
      in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
      lt: (k: string, v: string) => (filters.push((r) => String(r[k]) < v), q),
      gt: (k: string, v: string) => (filters.push((r) => String(r[k]) > v), q),
      order: () => q,
      contains: () => q,
      limit: (n: number) => ((max = n), q),
      update: (p: Row) => ((patch = p), q),
      insert: (row: Row) => {
        inserted = { id: `${table}-${(tables[table] ?? []).length + 1}`, ...row };
        (tables[table] ??= []).push(inserted);
        return q;
      },
      single: one,
      maybeSingle: one,
      then: (resolve: (v: unknown) => unknown) => resolve({ data: run().map((r) => ({ ...r })), error: null }),
    };
    return q;
  };
  // take_back_released_booking, as the database does it (the real one, under the studio's lock, is
  // tested in supabase/tests/package-booking/43_take_back_released_booking_test.sql).
  const rpc = (name: string, args: Row) => {
    if (name !== "take_back_released_booking") return Promise.resolve({ data: null, error: null });
    const e = (tables.engagements ?? []).find((r) => r.id === args.p_engagement_id && r.tenant_id === args.p_tenant_id);
    if (!e || e.status !== "cancelled" || e.cancellation_reason !== "unpaid_released") {
      return Promise.resolve({ data: "not_released", error: null });
    }
    const s = String(e.booked_starts_at), en = String(e.booked_ends_at);
    if (new Date(s).getTime() <= Date.now()) return Promise.resolve({ data: "past", error: null });
    const clash = (tables.engagements ?? []).some((r) => r.id !== e.id && r.tenant_id === e.tenant_id
      && ["active", "pending_payment", "pending_waiver"].includes(String(r.status))
      && String(r.booked_starts_at) < en && String(r.booked_ends_at) > s)
      || (tables.scheduling_holds ?? []).some((h) => h.tenant_id === e.tenant_id && h.released_at == null
      && String(h.expires_at) > new Date().toISOString() && h.engagement_id !== e.id
      && String(h.starts_at) < en && String(h.ends_at) > s);
    if (clash) return Promise.resolve({ data: "taken", error: null });
    Object.assign(e, { status: "pending_payment", cancelled_at: null, cancellation_reason: null });
    return Promise.resolve({ data: "ok", error: null });
  };
  return { from, rpc } as unknown as SupabaseClient;
}

const T = "t1";
const E = "e1";
const START = new Date(Date.now() + 5 * 86_400_000).toISOString();
const END = new Date(Date.now() + 5 * 86_400_000 + 20 * 60_000).toISOString();

function world(engagement: Row = {}, offering: Row = {}, extra: Record<string, Row[]> = {}): Record<string, Row[]> {
  return {
    engagements: [{
      id: E, tenant_id: T, person_id: "p1", offering_id: "o1", status: "pending_payment", payment_received_at: null,
      booked_starts_at: START, booked_ends_at: END, discount_minor: 0, first_discount_minor: 0, discount_lines: [], ...engagement,
    }],
    offerings: [{ id: "o1", name: "Call", price_minor: 4900, offering_type: "appointment", release_unpaid: false, waiver_required: false, ...offering }],
    tenants: [{ id: T, name: "Studio", payment_provider: "takbull", takes_cards: true }],
    payments: [], scheduling_holds: [], client_payment_proofs: [], audit_log: [], ...extra,
  };
}
const ids = { tenantId: T, engagementId: E };
const FREE = { first_discount_minor: 4900, discount_lines: [{ kind: "coupon", amount_minor: 4900, first_only: true, code: "F" }] };

it("a booking is confirmed free only when nothing is owed", async () => {
  const owes = world();
  same(await confirmFreeBooking(fakeService(owes), ids), "not_free");
  const part = world({ first_discount_minor: 4899, discount_lines: [{ kind: "coupon", amount_minor: 4899, first_only: true }] });
  same(await confirmFreeBooking(fakeService(part), ids), "not_free");
  same(part.engagements[0].status, "pending_payment");

  const free = world(FREE);
  const service = fakeService(free);
  same(await confirmFreeBooking(service, ids), "confirmed");
  same(free.engagements[0].status, "active");
  same(free.payments.length, 0);
  // Pressed twice: confirmed once.
  same(await confirmFreeBooking(service, ids), "already");
});

it("a class is never confirmed free, and a time that went is not confirmed", async () => {
  same(await confirmFreeBooking(fakeService(world(FREE, { offering_type: "class" })), ids), "not_free");
  const taken = world(FREE);
  taken.engagements.push({ id: "e2", tenant_id: T, status: "active", booked_starts_at: START, booked_ends_at: END });
  same(await confirmFreeBooking(fakeService(taken), ids), "time_gone");
  same(await confirmFreeBooking(fakeService(world({ ...FREE, status: "cancelled" })), ids), "time_gone");
});

it("an unpaid booking is kept unless the studio lets the time go", async () => {
  const kept = world();
  same(await letUnpaidTimeGo(fakeService(kept), ids), false);
  same(kept.engagements[0].status, "pending_payment");

  const go = world({}, { release_unpaid: true });
  same(await letUnpaidTimeGo(fakeService(go), ids), true);
  same(go.engagements[0].status, "cancelled");
  same(go.engagements[0].cancellation_reason, "unpaid_released");
});

it("a time is never let go when the client pays another way, or the studio takes no cards", async () => {
  const release = { release_unpaid: true };
  const cash = world({}, release, { client_payment_proofs: [{ id: "x", engagement_id: E, pay_method: "cash", proof_path: null }] });
  same(await letUnpaidTimeGo(fakeService(cash), ids), false);
  // Only having opened the page is not a way to pay.
  const opened = world({}, release, { client_payment_proofs: [{ id: "x", engagement_id: E, pay_method: null, proof_path: null }] });
  same(await letUnpaidTimeGo(fakeService(opened), ids), true);
  const paid = world({}, release, { payments: [{ id: "pay", engagement_id: E, status: "succeeded" }] });
  same(await letUnpaidTimeGo(fakeService(paid), ids), false);
  const offline = world({}, release, { tenants: [{ id: T, payment_provider: "offline", takes_cards: true }] });
  same(await letUnpaidTimeGo(fakeService(offline), ids), false);
});

it("a payment just after the time was let go brings the booking back while it is free", async () => {
  const late = { status: "cancelled", cancellation_reason: "unpaid_released", cancelled_at: "x" };
  const back = world(late, { release_unpaid: true });
  const r = await activateInitialEngagement(fakeService(back), T, E);
  same([r.status, r.skipped], ["active", false]);
  same(back.engagements[0].status, "active");
  same(back.engagements[0].cancellation_reason, null);

  const taken = world(late, { release_unpaid: true });
  taken.engagements.push({ id: "e2", tenant_id: T, status: "active", booked_starts_at: START, booked_ends_at: END });
  const t = await activateInitialEngagement(fakeService(taken), T, E);
  same([t.skipped, t.timeGone], [true, true]);
  same(taken.engagements[0].status, "cancelled");

  // Someone is paying for it right now.
  const held = world(late, { release_unpaid: true }, {
    scheduling_holds: [{ id: "h", tenant_id: T, released_at: null, expires_at: END, starts_at: START, ends_at: END }],
  });
  same((await activateInitialEngagement(fakeService(held), T, E)).timeGone, true);

  // A booking cancelled for any other reason stays cancelled, as before.
  const cancelled = world({ status: "cancelled", cancellation_reason: "client_cancelled" }, { release_unpaid: true });
  const c = await activateInitialEngagement(fakeService(cancelled), T, E);
  same([c.skipped, c.timeGone ?? false], [true, false]);

  // A time that has passed never comes back.
  const gone = world({ ...late, booked_starts_at: "2020-01-01T08:00:00Z", booked_ends_at: "2020-01-01T08:20:00Z" },
    { release_unpaid: true });
  same((await activateInitialEngagement(fakeService(gone), T, E)).timeGone, true);
});

it("a late payment that can't check the time stops, never calls the time gone (1 Jan 2027)", async () => {
  const late = { status: "cancelled", cancellation_reason: "unpaid_released", cancelled_at: "x" };
  const w = world(late, { release_unpaid: true });
  const svc = fakeService(w) as unknown as { rpc: unknown };
  svc.rpc = () => Promise.resolve({ data: null, error: { message: "timeout" } });
  await expect(activateInitialEngagement(svc as unknown as SupabaseClient, T, E)).rejects.toThrow(/bring back/);
  same(w.engagements[0].status, "cancelled");
  same(w.audit_log.length, 0);
});

it("two payment notices at once: the second never refunds a booking the first brought back (1 Jan 2027)", async () => {
  const late = { status: "cancelled", cancellation_reason: "unpaid_released", cancelled_at: "x" };
  // The first notice has brought it back and finished it; the second looked just before that.
  const w = world({ status: "active", payment_received_at: "2027-01-01T12:00:00Z" }, { release_unpaid: true });
  const svc = fakeService(w) as unknown as { from: (t: string) => unknown; rpc: unknown };
  const realFrom = svc.from;
  let stale = true;
  svc.from = (t: string) => {
    const q = realFrom(t) as Record<string, unknown>;
    if (t !== "engagements" || !stale) return q;
    stale = false;
    const single = () => Promise.resolve({ data: { ...w.engagements[0], ...late }, error: null });
    const wrap: Record<string, unknown> = new Proxy(q, {
      get: (target, k) => (k === "single" ? single : typeof target[k as string] === "function"
        ? (...a: unknown[]) => ((target[k as string] as (...x: unknown[]) => unknown)(...a), wrap) : target[k as string]),
    });
    return wrap;
  };
  const r = await activateInitialEngagement(svc as unknown as SupabaseClient, T, E);
  same([r.status, r.skipped, r.timeGone ?? false], ["active", false, false]);
  same(w.engagements[0].status, "active");
  same(w.audit_log.length, 0);
});

it("an answer it doesn't know never refunds", async () => {
  const late = { status: "cancelled", cancellation_reason: "unpaid_released", cancelled_at: "x" };
  const w = world(late, { release_unpaid: true });
  const svc = fakeService(w) as unknown as { rpc: unknown };
  svc.rpc = () => Promise.resolve({ data: "something_new", error: null });
  await expect(activateInitialEngagement(svc as unknown as SupabaseClient, T, E)).rejects.toThrow(/Unexpected/);
  same(w.engagements[0].status, "cancelled");
  same(w.audit_log.length, 0);
});

it("a failed note about a time that went is tried again, not passed over", async () => {
  const late = { status: "cancelled", cancellation_reason: "unpaid_released", cancelled_at: "x" };
  const w = world(late, { release_unpaid: true });
  w.engagements.push({ id: "e2", tenant_id: T, status: "active", booked_starts_at: START, booked_ends_at: END });
  const svc = fakeService(w) as unknown as { from: (t: string) => unknown };
  const realFrom = svc.from;
  svc.from = (t: string) => t === "audit_log"
    ? { ...(realFrom(t) as object), insert: () => Promise.resolve({ data: null, error: { message: "down" } }) }
    : realFrom(t);
  await expect(activateInitialEngagement(svc as unknown as SupabaseClient, T, E)).rejects.toThrow(/Could not note/);
});

it("a second call after the booking came back finishes it once", async () => {
  const late = { status: "cancelled", cancellation_reason: "unpaid_released", cancelled_at: "x" };
  const w = world(late, { release_unpaid: true });
  const svc = fakeService(w);
  same((await activateInitialEngagement(svc, T, E)).status, "active");
  const again = await activateInitialEngagement(svc, T, E);
  same([again.status, again.skipped], ["active", false]);
});

// refundBooking only gives back a booking cancelled for a reason that gives money back by itself.
const CANCELLED = { status: "cancelled", cancellation_reason: "client_cancelled" };

it("a booking that is still on, or was cancelled for another reason, is never given back (1 Jan 2027)", async () => {
  const paid = { payments: [{ id: "pay", tenant_id: T, engagement_id: E, status: "succeeded", charge_type: "initial", provider: "manual", provider_payment_ref: null, total_amount_minor: 4900, refund_amount_minor: 0, currency: "ILS" }] };
  for (const booking of [{ status: "active" }, { status: "pending_payment" }, { status: "cancelled", cancellation_reason: "studio_cancelled" }]) {
    const r = await refundBooking(fakeService(world(booking, {}, paid)), { ...ids, reason: "x" });
    same(r.refundedMinor + r.leftForStudioMinor, 0);
  }
});

it("a booking another notice finished a moment ago is kept, never called gone (1 Jan 2027)", async () => {
  // This notice read it as waiting for payment; by the time it looked for clashes, another notice
  // had finished it. The clash check sees a second booking on the time, but nothing is let go.
  const w = world({ status: "active", payment_received_at: "2027-01-01T12:00:00Z" });
  w.engagements.push({ id: "e2", tenant_id: T, status: "active", booked_starts_at: START, booked_ends_at: END });
  const svc = fakeService(w) as unknown as { from: (t: string) => unknown };
  const realFrom = svc.from;
  let stale = true;
  svc.from = (t: string) => {
    const q = realFrom(t) as Record<string, unknown>;
    if (t !== "engagements" || !stale) return q;
    stale = false;
    const single = () => Promise.resolve({ data: { ...w.engagements[0], status: "pending_payment", payment_received_at: null }, error: null });
    const wrap: Record<string, unknown> = new Proxy(q, {
      get: (target, k) => (k === "single" ? single : typeof target[k as string] === "function"
        ? (...a: unknown[]) => ((target[k as string] as (...x: unknown[]) => unknown)(...a), wrap) : target[k as string]),
    });
    return wrap;
  };
  const r = await activateInitialEngagement(svc as unknown as SupabaseClient, T, E);
  same([r.status, r.skipped, r.timeGone ?? false], ["active", false, false]);
  same(w.engagements[0].status, "active");
});

it("what can't go back by itself is left for the studio, never called returned", async () => {
  const db = world(CANCELLED, {}, {
    payments: [
      { id: "cash", tenant_id: T, engagement_id: E, status: "succeeded", charge_type: "initial", provider: "manual", provider_payment_ref: null, total_amount_minor: 4900, refund_amount_minor: 0, currency: "ILS" },
      { id: "back", tenant_id: T, engagement_id: E, status: "refunded", charge_type: "initial", provider: "takbull", provider_payment_ref: "r", total_amount_minor: 1000, refund_amount_minor: 1000, currency: "ILS" },
    ],
  });
  const refund = await refundBooking(fakeService(db), { ...ids, reason: "Client cancelled in time" });
  same(refund, { refundedMinor: 0, currency: "ILS", leftForStudioMinor: 4900, uncertainMinor: 0 });
  same(db.payments.length, 2);
  const none = await refundBooking(fakeService(world(CANCELLED)), { ...ids, reason: "x" });
  same(none.refundedMinor + none.leftForStudioMinor, 0);
});

it("a set-up call that came off a plan payment isn't given back a second time", async () => {
  const db = world(CANCELLED, {}, {
    payments: [{ id: "call", tenant_id: T, engagement_id: E, status: "succeeded", charge_type: "initial", provider: "manual", provider_payment_ref: null, total_amount_minor: 4900, refund_amount_minor: 0, currency: "ILS" }],
    platform_payments: [{ id: "plan", setup_call_payment_id: "call", status: "pending" }],
  });
  same((await refundBooking(fakeService(db), { ...ids, reason: "x" })).leftForStudioMinor, 4900);
  db.platform_payments[0].status = "succeeded";
  same(await refundBooking(fakeService(db), { ...ids, reason: "x" }), { refundedMinor: 0, currency: null, leftForStudioMinor: 0, uncertainMinor: 0 });
});

it("a refund is written once, and never for more than was paid", async () => {
  const db = world({}, {}, {
    payments: [{ id: "pay", tenant_id: T, engagement_id: E, status: "succeeded", charge_type: "initial", provider: "manual", provider_payment_ref: null, total_amount_minor: 4900, refund_amount_minor: 0, currency: "ILS" }],
    document_queue: [],
  });
  const service = fakeService(db);
  const first = await refundPayment(service, { ...db.payments[0] }, { reason: "r", actorUserId: "admin" });
  same(first.ok && first.amountMinor, 4900);
  same(db.payments[0].status, "refunded");
  same(db.payments[1].total_amount_minor, -4900);
  same((await refundPayment(service, { ...db.payments[0] }, { reason: "r", actorUserId: "admin" })).ok, false);
  const tooMuch = world({}, {}, { payments: [{ id: "p", status: "succeeded", total_amount_minor: 100, refund_amount_minor: 60, provider: "manual" }] });
  same((await refundPayment(fakeService(tooMuch), { ...tooMuch.payments[0] }, { amountMinor: 41, reason: null, actorUserId: null })).ok, false);
});
