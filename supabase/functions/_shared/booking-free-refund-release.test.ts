/**
 * Free bookings, money back on a cancel in time, and unpaid times that are let go (owner, 29 Dec
 * 2026). Money rules: nothing is confirmed free while something is owed, nothing is called returned
 * when it wasn't, and no unpaid booking is let go unless the studio chose that for the package.
 */
import { assertEquals } from "jsr:@std/assert@^1";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { confirmFreeBooking } from "./confirm-free-booking.ts";
import { letUnpaidTimeGo } from "./let-unpaid-time-go.ts";
import { activateInitialEngagement } from "./payments/finalise-payment.ts";
import { refundBooking } from "./payments/refund-booking.ts";
import { refundPayment } from "./payments/refund-payment.ts";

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
  return { from, rpc: () => Promise.resolve({ data: null, error: null }) } as unknown as SupabaseClient;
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

Deno.test("a booking is confirmed free only when nothing is owed", async () => {
  const owes = world();
  assertEquals(await confirmFreeBooking(fakeService(owes), ids), "not_free");
  const part = world({ first_discount_minor: 4899, discount_lines: [{ kind: "coupon", amount_minor: 4899, first_only: true }] });
  assertEquals(await confirmFreeBooking(fakeService(part), ids), "not_free");
  assertEquals(part.engagements[0].status, "pending_payment");

  const free = world(FREE);
  const service = fakeService(free);
  assertEquals(await confirmFreeBooking(service, ids), "confirmed");
  assertEquals(free.engagements[0].status, "active");
  assertEquals(free.payments.length, 0);
  // Pressed twice: confirmed once.
  assertEquals(await confirmFreeBooking(service, ids), "already");
});

Deno.test("a class is never confirmed free, and a time that went is not confirmed", async () => {
  assertEquals(await confirmFreeBooking(fakeService(world(FREE, { offering_type: "class" })), ids), "not_free");
  const taken = world(FREE);
  taken.engagements.push({ id: "e2", tenant_id: T, status: "active", booked_starts_at: START, booked_ends_at: END });
  assertEquals(await confirmFreeBooking(fakeService(taken), ids), "time_gone");
  assertEquals(await confirmFreeBooking(fakeService(world({ ...FREE, status: "cancelled" })), ids), "time_gone");
});

Deno.test("an unpaid booking is kept unless the studio lets the time go", async () => {
  const kept = world();
  assertEquals(await letUnpaidTimeGo(fakeService(kept), ids), false);
  assertEquals(kept.engagements[0].status, "pending_payment");

  const go = world({}, { release_unpaid: true });
  assertEquals(await letUnpaidTimeGo(fakeService(go), ids), true);
  assertEquals(go.engagements[0].status, "cancelled");
  assertEquals(go.engagements[0].cancellation_reason, "unpaid_released");
});

Deno.test("a time is never let go when the client pays another way, or the studio takes no cards", async () => {
  const release = { release_unpaid: true };
  const cash = world({}, release, { client_payment_proofs: [{ id: "x", engagement_id: E, pay_method: "cash", proof_path: null }] });
  assertEquals(await letUnpaidTimeGo(fakeService(cash), ids), false);
  // Only having opened the page is not a way to pay.
  const opened = world({}, release, { client_payment_proofs: [{ id: "x", engagement_id: E, pay_method: null, proof_path: null }] });
  assertEquals(await letUnpaidTimeGo(fakeService(opened), ids), true);
  const paid = world({}, release, { payments: [{ id: "pay", engagement_id: E, status: "succeeded" }] });
  assertEquals(await letUnpaidTimeGo(fakeService(paid), ids), false);
  const offline = world({}, release, { tenants: [{ id: T, payment_provider: "offline", takes_cards: true }] });
  assertEquals(await letUnpaidTimeGo(fakeService(offline), ids), false);
});

Deno.test("a payment just after the time was let go brings the booking back while it is free", async () => {
  const late = { status: "cancelled", cancellation_reason: "unpaid_released", cancelled_at: "x" };
  const back = world(late, { release_unpaid: true });
  const r = await activateInitialEngagement(fakeService(back), T, E);
  assertEquals([r.status, r.skipped], ["active", false]);
  assertEquals(back.engagements[0].status, "active");
  assertEquals(back.engagements[0].cancellation_reason, null);

  const taken = world(late, { release_unpaid: true });
  taken.engagements.push({ id: "e2", tenant_id: T, status: "active", booked_starts_at: START, booked_ends_at: END });
  const t = await activateInitialEngagement(fakeService(taken), T, E);
  assertEquals([t.skipped, t.timeGone], [true, true]);
  assertEquals(taken.engagements[0].status, "cancelled");

  // Someone is paying for it right now.
  const held = world(late, { release_unpaid: true }, {
    scheduling_holds: [{ id: "h", tenant_id: T, released_at: null, expires_at: END, starts_at: START, ends_at: END }],
  });
  assertEquals((await activateInitialEngagement(fakeService(held), T, E)).timeGone, true);

  // A booking cancelled for any other reason stays cancelled, as before.
  const cancelled = world({ status: "cancelled", cancellation_reason: "client_cancelled" }, { release_unpaid: true });
  const c = await activateInitialEngagement(fakeService(cancelled), T, E);
  assertEquals([c.skipped, c.timeGone ?? false], [true, false]);
});

Deno.test("what can't go back by itself is left for the studio, never called returned", async () => {
  const db = world({}, {}, {
    payments: [
      { id: "cash", tenant_id: T, engagement_id: E, status: "succeeded", charge_type: "initial", provider: "manual", provider_payment_ref: null, total_amount_minor: 4900, refund_amount_minor: 0, currency: "ILS" },
      { id: "back", tenant_id: T, engagement_id: E, status: "refunded", charge_type: "initial", provider: "takbull", provider_payment_ref: "r", total_amount_minor: 1000, refund_amount_minor: 1000, currency: "ILS" },
    ],
  });
  const refund = await refundBooking(fakeService(db), { ...ids, reason: "Client cancelled in time" });
  assertEquals(refund, { refundedMinor: 0, currency: "ILS", leftForStudioMinor: 4900 });
  assertEquals(db.payments.length, 2);
  const none = await refundBooking(fakeService(world()), { ...ids, reason: "x" });
  assertEquals(none.refundedMinor + none.leftForStudioMinor, 0);
});

Deno.test("a set-up call that came off a plan payment isn't given back a second time", async () => {
  const db = world({}, {}, {
    payments: [{ id: "call", tenant_id: T, engagement_id: E, status: "succeeded", charge_type: "initial", provider: "manual", provider_payment_ref: null, total_amount_minor: 4900, refund_amount_minor: 0, currency: "ILS" }],
    platform_payments: [{ id: "plan", setup_call_payment_id: "call", status: "pending" }],
  });
  assertEquals((await refundBooking(fakeService(db), { ...ids, reason: "x" })).leftForStudioMinor, 4900);
  db.platform_payments[0].status = "succeeded";
  assertEquals(await refundBooking(fakeService(db), { ...ids, reason: "x" }), { refundedMinor: 0, currency: null, leftForStudioMinor: 0 });
});

Deno.test("a refund is written once, and never for more than was paid", async () => {
  const db = world({}, {}, {
    payments: [{ id: "pay", tenant_id: T, engagement_id: E, status: "succeeded", charge_type: "initial", provider: "manual", provider_payment_ref: null, total_amount_minor: 4900, refund_amount_minor: 0, currency: "ILS" }],
    document_queue: [],
  });
  const service = fakeService(db);
  const first = await refundPayment(service, { ...db.payments[0] }, { reason: "r", actorUserId: "admin" });
  assertEquals(first.ok && first.amountMinor, 4900);
  assertEquals(db.payments[0].status, "refunded");
  assertEquals(db.payments[1].total_amount_minor, -4900);
  assertEquals((await refundPayment(service, { ...db.payments[0] }, { reason: "r", actorUserId: "admin" })).ok, false);
  const tooMuch = world({}, {}, { payments: [{ id: "p", status: "succeeded", total_amount_minor: 100, refund_amount_minor: 60, provider: "manual" }] });
  assertEquals((await refundPayment(fakeService(tooMuch), { ...tooMuch.payments[0] }, { amountMinor: 41, reason: null, actorUserId: null })).ok, false);
});
