/**
 * Founder invitations (owner, 29 Dec 2026): only an address whose owner agreed to our marketing
 * emails gets one (Communications Law §30A); each is marked, logged once, and can be stopped.
 */
import { assertEquals, assertStringIncludes } from "jsr:@std/assert@^1";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { sendFounderInvitations } from "./founder-invitations.ts";
import type { UnsubscribeTokenPayload } from "./unsubscribe-token.ts";

type Row = Record<string, unknown>;

function world(agreed: Record<string, { person_id: string | null; lead_id: string | null }>) {
  const place = (id: string, over: Row = {}) => ({
    id, code: `FOUNDER-${id.toUpperCase()}`, email: `${id}@example.test`, monthly_agorot: 5100, last_day: "2027-01-14", coupon_id: "c", ended_at: null, invited_at: null, ...over,
  });
  const tables: Record<string, Row[]> = {
    platform_private_codes: [place("dana"), place("tal"), place("gal", { ended_at: "2026-12-29" }), place("noa")],
    platform_private_offer: [{ places: 5 }],
    tenants: [{ id: "hq", name: "OpalSwift", subdomain: "hq", custom_domain: null, legal_profile: { address: "1 Example St" } }],
    notification_log: [],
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
  const rpc = (_name: string, args: { p_email: string }) => Promise.resolve({ data: agreed[args.p_email] ? [agreed[args.p_email]] : [], error: null });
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
