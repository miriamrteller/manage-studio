/**
 * Founder invitations (owner, 29 Dec 2026): only an address whose owner agreed to our marketing
 * emails gets one (Communications Law §30A); each is marked, logged once, and can be stopped.
 */
import { assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@^1";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { sendFounderInvitations } from "./founder-invitations.ts";
import type { UnsubscribeTokenPayload } from "./unsubscribe-token.ts";

type Row = Record<string, unknown>;

interface CallState {
  chosen?: boolean;
  /** HQ's public booking list for the chosen package; null: not on it. */
  listed?: { online_booking: boolean; booking_closed: boolean } | null;
  listFails?: boolean;
  /** founder_invitation_free_until's answer for every place; "fail": the read fails. */
  freeUntil?: string | null | "fail";
}

function world(agreed: Record<string, { person_id: string | null; lead_id: string | null }>, call: CallState = {}) {
  const place = (id: string, over: Row = {}) => ({
    id, code: `FOUNDER-${id.toUpperCase()}`, email: `${id}@example.test`, monthly_agorot: 5100, last_day: "2027-01-14", coupon_id: "c", ended_at: null, invited_at: null, ...over,
  });
  const tables: Record<string, Row[]> = {
    platform_private_codes: [place("dana", { free_until: call.freeUntil === undefined ? null : "2027-01-31" }), place("tal"), place("gal", { ended_at: "2026-12-29" }), place("noa")],
    platform_private_offer: [{ places: 5 }],
    tenants: [{ id: "hq", name: "OpalSwift", subdomain: "hq", custom_domain: null, legal_profile: { address: "1 Example St" } }],
    notification_log: [],
    platform_setup_calls: call.chosen ? [{ offering_id: "call-1", current: true }] : [],
  };
  const from = (table: string) => {
    let rows = tables[table];
    let patch: Row | null = null;
    const q = {
      select: () => q,
      eq: (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] === v)), patch && rows.forEach((r) => Object.assign(r, patch)), q),
      in: (k: string, v: unknown[]) => ((rows = rows.filter((r) => v.includes(r[k]))), q),
      update: (p: Row) => ((patch = p), q),
      insert: (row: Row) => (tables[table].push(row), Promise.resolve({ error: null })),
      single: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
      maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => unknown) => resolve({ data: rows, error: null }),
    };
    return q;
  };
  const rpc = (name: string, args: { p_email: string }) => {
    if (name === "founder_invitation_free_until") {
      if (call.freeUntil === "fail") return Promise.resolve({ data: null, error: { message: "read failed" } });
      return Promise.resolve({ data: call.freeUntil ?? null, error: null });
    }
    if (name === "get_bookable_offerings_by_subdomain") {
      if (call.listFails) return Promise.resolve({ data: null, error: { message: "read failed" } });
      return Promise.resolve({ data: call.listed ? [{ id: "call-1", duration_mins: 15, ...call.listed }] : [], error: null });
    }
    return Promise.resolve({ data: agreed[args.p_email] ? [agreed[args.p_email]] : [], error: null });
  };
  return { tables, service: { from, rpc } as unknown as SupabaseClient };
}

Deno.test("only people who agreed are emailed; the rest are named, and an ended place never goes out", async () => {
  Deno.env.set("APP_ROOT_DOMAIN", "example.test");
  const { tables, service } = world({
    "dana@example.test": { person_id: "p1", lead_id: null },
    "gal@example.test": { person_id: "p3", lead_id: null },
    "noa@example.test": { person_id: null, lead_id: "l1" },
  });
  const sent: Array<{ to: string; subject: string; text: string }> = [];
  const tokens: UnsubscribeTokenPayload[] = [];
  const results = await sendFounderInvitations(service, ["dana", "tal", "gal", "noa"], {
    send: (m) => m.to.startsWith("noa") ? Promise.reject(new Error("mail server down")) : (sent.push(m), Promise.resolve({ id: "m1" })),
    signToken: (_s, payload) => (tokens.push(payload), Promise.resolve("tok")),
  });
  assertEquals(results, { dana: "sent", tal: "no_consent", gal: "ended", noa: "failed" });
  assertEquals(sent.map((m) => m.to), ["dana@example.test"]);
  assertEquals(sent[0].subject.startsWith("פרסומת"), true);
  assertStringIncludes(sent[0].text, "https://app.example.test/create-studio?offer=FOUNDER-DANA");
  assertStringIncludes(sent[0].text, "https://hq.example.test/unsubscribe/tok");
  assertStringIncludes(sent[0].text, "1 Example St");
  assertEquals(tokens[0], { v: 1, tid: "hq", pid: "p1", ch: "email" });
  assertEquals(tokens[1], { v: 1, tid: "hq", lid: "l1", ch: "email" });
  assertEquals(tables.platform_private_codes.map((p) => p.invited_at !== null), [true, false, false, false]);
  assertEquals(tables.notification_log.map((l) => [l.template_name, l.recipient_email, l.status]), [["founder_invitation", "dana@example.test", "sent"]]);
});

const DANA = { "dana@example.test": { person_id: "p1", lead_id: null } };
const BOOK_LINK = "https://hq.example.test/book/call-1#email=dana%40example.test&code=FOUNDER-DANA";

async function emailFor(call: CallState) {
  Deno.env.set("APP_ROOT_DOMAIN", "example.test");
  const { service } = world(DANA, call);
  const sent: Array<{ text: string; html: string }> = [];
  await sendFounderInvitations(service, ["dana"], {
    send: (m) => (sent.push(m), Promise.resolve({ id: "m1" })),
    signToken: () => Promise.resolve("tok"),
  });
  return sent[0];
}

Deno.test("the free call's booking link, with their email and code, when the call can be booked", async () => {
  const email = await emailFor({ chosen: true, listed: { online_booking: true, booking_closed: false } });
  assertStringIncludes(email.text, `Book my free call: ${BOOK_LINK}`);
  assertStringIncludes(email.text, "A free 15-minute set-up call.");
  assertStringIncludes(email.text, `לקבוע את השיחה שלי: ${BOOK_LINK}`);
  assertStringIncludes(email.html, BOOK_LINK.replace("&", "&amp;"));
});

Deno.test("no booking link when no call is chosen, it isn't listed, or booking has closed", async () => {
  for (const call of [
    {},
    { chosen: true, listed: null },
    { chosen: true, listed: { online_booking: false, booking_closed: false } },
    { chosen: true, listed: { online_booking: true, booking_closed: true } },
  ]) {
    const email = await emailFor(call);
    assertEquals(email.text.includes("/book/"), false, JSON.stringify(call));
    assertEquals(email.text.includes("Book my free call"), false, JSON.stringify(call));
  }
});

Deno.test("a failed read of the call sends nothing, rather than an email without its link", async () => {
  Deno.env.set("APP_ROOT_DOMAIN", "example.test");
  const { service, tables } = world(DANA, { chosen: true, listFails: true });
  const sent: unknown[] = [];
  await assertRejects(() => sendFounderInvitations(service, ["dana"], { send: (m) => (sent.push(m), Promise.resolve({ id: "m1" })), signToken: () => Promise.resolve("tok") }));
  assertEquals(sent.length, 0);
  assertEquals(tables.platform_private_codes.every((p) => p.invited_at === null), true);
});

Deno.test("\"Free until\" only when it is true as the email goes: the day is still ahead and no studio of theirs is on a plan", async () => {
  const yes = await emailFor({ freeUntil: "2027-01-31" });
  assertStringIncludes(yes.text, "Free until");
  assertStringIncludes(yes.text, "בחינם עד");
  // The place has a day, but the database says it wouldn't hold (passed, or a saved card).
  const no = await emailFor({ freeUntil: null });
  assertEquals(no.text.includes("Free until"), false);
  assertEquals(no.text.includes("בחינם עד"), false);
});

Deno.test("a failed read of the free-until day sends nothing for that place", async () => {
  Deno.env.set("APP_ROOT_DOMAIN", "example.test");
  const { service, tables } = world(DANA, { freeUntil: "fail" });
  const sent: unknown[] = [];
  const results = await sendFounderInvitations(service, ["dana"], { send: (m) => (sent.push(m), Promise.resolve({ id: "m1" })), signToken: () => Promise.resolve("tok") });
  assertEquals(results, { dana: "failed" });
  assertEquals(sent.length, 0);
  assertEquals(tables.platform_private_codes.find((p) => p.id === "dana")?.invited_at, null);
});
