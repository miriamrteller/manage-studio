/**
 * app.<root> with separate logins (28 Dec 2026): a studio-key login of the email gets its own
 * studio's sign-in email; plain logins, other pages and unknown emails get nothing.
 * Run: cd supabase/functions && deno test --allow-env --allow-read _shared/own-studio-link.test.ts
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { OWN_STUDIO_LINK_LIMITS, ownStudioLinkAllowed, sendOwnStudioLinks } from "./own-studio-link.ts";
import { studioLoginKey } from "./email-dist/studioLogin.js";

const ROOT = "opalswift.com";
const APP = "https://app.opalswift.com/auth/callback?login_method=magic_link";
const KEYED = "11111111-1111-1111-1111-111111111111";
const PLAIN = "22222222-2222-2222-2222-222222222222";
const EMAIL = "owner@example.com";

const HQ = "99999999-9999-9999-9999-999999999999";

async function fake(opts: { keyedLoginEmail?: string } = {}) {
  const sent: string[] = [];
  const counts = new Map<string, number>();
  const lookups = { profiles: 0 };
  const key = await studioLoginKey(KEYED, EMAIL);
  const service = {
    rpc: (_fn: string, args: Record<string, unknown>) => {
      const k = String(args.p_contact_point);
      counts.set(k, (counts.get(k) ?? 0) + 1);
      return Promise.resolve({ data: [{ attempt_count: counts.get(k) }], error: null });
    },
    from: (table: string) => ({
      select: () => {
        if (table === "user_profiles") lookups.profiles++;
        return {
        eq: () => ({ maybeSingle: () => Promise.resolve({ data: table === "tenants" ? { id: HQ } : null }) }),
        ilike: () => Promise.resolve({ data: table === "user_profiles" ? [{ id: "u-key", tenant_id: KEYED }, { id: "u-plain", tenant_id: PLAIN }] : [] }),
        in: () => Promise.resolve({ data: [{ id: KEYED, separate_logins: true }, { id: PLAIN, separate_logins: false }] }),
        };
      },
    }),
    auth: {
      admin: {
        getUserById: (id: string) =>
          Promise.resolve({ data: { user: { email: id === "u-key" ? (opts.keyedLoginEmail ?? key) : EMAIL } } }),
      },
      signInWithOtp: (args: { email: string }) => {
        sent.push(args.email);
        return Promise.resolve({ error: null });
      },
    },
  };
  return { service, sent, key, lookups };
}

Deno.test("only app.<root> may ask", () => {
  assertEquals(ownStudioLinkAllowed(APP, ROOT), true);
  assertEquals(ownStudioLinkAllowed("https://ballet.opalswift.com/auth/callback", ROOT), false);
  assertEquals(ownStudioLinkAllowed(null, ROOT), false);
});

Deno.test("the studio-key login gets its studio's email; the plain login gets nothing", async () => {
  const { service, sent, key } = await fake();
  assertEquals(await sendOwnStudioLinks(service, EMAIL, APP, "203.0.113.9", ROOT), 1);
  assertEquals(sent, [key]);
});

Deno.test("a login that is not under its studio's key gets nothing", async () => {
  const { service, sent } = await fake({ keyedLoginEmail: "someone-else@example.com" });
  assertEquals(await sendOwnStudioLinks(service, EMAIL, APP, "203.0.113.9", ROOT), 0);
  assertEquals(sent, []);
});

Deno.test("a studio page never sends from here", async () => {
  const { service, sent } = await fake();
  assertEquals(await sendOwnStudioLinks(service, EMAIL, "https://ballet.opalswift.com/auth/callback", "203.0.113.9", ROOT), 0);
  assertEquals(sent, []);
});

Deno.test("repeated asks: at most perAddress emails to one address, then nothing", async () => {
  const { service, sent } = await fake();
  for (let i = 0; i < 5; i++) await sendOwnStudioLinks(service, EMAIL, APP, `203.0.113.${i}`, ROOT);
  assertEquals(sent.length, OWN_STUDIO_LINK_LIMITS.perAddress);
});

Deno.test("one sender: after perSender asks in an hour, nothing is even looked up", async () => {
  const { service, lookups } = await fake();
  for (let i = 0; i < 10; i++) await sendOwnStudioLinks(service, `person${i}@example.com`, APP, "203.0.113.9", ROOT);
  assertEquals(lookups.profiles, OWN_STUDIO_LINK_LIMITS.perSender);
});
