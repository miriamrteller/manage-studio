import { assertEquals } from "jsr:@std/assert@^1";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";

Deno.env.set("GOOGLE_CALENDAR_MOCK", "true");
const { syncWaitingBookings } = await import("./sync-waiting-bookings.ts");

type Row = Record<string, unknown>;

/** A tiny in-memory stand-in for the queries the sweep and the sync make. */
function fakeService(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    let max = Infinity;
    let patch: Row | null = null;
    const rows = () => (tables[table] ?? []).filter((r) => filters.every((f) => f(r))).slice(0, max);
    const q = {
      select: () => q,
      eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
      in: (k: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[k])), q),
      is: (k: string, v: unknown) => (filters.push((r) => (r[k] ?? null) === v), q),
      not: (k: string, op: string, v: unknown) => (
        filters.push((r) =>
          op === "in"
            ? !String(v).slice(1, -1).split(",").includes(String(r[k]))
            : (r[k] ?? null) !== v
        ), q
      ),
      gt: (k: string, v: string) => (filters.push((r) => String(r[k]) > v), q),
      order: () => q,
      limit: (n: number) => ((max = n), q),
      update: (p: Row) => ((patch = p), q),
      maybeSingle: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => unknown) => {
        if (patch) for (const r of rows()) Object.assign(r, patch);
        return resolve({ data: rows(), error: null });
      },
    };
    return q;
  };
  const rpc = () => Promise.resolve({ data: null, error: null });
  return { from, rpc } as unknown as SupabaseClient;
}

const NOW = new Date("2026-12-28T08:00:00Z");

function world(): Record<string, Row[]> {
  const booking = (id: string, status: string, startsAt = "2026-12-29T09:00:00Z") => ({
    id, tenant_id: "t1", status, booked_starts_at: startsAt, booked_ends_at: "2026-12-29T10:00:00Z",
    google_event_id: null, offering_id: "o1", person_id: "p1",
  });
  return {
    tenants: [{ id: "t1", subdomain: "hq", early_features: false, google_calendar_refresh_token_enc: "x", language_default: "en" }],
    engagements: [
      booking("unpaid", "pending_payment"),
      booking("paid", "active"),
      booking("cancelled", "cancelled"),
      booking("past", "pending_payment", "2026-12-01T09:00:00Z"),
    ],
    offerings: [{ id: "o1", name: "Facial" }],
    people: [{ id: "p1", name: "Dana", email: null }],
  };
}

Deno.test("every upcoming booking that took its time goes into Google Calendar, paid or not", async () => {
  const db = world();
  const { synced } = await syncWaitingBookings(fakeService(db), NOW);
  assertEquals(synced, 2);
  const inCalendar = db.engagements.filter((e) => e.google_event_id).map((e) => e.id).sort();
  assertEquals(inCalendar, ["paid", "unpaid"]);
});

Deno.test("a studio without Google Calendar connected is left alone", async () => {
  const db = world();
  db.tenants[0].google_calendar_refresh_token_enc = null;
  const { synced } = await syncWaitingBookings(fakeService(db), NOW);
  assertEquals(synced, 0);
});

Deno.test("a booking that no longer takes its time leaves the calendar (cancelled while unpaid)", async () => {
  const db = world();
  const cancelled = db.engagements.find((e) => e.id === "cancelled")!;
  cancelled.google_event_id = "evt-old";
  const { removed } = await syncWaitingBookings(fakeService(db), NOW);
  assertEquals(removed, 1);
  assertEquals(cancelled.google_event_id, null);
});
