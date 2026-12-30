/**
 * crm-lead-capture guards: Turnstile gate and campaign tag.
 * Run: cd supabase/functions && deno test crm-lead-capture/guard.test.ts
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  CAMPAIGN_MAX_LENGTH,
  leadCaptchaGate,
  leadCaptchaPasses,
  normaliseCampaign,
} from "../_shared/crm-contract/lead-capture-guard.ts";
import { leadContactProblem } from "../_shared/email-dist/leadForm.js";

const yes = () => Promise.resolve(true);
const no = () => Promise.resolve(false);

Deno.test("no secret configured: passes without a token (CAPTCHA off)", async () => {
  assertEquals(await leadCaptchaPasses({ secret: null, token: null, verify: no }), true);
  assertEquals(await leadCaptchaPasses({ secret: "  ", token: undefined, verify: no }), true);
});

Deno.test("secret configured: a missing token is refused without calling Cloudflare", async () => {
  let called = false;
  const verify = () => {
    called = true;
    return Promise.resolve(true);
  };
  assertEquals(await leadCaptchaPasses({ secret: "s", token: null, verify }), false);
  assertEquals(await leadCaptchaPasses({ secret: "s", token: " ", verify }), false);
  assertEquals(called, false);
});

Deno.test("secret configured: the verifier decides", async () => {
  assertEquals(await leadCaptchaPasses({ secret: "s", token: "t", verify: yes }), true);
  assertEquals(await leadCaptchaPasses({ secret: "s", token: "t", verify: no }), false);
});

Deno.test("a verifier that throws counts as a failed check", async () => {
  const verify = () => Promise.reject(new Error("network"));
  assertEquals(await leadCaptchaPasses({ secret: "s", token: "t", verify }), false);
});

Deno.test("campaign: trimmed, whitespace collapsed, control chars removed, empty is null", () => {
  assertEquals(normaliseCampaign("  Spring Open Day  "), "Spring Open Day");
  assertEquals(normaliseCampaign("a\tb\nc"), "a b c");
  assertEquals(normaliseCampaign("   "), null);
  assertEquals(normaliseCampaign(null), null);
  assertEquals(normaliseCampaign(undefined), null);
  assertEquals(normaliseCampaign("x".repeat(500))?.length, CAMPAIGN_MAX_LENGTH);
});

Deno.test("a phone number or an email is needed, and must look like one", () => {
  assertEquals(leadContactProblem({}), "contact_required");
  assertEquals(leadContactProblem({ email: "   ", phone: null }), "contact_required");
  assertEquals(leadContactProblem({ email: "a@b" }), "email_invalid");
  assertEquals(leadContactProblem({ email: " parent@example.com " }), null);
  assertEquals(leadContactProblem({ phone: "050-0000000" }), null);
  assertEquals(leadContactProblem({ phone: "12" }), "phone_invalid");
  assertEquals(leadContactProblem({ phone: "050-0000000" }, true), "email_required");
});

Deno.test("check couldn't load on the visitor's network (filters): goes through as no_check", async () => {
  const no = () => Promise.resolve(false);
  assertEquals(await leadCaptchaGate({ secret: "s", token: null, checkUnavailable: true, verify: no }), "no_check");
  assertEquals(await leadCaptchaGate({ secret: "s", token: null, verify: no }), "failed");
  // A token that is sent is always checked, whatever the page says.
  assertEquals(await leadCaptchaGate({ secret: "s", token: "bad", checkUnavailable: true, verify: no }), "failed");
  assertEquals(await leadCaptchaGate({ secret: null, token: null, checkUnavailable: true, verify: no }), "passed");
});
