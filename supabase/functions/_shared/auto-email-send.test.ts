import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { findDue, type AutoEmailTenant } from "./auto-email-send.ts";
import { parseAutoEmailRule, type AutoEmailRule } from "./email-dist/autoEmails.js";

type Row = Record<string, unknown>;

/** A tiny stand-in for the Supabase query builder: eq, in, not in, not null, gte, lt, order. */
function fakeService(tables: Record<string, Row[]>): SupabaseClient {
  const query = (rows: Row[]) => {
    let out = [...rows];
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => ((out = out.filter((r) => r[c] === v)), q),
      in: (c: string, v: unknown[]) => ((out = out.filter((r) => v.includes(r[c]))), q),
      gte: (c: string, v: string) => ((out = out.filter((r) => typeof r[c] === "string" && (r[c] as string) >= v)), q),
      lt: (c: string, v: string) => ((out = out.filter((r) => typeof r[c] === "string" && (r[c] as string) < v)), q),
      not: (c: string, op: string, v: string) => {
        if (op === "is") out = out.filter((r) => r[c] !== null && r[c] !== undefined);
        if (op === "in") {
          const list = v.replace(/[()]/g, "").split(",");
          out = out.filter((r) => !list.includes(String(r[c])));
        }
        return q;
      },
      order: () => q,
      then: (resolve: (v: { data: Row[]; error: null }) => unknown) => resolve({ data: out, error: null }),
    };
    return q;
  };
  return { from: (t: string) => query(tables[t] ?? []) } as unknown as SupabaseClient;
}

const tenant: AutoEmailTenant = { id: "t1", name: "Bella", primary_color: null, class_reminders: {} };

function rule(event: string, direction: string, days: number, offering_id: string | null = null): AutoEmailRule {
  return parseAutoEmailRule({ id: "r1", event, direction, days, offering_id, kind: "service", words: {}, enabled: true })!;
}

const offerings: Row[] = [
  { id: "ballet", tenant_id: "t1", name: "Ballet", offering_type: "class", day_of_week: 0, start_time: "16:30:00", end_time: "17:15:00", location: null, seasons: null },
  { id: "facial", tenant_id: "t1", name: "Facial", offering_type: "appointment", day_of_week: null, start_time: null, end_time: null, location: null, seasons: null },
];

Deno.test("enrolled: class enrolments made on the event day (Israel time)", async () => {
  const service = fakeService({
    offerings,
    engagements: [
      // 3 Jan 2027 00:30 in Israel is 2 Jan 22:30 UTC.
      { id: "e1", tenant_id: "t1", person_id: "p1", offering_id: "ballet", status: "active", created_at: "2027-01-02T22:30:00Z" },
      { id: "e2", tenant_id: "t1", person_id: "p2", offering_id: "ballet", status: "cancelled", created_at: "2027-01-03T08:00:00Z" },
      { id: "e3", tenant_id: "t1", person_id: "p3", offering_id: "facial", status: "active", created_at: "2027-01-03T08:00:00Z" },
      { id: "e4", tenant_id: "t1", person_id: "p4", offering_id: "ballet", status: "active", created_at: "2027-01-03T22:30:00Z" },
    ],
  });
  const due = await findDue(service, tenant, rule("enrolled", "after", 1), "2027-01-03");
  assertEquals(due.map((d) => d.personId), ["p1"]);
  assertEquals(due[0].about, { en: "Ballet", he: "Ballet" });
});

Deno.test("booking: appointments on the event day, with the studio's time", async () => {
  const service = fakeService({
    offerings,
    engagements: [
      { id: "b1", tenant_id: "t1", person_id: "p1", offering_id: "facial", status: "active", booked_starts_at: "2027-01-05T08:00:00Z" },
      { id: "b2", tenant_id: "t1", person_id: "p2", offering_id: "facial", status: "cancelled", booked_starts_at: "2027-01-05T09:00:00Z" },
      { id: "b3", tenant_id: "t1", person_id: "p3", offering_id: "facial", status: "active", booked_starts_at: "2027-01-06T09:00:00Z" },
    ],
  });
  const due = await findDue(service, tenant, rule("booking", "before", 1), "2027-01-05");
  assertEquals(due.map((d) => d.subjectId), ["b1"]);
  assertEquals(due[0].about?.he.includes("10:00"), true);
});

Deno.test("last_visit: only people with nothing booked or enrolled since", async () => {
  const service = fakeService({
    offerings,
    engagements: [
      { id: "a", tenant_id: "t1", person_id: "p1", offering_id: "facial", status: "active", booked_starts_at: "2027-01-05T08:00:00Z", updated_at: "2027-01-01T00:00:00Z" },
      { id: "b", tenant_id: "t1", person_id: "p2", offering_id: "facial", status: "active", booked_starts_at: "2027-01-05T09:00:00Z", updated_at: "2027-01-01T00:00:00Z" },
      { id: "c", tenant_id: "t1", person_id: "p2", offering_id: "facial", status: "active", booked_starts_at: "2027-01-20T09:00:00Z", updated_at: "2027-01-01T00:00:00Z" },
      { id: "d", tenant_id: "t1", person_id: "p3", offering_id: "ballet", status: "withdrawn", cancelled_at: "2027-01-05T10:00:00Z", updated_at: "2027-01-05T10:00:00Z" },
      { id: "e", tenant_id: "t1", person_id: "p4", offering_id: "ballet", status: "withdrawn", cancelled_at: "2027-01-05T10:00:00Z", updated_at: "2027-01-05T10:00:00Z" },
      { id: "f", tenant_id: "t1", person_id: "p4", offering_id: "ballet", status: "active", updated_at: "2027-01-06T10:00:00Z" },
    ],
  });
  const due = await findDue(service, tenant, rule("last_visit", "after", 30), "2027-01-05");
  assertEquals(due.map((d) => d.personId).sort(), ["p1", "p3"]);
});

Deno.test("birthday: current pupils born on that day of the year", async () => {
  const service = fakeService({
    engagements: [
      { tenant_id: "t1", person_id: "p1", offering_id: "ballet", status: "active" },
      { tenant_id: "t1", person_id: "p2", offering_id: "ballet", status: "active" },
      { tenant_id: "t1", person_id: "p3", offering_id: "ballet", status: "cancelled" },
    ],
    people: [
      { id: "p1", tenant_id: "t1", date_of_birth: "2018-01-05" },
      { id: "p2", tenant_id: "t1", date_of_birth: "2018-01-06" },
      { id: "p3", tenant_id: "t1", date_of_birth: "2018-01-05" },
    ],
  });
  const due = await findDue(service, tenant, rule("birthday", "on", 0), "2027-01-05");
  assertEquals(due.map((d) => d.personId), ["p1"]);
});
