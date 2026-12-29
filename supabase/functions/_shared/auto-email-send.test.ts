import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { findDue, runAutoEmails, type AutoEmailDeps, type AutoEmailTenant, type Counts } from "./auto-email-send.ts";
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
      is: (c: string, v: unknown) => ((out = out.filter((r) => (r[c] ?? null) === v)), q),
      order: () => q,
      then: (resolve: (v: { data: Row[]; error: null }) => unknown) => resolve({ data: out, error: null }),
    };
    return q;
  };
  return { from: (t: string) => query(tables[t] ?? []) } as unknown as SupabaseClient;
}

const tenant: AutoEmailTenant = { id: "t1", name: "Bella", primary_color: null, class_reminders: {} };

function rule(
  event: string,
  direction: string,
  days: number,
  offering_id: string | null = null,
  extra: Record<string, unknown> = {},
): AutoEmailRule {
  return parseAutoEmailRule({
    id: "r1",
    event,
    direction,
    days,
    offering_id,
    kind: "service",
    words: { subject: { en: "Welcome", he: "ברוכים הבאים" }, message: { en: "Hi", he: "היי" } },
    enabled: true,
    ...extra,
  })!;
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

Deno.test("birthday: every client with a birthday in a studio without classes (29 Dec 2026)", async () => {
  const service = fakeService({
    engagements: [],
    people: [
      { id: "p1", tenant_id: "t1", date_of_birth: "1990-01-05" },
      { id: "p2", tenant_id: "t1", date_of_birth: "1990-01-06" },
      { id: "p3", tenant_id: "t1", date_of_birth: null },
      { id: "p4", tenant_id: "t2", date_of_birth: "1990-01-05" },
    ],
  });
  const due = await findDue(service, { ...tenant, teaches_classes: false }, rule("birthday", "on", 0), "2027-01-05");
  assertEquals(due.map((d) => d.personId), ["p1"]);
});

Deno.test("first_booking: a client's first appointment or project, booked that day (29 Dec 2026)", async () => {
  const service = fakeService({
    offerings,
    engagements: [
      // p1: first ever booking, made on the day.
      { id: "a", tenant_id: "t1", person_id: "p1", offering_id: "facial", status: "active", created_at: "2027-01-05T08:00:00Z" },
      // p2: booked before, so not their first.
      { id: "b", tenant_id: "t1", person_id: "p2", offering_id: "facial", status: "cancelled", created_at: "2026-11-01T08:00:00Z" },
      { id: "c", tenant_id: "t1", person_id: "p2", offering_id: "facial", status: "active", created_at: "2027-01-05T09:00:00Z" },
      // p3: a class enrolment is not a booking.
      { id: "d", tenant_id: "t1", person_id: "p3", offering_id: "ballet", status: "active", created_at: "2027-01-05T09:00:00Z" },
      // p4: another studio.
      { id: "e", tenant_id: "t2", person_id: "p4", offering_id: "facial", status: "active", created_at: "2027-01-05T09:00:00Z" },
    ],
  });
  const due = await findDue(service, tenant, rule("first_booking", "after", 1), "2027-01-05");
  assertEquals(due.map((d) => d.personId), ["p1"]);
});

Deno.test("anniversary: appointments and projects a year before that day (29 Dec 2026)", async () => {
  const service = fakeService({
    offerings,
    engagements: [
      { id: "a", tenant_id: "t1", person_id: "p1", offering_id: "facial", status: "active", booked_starts_at: "2026-01-05T08:00:00Z" },
      { id: "b", tenant_id: "t1", person_id: "p2", offering_id: "facial", status: "cancelled", booked_starts_at: "2026-01-05T09:00:00Z" },
      { id: "c", tenant_id: "t1", person_id: "p3", offering_id: "facial", status: "active", booked_starts_at: "2026-01-06T09:00:00Z" },
      { id: "d", tenant_id: "t1", person_id: "p4", offering_id: "ballet", status: "active", booked_starts_at: "2026-01-05T09:00:00Z" },
    ],
  });
  const due = await findDue(service, tenant, rule("anniversary", "on", 0), "2027-01-05");
  assertEquals(due.map((d) => d.subjectId), ["a"]);
});

// --- Sending: the three promises to clients (coordinator, 22 Dec 2026) -----------------------

/** A fuller stand-in: notification_log claims are unique per studio, template and dunning_key, as in the database. */
function fakeSendingService(tables: Record<string, Row[]>, optedIn: string[] = []) {
  const log: Row[] = [];
  const base = fakeService(tables) as unknown as { from: (t: string) => Record<string, unknown> };
  const service = {
    rpc: (_fn: string, args: { p_person_ids: string[] }) =>
      Promise.resolve({ data: args.p_person_ids.filter((id) => optedIn.includes(id)), error: null }),
    from: (t: string) => {
      if (t === "notification_log") {
        return {
          insert: (row: Row) => {
            const key = (row.variables as Row).dunning_key;
            const taken = log.some((r) =>
              r.tenant_id === row.tenant_id && r.template_name === row.template_name &&
              (r.variables as Row).dunning_key === key && ["pending", "sent"].includes(r.status as string)
            );
            const saved = { ...row, id: `log${log.length + 1}` };
            if (!taken) log.push(saved);
            const result = taken ? { data: null, error: { message: "duplicate key" } } : { data: { id: saved.id }, error: null };
            return { select: () => ({ single: () => Promise.resolve(result) }) };
          },
          update: (patch: Row) => ({
            in: (_c: string, ids: string[]) => {
              for (const r of log) if (ids.includes(r.id as string)) Object.assign(r, patch);
              return Promise.resolve({ error: null });
            },
          }),
        };
      }
      if (t === "tenants") {
        return { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: { subdomain: "bella", custom_domain: null, legal_profile: {} }, error: null }) }) }) };
      }
      return base.from(t);
    },
  } as unknown as SupabaseClient;
  return { service, log };
}

function deps(sent: string[]): AutoEmailDeps {
  return {
    send: ((o: { to: string }) => {
      sent.push(o.to);
      return Promise.resolve({ id: "m" });
    }) as unknown as AutoEmailDeps["send"],
    signToken: (() => Promise.resolve("tok")) as unknown as AutoEmailDeps["signToken"],
  };
}

const sendingTenant: AutoEmailTenant = {
  ...tenant,
  subdomain: "bella",
  custom_domain: null,
  contact_email: "studio@example.com",
  from_email: null,
  from_email_verified_at: null,
};

function enrolledOn(day: string): Record<string, Row[]> {
  return {
    offerings,
    engagements: [{ id: "e1", tenant_id: "t1", person_id: "p1", offering_id: "ballet", status: "active", created_at: `${day}T08:00:00Z` }],
    people: [{ id: "p1", tenant_id: "t1", name: "Dana Thornby", email: "dana@example.com", account_id: null }],
    accounts: [],
    contact_preferences: [],
    consent_records: [],
  };
}

Deno.env.set("APP_ROOT_DOMAIN", "opalswift.test");
Deno.env.set("PLATFORM_EMAIL_DOMAIN", "opalswift.test");
const zero = (): Counts => ({ sent: 0, skipped: 0, failed: 0 });

Deno.test("never sends for a day before the email was switched on (no catching up on past days)", async () => {
  // Sunday 3 Jan 2027 covers Shabbat 2 Jan too. Someone enrolled on Friday 1 Jan, so a
  // "1 day after someone enrols" email was due on Shabbat and moves to Sunday...
  const sent: string[] = [];
  const { service } = fakeSendingService(enrolledOn("2027-01-01"));
  await runAutoEmails(service, sendingTenant, [rule("enrolled", "after", 1, null, { enabled_since: "2027-01-01T10:00:00Z" })], "2027-01-03", zero(), deps(sent));
  assertEquals(sent, ["dana@example.com"]);

  // ...but not when the email was only added (or switched back on) on Sunday itself.
  const sentNew: string[] = [];
  const fresh = fakeSendingService(enrolledOn("2027-01-01"));
  await runAutoEmails(fresh.service, sendingTenant, [rule("enrolled", "after", 1, null, { enabled_since: "2027-01-03T06:00:00Z" })], "2027-01-03", zero(), deps(sentNew));
  assertEquals(sentNew, []);
});

Deno.test("a studio paying OpalSwift, as an HQ client, never gets HQ's automatic client emails", async () => {
  const r = rule("enrolled", "after", 1, null, { enabled_since: "2027-01-01T00:00:00Z" });
  const tables = enrolledOn("2027-01-04");
  const sent: string[] = [];
  const { service } = fakeSendingService({
    ...tables,
    platform_hq_clients: [{ tenant_id: "studio-1", hq_tenant_id: "t1", hq_person_id: "p1" }],
  });
  await runAutoEmails(service, sendingTenant, [r], "2027-01-05", zero(), deps(sent));
  assertEquals(sent, []);
  // The same person, not a paying studio, gets it.
  const control: string[] = [];
  await runAutoEmails(fakeSendingService(enrolledOn("2027-01-04")).service, sendingTenant, [r], "2027-01-05", zero(), deps(control));
  assertEquals(control, ["dana@example.com"]);
});

Deno.test("a repeated morning run never sends the same email twice", async () => {
  const sent: string[] = [];
  const { service, log } = fakeSendingService(enrolledOn("2027-01-04"));
  const r = rule("enrolled", "after", 1, null, { enabled_since: "2027-01-01T00:00:00Z" });
  const first = zero();
  await runAutoEmails(service, sendingTenant, [r], "2027-01-05", first, deps(sent));
  const second = zero();
  await runAutoEmails(service, sendingTenant, [r], "2027-01-05", second, deps(sent));
  assertEquals(sent, ["dana@example.com"]);
  assertEquals(first.sent, 1);
  assertEquals(second, { sent: 0, skipped: 1, failed: 0 });
  assertEquals(log.length, 1);
  assertEquals(log[0].status, "sent");
});

Deno.test("news and offers never reach someone who unsubscribed or never agreed", async () => {
  const offer = rule("enrolled", "after", 1, null, { enabled_since: "2027-01-01T00:00:00Z", kind: "marketing" });
  // Unsubscribed: their latest marketing answer is no, so marketing_optins leaves them out.
  const sent: string[] = [];
  const out = zero();
  await runAutoEmails(fakeSendingService(enrolledOn("2027-01-04"), []).service, sendingTenant, [offer], "2027-01-05", out, deps(sent));
  assertEquals(sent, []);
  assertEquals(out.skipped, 1);

  // Agreed: they get it, marked as an advertisement with the unsubscribe link.
  const subjects: string[] = [];
  const agreedDeps: AutoEmailDeps = {
    ...deps([]),
    send: ((o: { subject: string; text: string }) => {
      subjects.push(o.subject);
      assertEquals(o.text.includes("/unsubscribe/tok"), true);
      return Promise.resolve({ id: "m" });
    }) as unknown as AutoEmailDeps["send"],
  };
  await runAutoEmails(fakeSendingService(enrolledOn("2027-01-04"), ["p1"]).service, sendingTenant, [offer], "2027-01-05", zero(), agreedDeps);
  assertEquals(subjects.length, 1);
  assertEquals(subjects[0].startsWith("פרסומת: "), true);

  // Turned all email off: nothing, not even an email about their class.
  const tables = enrolledOn("2027-01-04");
  tables.contact_preferences = [{ tenant_id: "t1", person_id: "p1", email_opted_in: false, account_member_id: null }];
  const sentOff: string[] = [];
  await runAutoEmails(fakeSendingService(tables, ["p1"]).service, sendingTenant, [rule("enrolled", "after", 1, null, { enabled_since: "2027-01-01T00:00:00Z" })], "2027-01-05", zero(), deps(sentOff));
  assertEquals(sentOff, []);
});

Deno.test("a gift: each client's own code in the email, made only for those it goes to (29 Dec 2026)", async () => {
  const offer = rule("enrolled", "after", 1, null, {
    enabled_since: "2027-01-01T00:00:00Z",
    kind: "marketing",
    gift: { type: "discount", unit: "percent", value: 15, days: 30 },
  });
  const made: Array<{ email: string; lastDay: string }> = [];
  const texts: string[] = [];
  const giftDeps: AutoEmailDeps = {
    ...deps([]),
    makeGiftCode: ((_s: unknown, _t: string, _r: unknown, email: string, lastDay: string) => {
      made.push({ email, lastDay });
      return Promise.resolve("GIFT-ABC234");
    }) as unknown as AutoEmailDeps["makeGiftCode"],
    send: ((o: { text: string }) => {
      texts.push(o.text);
      return Promise.resolve({ id: "m" });
    }) as unknown as AutoEmailDeps["send"],
  };
  // Never agreed: no email, and no code made.
  await runAutoEmails(fakeSendingService(enrolledOn("2027-01-04"), []).service, sendingTenant, [offer], "2027-01-05", zero(), giftDeps);
  assertEquals(made.length, 0);
  // Agreed: one code, for their email, until 30 days on, in the email.
  await runAutoEmails(fakeSendingService(enrolledOn("2027-01-04"), ["p1"]).service, sendingTenant, [offer], "2027-01-05", zero(), giftDeps);
  assertEquals(made.map((m) => m.lastDay), ["2027-02-04"]);
  assertEquals(texts.length, 1);
  assertEquals(texts[0].includes("GIFT-ABC234"), true);
  assertEquals(texts[0].includes("15%"), true);
});

Deno.test("inactive or withdrawn people get nothing, except an email meant for people who left", async () => {
  for (const status of ["inactive", "withdrawn"]) {
    const tables = enrolledOn("2027-01-04");
    tables.people = [{ ...tables.people[0], status }];
    const sent: string[] = [];
    const out = zero();
    await runAutoEmails(fakeSendingService(tables).service, sendingTenant, [rule("enrolled", "after", 1, null, { enabled_since: "2027-01-01T00:00:00Z" })], "2027-01-05", out, deps(sent));
    assertEquals(sent, [], status);
    assertEquals(out.skipped, 1);
  }

  // "We miss you": their class ended 30 days ago and the studio marked them Withdrawn. It still goes.
  const left = {
    offerings,
    engagements: [
      { id: "e1", tenant_id: "t1", person_id: "p1", offering_id: "ballet", status: "withdrawn", cancelled_at: "2027-01-05T10:00:00Z", updated_at: "2027-01-05T10:00:00Z" },
    ],
    people: [{ id: "p1", tenant_id: "t1", name: "Dana Thornby", email: "dana@example.com", account_id: null, status: "withdrawn" }],
    accounts: [],
    contact_preferences: [],
    consent_records: [],
  };
  const sent: string[] = [];
  await runAutoEmails(fakeSendingService(left).service, sendingTenant, [rule("last_visit", "after", 30, null, { enabled_since: "2027-01-01T00:00:00Z" })], "2027-02-04", zero(), deps(sent));
  assertEquals(sent, ["dana@example.com"]);
});
