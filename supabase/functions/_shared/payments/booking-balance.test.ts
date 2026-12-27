import { assertEquals } from "jsr:@std/assert@^1";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { ensureBookingBalance, retryFailedBookingBalances } from "./booking-balance.ts";

type Row = Record<string, unknown>;

/** A tiny in-memory stand-in for the few queries booking-balance makes. */
function fakeService(tables: Record<string, Row[]>, opts: { failInsertsInto?: Set<string> } = {}) {
  const from = (table: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    let max = Infinity;
    const rows = () => (tables[table] ?? []).filter((r) => filters.every((f) => f(r))).slice(0, max);
    const q = {
      select: () => q,
      eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
      is: (k: string, v: unknown) => (filters.push((r) => (r[k] ?? null) === v), q),
      gte: (k: string, v: string) => (filters.push((r) => String(r[k]) >= v), q),
      limit: (n: number) => ((max = n), q),
      maybeSingle: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => unknown) => resolve({ data: rows(), error: null }),
      insert: (row: Row) => {
        if (opts.failInsertsInto?.has(table)) return Promise.resolve({ error: new Error(`${table} insert failed`) });
        (tables[table] ??= []).push(row);
        return Promise.resolve({ error: null });
      },
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

const T = "t1";
const E = "e1";
const P = "p1";

function world(extra: Partial<Record<string, Row[]>> = {}): Record<string, Row[]> {
  return {
    engagements: [{
      id: E, tenant_id: T, person_id: "person1", offering_id: "o1", status: "active",
      booked_starts_at: "2027-03-10T08:00:00Z", discount_minor: 0, first_discount_minor: 0, discount_lines: [],
    }],
    offerings: [{
      id: "o1", name: "Facial", price_minor: 50000, currency: "ILS", offering_type: "appointment",
      booking_deposit: true, deposit_percent: 30,
    }],
    payments: [{ id: P, total_amount_minor: 15000 }],
    tenants: [{ id: T, currency: "ILS", language_default: "en" }],
    job_details: [],
    job_payment_requests: [],
    audit_log: [],
    ...extra,
  };
}

Deno.test("a deposit makes the rest a payment due on the booked day, once", async () => {
  const db = world();
  const service = fakeService(db);
  await ensureBookingBalance(service, { tenantId: T, engagementId: E, paymentId: P });
  await ensureBookingBalance(service, { tenantId: T, engagementId: E, paymentId: P });
  assertEquals(db.job_payment_requests.length, 1);
  assertEquals(db.job_payment_requests[0].amount_minor, 35000);
  assertEquals(db.job_payment_requests[0].due_date, "2027-03-10");
  assertEquals(db.job_payment_requests[0].label, "Balance: Facial");
});

Deno.test("a rest the studio cancelled, or a cancelled booking, is not made again", async () => {
  const cancelledRest = world({ job_payment_requests: [{ engagement_id: E, status: "cancelled", created_by: null }] });
  await ensureBookingBalance(fakeService(cancelledRest), { tenantId: T, engagementId: E, paymentId: P });
  assertEquals(cancelledRest.job_payment_requests.length, 1);

  const cancelledBooking = world();
  cancelledBooking.engagements[0].status = "cancelled";
  await ensureBookingBalance(fakeService(cancelledBooking), { tenantId: T, engagementId: E, paymentId: P });
  assertEquals(cancelledBooking.job_payment_requests.length, 0);
});

Deno.test("a rest that could not be saved is put right by the daily retry", async () => {
  const db = world({
    audit_log: [{
      tenant_id: T, entity_id: E, action: "booking_balance_failed",
      created_at: new Date().toISOString(), after_state: { payment_id: P },
    }],
  });
  // The first retry still fails: nothing is made, nothing throws.
  const failing = await retryFailedBookingBalances(fakeService(db, { failInsertsInto: new Set(["job_payment_requests"]) }));
  assertEquals(failing, { tried: 1, failed: 1 });
  assertEquals(db.job_payment_requests.length, 0);
  // The next day it works, and the rest is in Owed.
  const ok = await retryFailedBookingBalances(fakeService(db));
  assertEquals(ok, { tried: 1, failed: 0 });
  assertEquals(db.job_payment_requests.length, 1);
  assertEquals(db.job_payment_requests[0].amount_minor, 35000);
});

Deno.test("full price paid: nothing is owed", async () => {
  const paidInFull = world({ payments: [{ id: P, total_amount_minor: 50000 }] });
  await ensureBookingBalance(fakeService(paidInFull), { tenantId: T, engagementId: E, paymentId: P });
  assertEquals(paidInFull.job_payment_requests.length, 0);
});

// Bug: a deposit recorded by hand (or confirmed from a payment screenshot) was owed twice, once
// as a month part and once as the booking balance. A booking's rest is now always the balance.
Deno.test("bug booking-rest-owed-twice: part of the price recorded on a package without a deposit is the balance", async () => {
  const noDeposit = world();
  noDeposit.offerings[0].booking_deposit = false;
  await ensureBookingBalance(fakeService(noDeposit), { tenantId: T, engagementId: E, paymentId: P });
  assertEquals(noDeposit.job_payment_requests.length, 1);
  assertEquals(noDeposit.job_payment_requests[0].amount_minor, 35000);
});

Deno.test("a class's first month is not a booking: its part stays a month part", async () => {
  const classPlace = world();
  classPlace.offerings[0].offering_type = "class";
  await ensureBookingBalance(fakeService(classPlace), { tenantId: T, engagementId: E, paymentId: P });
  assertEquals(classPlace.job_payment_requests.length, 0);
});
