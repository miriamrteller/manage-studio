/**
 * provision-studio, action "self_serve": who may create their own studio.
 * Run: cd supabase/functions && deno test --allow-env provision-studio/self-serve.test.ts
 */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  BusinessProfileSchema,
  parsePrivateEmails,
  SelfServeStudioSchema,
  selfServeRefusalFor,
  selfServeStudio,
  signupFromOf,
  type SelfServeDeps,
} from "../_shared/provision-studio.ts";

const input = SelfServeStudioSchema.parse({
  name: "Harbour Yoga",
  subdomain: "Harbour-Yoga",
  plan: "essential",
  vertical: "generic",
  paymentProvider: "grow",
  invoicingProvider: "grow",
  termsVersion: "v1",
  termsLanguage: "en",
});
const confirmed = { id: "u-1", email_confirmed_at: "2026-11-02T09:00:00Z" };

function deps(overrides: Partial<SelfServeDeps> = {}): SelfServeDeps & { calls: string[]; trials: string[] } {
  const calls: string[] = [];
  const trials: string[] = [];
  return {
    calls,
    trials,
    enabled: true,
    verifyCaptcha: null,
    now: () => new Date("2026-12-23T08:00:00Z"),
    createStudio(userId, _input, trial) {
      calls.push(userId);
      trials.push(trial.endsAt, trial.bookingsCloseAt);
      return Promise.resolve("t-new");
    },
    addTrialLead: () => Promise.resolve(),
    claimOffer: () => Promise.resolve(false),
    ...overrides,
  };
}

Deno.test("creates the studio for a confirmed account (address lower-cased, English and OpalSwift colours by default)", async () => {
  const d = deps();
  assertEquals(await selfServeStudio(d, confirmed, input), { ok: true, tenantId: "t-new", subdomain: "harbour-yoga" });
  assertEquals(d.calls, ["u-1"]);
  assertEquals([input.languageDefault, input.primaryColor, input.accentColor], ["en", "#5B6CFF", "#21D1C2"]);
});

Deno.test("the words the studio picked arrive with its request; a wrong shape is refused; none picked is fine", () => {
  const own = { en: { one: "gig", many: "gigs" }, he: { one: "הופעה", many: "הופעות", gender: "f" as const } };
  const words = { project: { own }, appointment: { word: "treatments" as const } };
  assertEquals(BusinessProfileSchema.parse({ words }).words, words);
  assertEquals(SelfServeStudioSchema.parse({ ...input, profile: { words } }).profile?.words, words);
  assertEquals(BusinessProfileSchema.parse({}).words, undefined);
  for (const bad of [{ project: { word: "<b>" } }, { project: { own: { en: own.en } } }, { project: "jobs" }]) {
    assertEquals(BusinessProfileSchema.safeParse({ words: bad }).success, false);
  }
});

Deno.test("a new self-serve studio starts on a 14-day free trial; bookings pause 28 days after it ends (owner, 31 Dec 2026)", async () => {
  const d = deps();
  await selfServeStudio(d, confirmed, input);
  assertEquals(d.trials, ["2027-01-06T08:00:00.000Z", "2027-02-03T08:00:00.000Z"]);
});

Deno.test("refused while the project has not switched it on", async () => {
  const d = deps({ enabled: false });
  assertEquals(await selfServeStudio(d, confirmed, input), { ok: false, error: "self_serve_disabled" });
  assertEquals(d.calls, []);
});

Deno.test("while it is off, only a confirmed account on the private list may sign up", async () => {
  const list = parsePrivateEmails(" Owner+Test1@Example.com , not-an-address,other@example.com");
  assertEquals(list, ["owner+test1@example.com", "other@example.com"]);
  const on = deps({ enabled: false, privateEmails: list });
  assertEquals((await selfServeStudio(on, { ...confirmed, email: "OWNER+test1@example.com" }, input)).ok, true);
  for (const user of [
    { ...confirmed, email: "owner@example.com" },            // the + part counts
    { ...confirmed, email: "someone@example.com" },          // not on the list
    { id: "u-2", email: "other@example.com", email_confirmed_at: null }, // not confirmed
    { ...confirmed },                                        // no email
  ]) {
    const d = deps({ enabled: false, privateEmails: list });
    assertEquals(await selfServeStudio(d, user, input), { ok: false, error: "self_serve_disabled" });
    assertEquals(d.calls, []);
  }
  const empty = deps({ enabled: false, privateEmails: parsePrivateEmails(undefined) });
  assertEquals(await selfServeStudio(empty, { ...confirmed, email: "owner+test1@example.com" }, input), { ok: false, error: "self_serve_disabled" });
});

Deno.test("an unconfirmed email cannot create a studio", async () => {
  const d = deps();
  assertEquals(await selfServeStudio(d, { id: "u-1", email_confirmed_at: null }, input), {
    ok: false,
    error: "email_not_confirmed",
  });
  assertEquals(d.calls, []);
});

Deno.test("with Turnstile on, a missing or failed token is refused", async () => {
  const d = deps({ verifyCaptcha: (token) => Promise.resolve(token === "good") });
  assertEquals(await selfServeStudio(d, confirmed, input), { ok: false, error: "captcha_failed" });
  assertEquals(await selfServeStudio(d, confirmed, { ...input, captchaToken: "bad" }), { ok: false, error: "captcha_failed" });
  assertEquals((await selfServeStudio(d, confirmed, { ...input, captchaToken: "good" })).ok, true);
});

Deno.test("bug 27 Dec 2026: the check can't load (filters): a confirmed account still makes its studio", async () => {
  const d = deps({ verifyCaptcha: (token) => Promise.resolve(token === "good") });
  assertEquals((await selfServeStudio(d, confirmed, { ...input, checkUnavailable: true })).ok, true);
  // A token that is sent is still checked.
  assertEquals(await selfServeStudio(d, confirmed, { ...input, captchaToken: "bad", checkUnavailable: true }), {
    ok: false,
    error: "captcha_failed",
  });
});

Deno.test("database refusals become plain codes", async () => {
  for (const [message, code] of [
    ["account_has_studio", "account_has_studio"],
    ["email_not_confirmed", "email_not_confirmed"],
    ["Subdomain is reserved: billing", "subdomain_unavailable"],
    ["Subdomain already taken: harbour", "subdomain_unavailable"],
    ['duplicate key value violates unique constraint "tenants_subdomain_key"', "subdomain_unavailable"],
  ] as const) {
    assertEquals(selfServeRefusalFor(message), code);
    const d = deps({ createStudio: () => Promise.reject(new Error(message)) });
    assertEquals(await selfServeStudio(d, confirmed, input), { ok: false, error: code });
  }
  const d = deps({ createStudio: () => Promise.reject(new Error("Unknown or inactive vertical: x")) });
  assertEquals(await selfServeStudio(d, confirmed, input), {
    ok: false,
    error: "invalid",
    message: "Unknown or inactive vertical: x",
  });
});

Deno.test("the request carries no owner email and needs the terms version", () => {
  assertEquals(SelfServeStudioSchema.safeParse({ ...input, termsVersion: "" }).success, false);
  assertEquals("ownerEmail" in input, false);
  assertEquals(SelfServeStudioSchema.safeParse({ ...input, paymentProvider: "mock" }).success, false);
});

Deno.test("a request without a business profile starts general: both payment flows, every switch off", () => {
  assertEquals(input.profile, {
    paymentFlow: "both",
    teachesClasses: false,
    familyAccounts: false,
    clientBooking: false,
  });
});

Deno.test("the business profile the wizard sends is stored on the new studio", async () => {
  const stored: unknown[] = [];
  const chosen = SelfServeStudioSchema.parse({
    ...input,
    profile: { paymentFlow: "recurring", teachesClasses: true, familyAccounts: true },
  });
  const d = deps({
    applyProfile(tenantId, profile) {
      stored.push([tenantId, profile]);
      return Promise.resolve();
    },
  });
  assertEquals((await selfServeStudio(d, confirmed, chosen)).ok, true);
  assertEquals(stored, [
    ["t-new", { paymentFlow: "recurring", teachesClasses: true, familyAccounts: true, clientBooking: false }],
  ]);
});

Deno.test("a profile that cannot be stored never fails the signup (the studio exists; Settings can change it)", async () => {
  const d = deps({ applyProfile: () => Promise.reject(new Error("db down")) });
  assertEquals(await selfServeStudio(d, confirmed, input), { ok: true, tenantId: "t-new", subdomain: "harbour-yoga" });
});

Deno.test("an unknown payment flow is rejected", () => {
  assertEquals(SelfServeStudioSchema.safeParse({ ...input, profile: { paymentFlow: "weekly" } }).success, false);
});

Deno.test("the business address and phone from the first wizard screen are stored; blank ones are not", async () => {
  const stored: unknown[] = [];
  const withContact = SelfServeStudioSchema.parse({ ...input, contact: { address: " 12 Herzl St, Haifa ", phone: "04-1234567" } });
  const d = deps({
    applyContact(tenantId, contact) {
      stored.push([tenantId, contact]);
      return Promise.resolve();
    },
  });
  assertEquals((await selfServeStudio(d, confirmed, withContact)).ok, true);
  assertEquals(stored, [["t-new", { address: "12 Herzl St, Haifa", phone: "04-1234567" }]]);

  stored.length = 0;
  assertEquals((await selfServeStudio(d, confirmed, input)).ok, true); // no contact given
  assertEquals(stored, []);
});

Deno.test("a contact that cannot be stored never fails the signup", async () => {
  const withContact = SelfServeStudioSchema.parse({ ...input, contact: { phone: "04-1234567" } });
  const d = deps({ applyContact: () => Promise.reject(new Error("db down")) });
  assertEquals((await selfServeStudio(d, confirmed, withContact)).ok, true);
});

Deno.test("the business email (clients see this) is stored with the contact; a bad one is refused", async () => {
  const stored: unknown[] = [];
  const withEmail = SelfServeStudioSchema.parse({ ...input, contact: { email: " Hello@Lumen.Studio " } });
  const d = deps({
    applyContact(tenantId, contact) {
      stored.push([tenantId, contact]);
      return Promise.resolve();
    },
  });
  assertEquals((await selfServeStudio(d, confirmed, withEmail)).ok, true);
  assertEquals(stored, [["t-new", { email: "hello@lumen.studio" }]]);
  assertEquals(SelfServeStudioSchema.safeParse({ ...input, contact: { email: "not-an-email" } }).success, false);
});

Deno.test("trial studios as HQ leads: hidden while off, except a sign-up on the private list", async () => {
  const leads: Array<{ ownerName: string; trialEndsAt: string }> = [];
  const addTrialLead = (l: { ownerName: string; trialEndsAt: string }) => (leads.push(l), Promise.resolve());
  const owner = { ...confirmed, email: "owner@example.test", user_metadata: { first_name: "Sam", last_name: "Example" } };
  await selfServeStudio(deps({ addTrialLead, trialLeadsOn: false }), owner, input);
  assertEquals(leads, []);
  await selfServeStudio(deps({ addTrialLead, trialLeadsOn: false, enabled: false, privateEmails: ["owner@example.test"] }), owner, input);
  assertEquals(leads.length, 1);
  await selfServeStudio(deps({ addTrialLead, trialLeadsOn: true }), owner, input);
  assertEquals(leads.length, 2);
  assertEquals([leads[1].ownerName, leads[1].trialEndsAt], ["Sam Example", "2027-01-06T08:00:00.000Z"]);
});

// Separate logins per studio: a sign-up under the sign-up key makes a studio only where
// separate logins are on for the project (the dev project until they go live).
Deno.test("separate logins: a sign-up-key account makes a studio only where they are on", async () => {
  const keyed = { ...confirmed, email: `s-${"a".repeat(48)}@login.opalswift.com` };
  const off = deps();
  assertEquals(await selfServeStudio(off, keyed, input), { ok: false, error: "self_serve_disabled" });
  assertEquals(off.calls, []);
  const on = deps({ separateLogins: true });
  assertEquals((await selfServeStudio(on, keyed, input)).ok, true);
});

Deno.test("a private offer code: used for the new studio, from the link or the account, and never blocks the sign-up", async () => {
  const claims: string[] = [];
  const claimOffer = (_tenant: string, code: string) => (claims.push(code), Promise.resolve(true));
  const linked = await selfServeStudio(deps({ claimOffer }), confirmed, { ...input, offerCode: " street-ab12 " });
  assertEquals(linked.ok && linked.offerApplied, true);
  const onAccount = await selfServeStudio(deps({ claimOffer }), { ...confirmed, user_metadata: { private_offer_code: "SHUL-AB12" } }, input);
  assertEquals(onAccount.ok && onAccount.offerApplied, true);
  assertEquals(claims, ["STREET-AB12", "SHUL-AB12"]);

  const failed = await selfServeStudio(deps({ claimOffer: () => Promise.reject(new Error("down")) }), confirmed, { ...input, offerCode: "STREET-AB12" });
  assertEquals(failed.ok && failed.offerApplied, false);
  const none = await selfServeStudio(deps({ claimOffer }), confirmed, input);
  assertEquals(none.ok && none.offerApplied, undefined);
});

// Bug self-serve-signup-hq-lead (28 Dec 2026): the live self-serve deps never passed addTrialLead,
// and the optional field let that compile, so every sign-up skipped HQ Leads without an error.
// The field is now required; this checks the live wiring itself, which the unit tests can't call.
Deno.test("self-serve-signup-hq-lead: the live sign-up passes addTrialLead", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  const start = src.indexOf("function selfServeDeps(");
  const body = src.slice(start, src.indexOf("\nDeno.serve(", start));
  assert(start >= 0, "selfServeDeps not found");
  assert(/addTrialLead:\s*\(lead\)\s*=>\s*addTrialLead\(service,\s*lead\)/.test(body), "selfServeDeps must pass addTrialLead");
  assert(/applySignupFrom/.test(body), "selfServeDeps must pass applySignupFrom");
});

Deno.test("sign-up ?from= tag is saved on the studio and on the HQ lead; a bad tag is dropped", async () => {
  const stored: string[] = [];
  const leads: Array<{ campaign?: string | null }> = [];
  const tagged = SelfServeStudioSchema.parse({ ...input, signupFrom: "Status" });
  await selfServeStudio(
    deps({
      trialLeadsOn: true,
      applySignupFrom: (_id, from) => (stored.push(from), Promise.resolve()),
      addTrialLead: (l) => (leads.push(l), Promise.resolve()),
    }),
    confirmed,
    tagged,
  );
  assertEquals(stored, ["status"]);
  assertEquals(leads[0].campaign, "status");

  stored.length = 0;
  leads.length = 0;
  await selfServeStudio(
    deps({
      trialLeadsOn: true,
      applySignupFrom: (_id, from) => (stored.push(from), Promise.resolve()),
      addTrialLead: (l) => (leads.push(l), Promise.resolve()),
    }),
    { ...confirmed, user_metadata: { signup_from: "swap" } },
    SelfServeStudioSchema.parse({ ...input, signupFrom: "<script>" }),
  );
  assertEquals(stored, ["swap"]);
  assertEquals(leads[0].campaign, "swap");

  stored.length = 0;
  leads.length = 0;
  await selfServeStudio(
    deps({
      trialLeadsOn: true,
      applySignupFrom: (_id, from) => (stored.push(from), Promise.resolve()),
      addTrialLead: (l) => (leads.push(l), Promise.resolve()),
    }),
    confirmed,
    input,
  );
  assertEquals(stored, []);
  assertEquals(leads[0].campaign ?? null, null);
  assertEquals(signupFromOf({ signupFrom: "status" }, { signup_from: "swap" }), "status");
});

