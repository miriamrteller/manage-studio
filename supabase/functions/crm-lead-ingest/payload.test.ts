/**
 * crm-lead-ingest payloads: inbound email (channel email) and the
 * opalswift.com contact form (channel website, filed in the hq studio).
 * Run: cd supabase/functions && deno test crm-lead-ingest/payload.test.ts
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { type EnquiryPayload, leadFromPayload, payloadSchema } from "./payload.ts";

const NOW = "2026-11-03T08:00:00.000Z";
const ID = "3b2f1c6e-8a54-4e0e-9a3f-2d1c0b9e7a61";

Deno.test("a contact-form enquiry becomes a website lead, deduped per submission", () => {
  const payload = payloadSchema.parse({
    tenantSubdomain: "hq",
    contact: { submissionId: ID, name: " Dana Pemberly ", email: "Dana@Example.com", message: " Invoices take me hours. " },
  });
  assertEquals(leadFromPayload(payload as EnquiryPayload, NOW), {
    fields: {
      name: "Dana Pemberly",
      email: "dana@example.com",
      phone: null,
      interest: null,
      lastCommunicationNote: "Invoices take me hours.",
    },
    opts: { channel: "website", sourceRef: `contact:${ID}`, receivedAt: NOW, campaign: "site:contact" },
  });
});

Deno.test("an inbound email still becomes an email lead", () => {
  const payload = payloadSchema.parse({
    tenantSubdomain: "creativeballet",
    message: {
      messageId: "<m1@example.com>",
      fromName: "Noa",
      fromEmail: "noa@example.com",
      subject: "Ballet for my daughter",
      text: "Hi, do you have places?",
      receivedAt: "2026-11-02T10:00:00Z",
    },
  });
  const { fields, opts } = leadFromPayload(payload as EnquiryPayload, NOW);
  assertEquals(opts, { channel: "email", sourceRef: "<m1@example.com>", receivedAt: "2026-11-02T10:00:00Z" });
  assertEquals(fields.email, "noa@example.com");
});

Deno.test("a contact enquiry needs a real email, a name and a submission id", () => {
  const base = { submissionId: ID, name: "Dana", email: "dana@example.com", message: "Hi" };
  for (const contact of [
    { ...base, email: "not-an-email" },
    { ...base, name: "  " },
    { ...base, submissionId: "1" },
    { ...base, message: "x".repeat(5001) },
  ]) {
    assertEquals(payloadSchema.safeParse({ tenantSubdomain: "hq", contact }).success, false);
  }
});

const SIGNUP = { email: " Maya@Example.com ", page: "dance-teacher", language: "he" as const, news: true, ip: "203.0.113.7", userAgent: "Phone" };

Deno.test("an email from the box beside Try it free is its own kind of payload", () => {
  const payload = payloadSchema.parse({ signup: SIGNUP });
  assertEquals(payload, { signup: { ...SIGNUP, email: "Maya@Example.com" } });
});

Deno.test("an address we can't read never loses the email or the tick", () => {
  for (const ip of ["unknown", "", null, "999.1.1.1"]) {
    assertEquals(payloadSchema.parse({ signup: { ...SIGNUP, ip } }), { signup: { ...SIGNUP, email: "Maya@Example.com", ip: null } });
  }
  const v6 = payloadSchema.parse({ signup: { ...SIGNUP, ip: "2001:db8::1" } });
  assertEquals("signup" in v6 && v6.signup.ip, "2001:db8::1");
});

Deno.test("a sign-up email needs a real address, a language and a plain yes or no", () => {
  for (const change of [{ email: "maya@" }, { language: "fr" }, { news: "true" }, { page: "x".repeat(61) }]) {
    assertEquals(payloadSchema.safeParse({ signup: { ...SIGNUP, ...change } }).success, false);
  }
});

Deno.test("the founders page adds a name, a phone and whether they agreed", () => {
  const founder = { name: " Maya ", phone: "050-0000000", agreed: true };
  const payload = payloadSchema.parse({ signup: { ...SIGNUP, founder } });
  assertEquals("signup" in payload && payload.signup.founder, { ...founder, name: "Maya" });
  for (const change of [{ agreed: "true" }, { phone: "1".repeat(41) }, { name: "x".repeat(101) }]) {
    assertEquals(payloadSchema.safeParse({ signup: { ...SIGNUP, founder: { ...founder, ...change } } }).success, false);
  }
});
