import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  cleanSignInToken,
  clientSignInUrl,
  escapeLike,
  loginIsClientsOwn,
  normaliseEmail,
  pickClientProfile,
  sessionForStudioLogin,
  prepareAuthEmail,
} from "./client-login.ts";
import { studioLoginKey } from "./email-dist/studioLogin.js";
import { insertBeforeParagraph, isHttpLink, signInBlockHtml } from "./sign-in-email-block.ts";

const STUDIO = "11111111-1111-1111-1111-111111111111";
const OTHER = "22222222-2222-2222-2222-222222222222";

Deno.test("no login yet: one is made", () => {
  assertEquals(pickClientProfile([], STUDIO), { kind: "none" });
});

Deno.test("the client's own login at this studio is used", () => {
  assertEquals(
    pickClientProfile([{ id: "u1", tenant_id: STUDIO, role: ["client"] }], STUDIO),
    { kind: "existing", id: "u1" },
  );
});

Deno.test("never a staff, admin or owner login, never another studio's", () => {
  for (const role of ["tenant_admin", "staff", "super_admin"]) {
    assertEquals(pickClientProfile([{ id: "u1", tenant_id: STUDIO, role: [role] }], STUDIO).kind, "refused");
  }
  assertEquals(pickClientProfile([{ id: "u1", tenant_id: OTHER, role: ["client"] }], STUDIO).kind, "refused");
  assertEquals(pickClientProfile([{ id: "u1", tenant_id: null, role: ["super_admin"] }], STUDIO).kind, "refused");
});

Deno.test("emails are matched literally and in lower case", () => {
  assertEquals(normaliseEmail("  Dana@Example.COM "), "dana@example.com");
  assertEquals(escapeLike("a_b%c@x.com"), "a\\_b\\%c@x.com");
});

Deno.test("the token rides in the fragment", () => {
  assertEquals(clientSignInUrl("https://studio.opalswift.com/", "tok"), "https://studio.opalswift.com/signin#t=tok");
  assertEquals(cleanSignInToken("x".repeat(43)), "x".repeat(43));
  assertEquals(cleanSignInToken("short"), null);
  assertEquals(cleanSignInToken("bad token with spaces and more than thirty two chars"), null);
});

Deno.test("the sign-in button goes above the closing line, or not at all", () => {
  const html = '<div><p style="a">Hello</p><p style="b">We are looking forward to it.</p></div>';
  const block = signInBlockHtml({ body: "Body", cta: "Go", url: "https://s.example/signin#t=x", color: "#123456" });
  const out = insertBeforeParagraph(html, "We are looking forward to it.", block);
  assertEquals(out.indexOf("Go</a>") < out.indexOf("We are looking"), true);
  assertEquals(out.indexOf("Hello") < out.indexOf("Go</a>"), true);
  assertEquals(insertBeforeParagraph(html, "Not there", block), html);
  assertEquals(isHttpLink("javascript:alert(1)"), false);
  assertEquals(isHttpLink("https://s.example/signin"), true);
});

Deno.test("no families at the studio: the login is the client's own", () => {
  assertEquals(loginIsClientsOwn({ business_preset: "programs", family_accounts: false }), true);
  assertEquals(loginIsClientsOwn({ business_preset: "services", family_accounts: true }), true);
  assertEquals(loginIsClientsOwn({ business_preset: "programs", family_accounts: true }), false);
  assertEquals(loginIsClientsOwn(null), false);
});

/** A stand-in service: profiles for the email, and a count of server-made links. */
function fakeService(profiles: Array<{ id: string; tenant_id: string | null }>, authEmails: Record<string, string> = {}) {
  const calls = { generateLink: 0 };
  const service = {
    from: () => ({ select: () => ({ eq: (_c: string, t: string) => ({ ilike: () => Promise.resolve({ data: profiles.filter((p) => p.tenant_id === t) }) }) }) }),
    auth: { admin: { getUserById: (id: string) => Promise.resolve({ data: { user: { id, email: authEmails[id] ?? "a@example.com" } } }), generateLink: () => { calls.generateLink++; return Promise.resolve({ data: null, error: new Error("stop") }); } } },
  };
  // deno-lint-ignore no-explicit-any -- a minimal stand-in
  return { service: service as any, calls };
}

Deno.test("bug 26 Dec 2026: a studio's link never opens another studio's login", async () => {
  const other = fakeService([{ id: "u1", tenant_id: OTHER }]);
  assertEquals(await sessionForStudioLogin(other.service, { tenantId: STUDIO, email: "a@example.com" }), null);
  assertEquals(other.calls.generateLink, 0);

  const none = fakeService([]);
  assertEquals(await sessionForStudioLogin(none.service, { tenantId: STUDIO, email: "a@example.com" }), null);
  assertEquals(none.calls.generateLink, 0);

  // The same email with a login at another studio too: this studio's login is the one used.
  const own = fakeService([{ id: "u0", tenant_id: OTHER }, { id: "u1", tenant_id: STUDIO }]);
  await sessionForStudioLogin(own.service, { tenantId: STUDIO, email: "a@example.com" });
  assertEquals(own.calls.generateLink, 1);
});

// Separate logins per studio: "prepare" never tells anyone whether an email is a client, and
// on live (separate logins off on the project) it answers exactly as before, whatever the
// request carries.
Deno.test("separate logins: prepare's answer depends only on the studio and the project", async () => {
  const plain = { id: STUDIO, separateLogins: false };
  const separate = { id: STUDIO, separateLogins: true };
  // Live: nothing at a studio without separate logins (every studio before 28 Dec 2026), and
  // the studio's key at one made with them (a self-serve sign-up under the sign-up key).
  assertEquals(await prepareAuthEmail(false, plain, "a@example.com"), null);
  assertEquals(await prepareAuthEmail(false, separate, "A@example.com"), await studioLoginKey(STUDIO, "a@example.com"));
  assertEquals(await prepareAuthEmail(false, null, "a@example.com"), null);
  // Dev: the studio's rule, the same for a client and a stranger (no look-up at all).
  assertEquals(await prepareAuthEmail(true, plain, "A@example.com"), "a@example.com");
  assertEquals(await prepareAuthEmail(true, separate, "a@example.com"), await studioLoginKey(STUDIO, "a@example.com"));
  assertEquals(await prepareAuthEmail(true, null, "a@example.com"), null);
});

Deno.test("separate logins: prepare reads nothing from the request to decide", () => {
  const source = Deno.readTextFileSync(new URL("../client-sign-in/index.ts", import.meta.url));
  assertEquals(source.includes("separate_logins: true") || /body\.separate_logins/.test(source), false);
  assertEquals(source.includes('separateStudioLoginsOnServer(Deno.env.get("SUPABASE_URL"))'), true);
});
