/**
 * Asking for the sign-up link on app.opalswift.com files the person in HQ's Leads.
 * Run: cd supabase/functions && deno test send-auth-email/signup-lead.test.ts
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { signupLinkLead } from "./signup-lead.ts";

const PAGE = "https://app.opalswift.com/create-studio";
const base = {
  action: "signup",
  redirectTo: PAGE,
  loginStudioId: "",
  email: "maya@example.com",
  metadata: { signup: "self_serve_studio", first_name: " Maya ", last_name: "Marlow", language: "he" } as Record<string, unknown>,
};

Deno.test("a sign-up link becomes the lead's next step, with their name and language", () => {
  const lead = { email: "maya@example.com", step: "link", name: "Maya Marlow", page: "signup", language: "he", consent: null } as const;
  assertEquals(signupLinkLead(base), lead);
  // Asked again before opening the first one: Supabase calls it a magic link.
  assertEquals(signupLinkLead({ ...base, action: "magiclink", redirectTo: `${PAGE}/?private=1` }), lead);
});

Deno.test("the tick travels in the link, in the language they saw", () => {
  assertEquals(signupLinkLead({ ...base, redirectTo: `${PAGE}?news=en` })?.consent, { language: "en", ip: null, userAgent: null });
  assertEquals(signupLinkLead({ ...base, redirectTo: `${PAGE}?news=yes` })?.consent, null);
});

Deno.test("no name typed is no name, never a made-up one", () => {
  assertEquals(signupLinkLead({ ...base, metadata: { signup: "self_serve_studio" } })?.name, null);
});

Deno.test("every other email is left alone", () => {
  assertEquals(signupLinkLead({ ...base, action: "recovery" }), null);
  assertEquals(signupLinkLead({ ...base, loginStudioId: "studio" }), null);
  assertEquals(signupLinkLead({ ...base, metadata: { subdomain: "lens" } }), null);
  assertEquals(signupLinkLead({ ...base, metadata: undefined }), null);
  assertEquals(signupLinkLead({ ...base, redirectTo: "https://app.opalswift.com/auth/callback" }), null);
  assertEquals(signupLinkLead({ ...base, redirectTo: null }), null);
});
