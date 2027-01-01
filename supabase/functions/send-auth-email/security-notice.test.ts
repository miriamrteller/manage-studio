/**
 * send-auth-email: the notices after a password or two-step sign-in change.
 * Run: cd supabase/functions && deno test --allow-env --allow-read send-auth-email/security-notice.test.ts
 */
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { composeSecurityNotice, isSecurityNoticeAction, SECURITY_NOTICE_ACTIONS } from "./compose.ts";
import { authEmailRecipients } from "./recipients.ts";
import type { TenantEmailConfig } from "../_shared/tenant-email.ts";

const studio: TenantEmailConfig = {
  id: "11111111-1111-1111-1111-111111111111",
  name: "Harbour Yoga",
  subdomain: "harbour",
  language: "en",
  primary_color: "#76335a",
  accent_color: "#e99ac4",
};
const signInUrl = "https://harbour.opalswift.com/login";

Deno.test("password changed: says what happened, what to do if it wasn't them, no sign-in link", () => {
  const msg = composeSecurityNotice({ action: "password_changed_notification", tenant: studio, signInUrl });
  assertEquals(msg.subject, "Your password was changed — Harbour Yoga");
  assertEquals(msg.replyTo, "hello@opalswift.com");
  assertStringIncludes(msg.html, "The password for your Harbour Yoga login was just changed.");
  assertStringIncludes(msg.html, "If this was you, there's nothing to do.");
  assertStringIncludes(msg.html, "Forgot password?");
  assertStringIncludes(msg.html, `<a href="${signInUrl}">the Harbour Yoga sign-in page</a>`);
  assertStringIncludes(msg.html, "mailto:hello@opalswift.com");
  assert(!msg.html.includes("token"), "no sign-in token in a notice");
  assert(!msg.html.includes("{"), "every placeholder is filled in");
});

Deno.test("two-step sign-in turned on and removed: their own subject and line", () => {
  const on = composeSecurityNotice({ action: "mfa_factor_enrolled_notification", tenant: studio, signInUrl });
  assertEquals(on.subject, "Two-step sign-in was turned on — Harbour Yoga");
  assertStringIncludes(on.html, "Two-step sign-in was just turned on for your Harbour Yoga login.");
  const off = composeSecurityNotice({ action: "mfa_factor_unenrolled_notification", tenant: studio, signInUrl });
  assertEquals(off.subject, "Two-step sign-in was removed — Harbour Yoga");
  assertStringIncludes(off.html, "Two-step sign-in was just removed from your Harbour Yoga login.");
  assertStringIncludes(off.html, "Forgot password?");
});

Deno.test("Hebrew: Hebrew words, right to left", () => {
  const msg = composeSecurityNotice({
    action: "password_changed_notification",
    tenant: { ...studio, language: "he" },
    signInUrl,
  });
  assertEquals(msg.subject, "הסיסמה שלך שונתה — Harbour Yoga");
  assertStringIncludes(msg.html, 'dir="rtl"');
  assertStringIncludes(msg.html, "שכחת סיסמה?");
  assertStringIncludes(msg.html, "עמוד ההתחברות של Harbour Yoga");
  assert(!msg.html.includes("{"), "every placeholder is filled in");
});

Deno.test("no sign-in address: the page is named, not linked, and the notice still goes", () => {
  const msg = composeSecurityNotice({ action: "password_changed_notification", tenant: studio, signInUrl: null });
  assertStringIncludes(msg.html, "on the Harbour Yoga sign-in page");
  assert(!msg.html.includes('href="https://'), "no web link");
});

Deno.test("a studio name is shown as text, never as HTML", () => {
  const msg = composeSecurityNotice({
    action: "mfa_factor_enrolled_notification",
    tenant: { ...studio, name: '<b>Bad</b> "Studio"' },
    signInUrl,
  });
  assert(!msg.html.includes("<b>Bad</b>"));
  assertStringIncludes(msg.html, "&lt;b&gt;Bad&lt;/b&gt;");
});

Deno.test("only Supabase's password and two-step notices count; each goes once, to the login's own email", () => {
  for (const action of Object.keys(SECURITY_NOTICE_ACTIONS)) {
    assert(isSecurityNoticeAction(action));
    const planned = authEmailRecipients(
      { email: "owner@example.test" },
      { email_action_type: action, token: "", token_hash: "" },
    );
    assertEquals(planned.map((p) => p.to), ["owner@example.test"]);
  }
  for (const action of ["magiclink", "recovery", "email_changed_notification", "identity_linked_notification"]) {
    assert(!isSecurityNoticeAction(action), action);
  }
});
