/**
 * Bug (26 Dec 2026): a studio's sign-in page sent another studio's sign-in email.
 * An email typed on Creative Ballet's page belonged to a login at a different studio, and the
 * email went out as "Sign in to <that other studio>" with its link. Studios are entirely
 * separate: a studio's page only ever sends its own studio's email, and never names another.
 * Run: cd supabase/functions && deno test --allow-env --allow-read send-auth-email/other-studio-sign-in.test.ts
 */
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isOtherStudioSignIn, isSignupWithStudioLogin, pageHostFromRedirect } from "./page-studio.ts";
import { composeOtherStudioSignInNotice, composeSignupEmailInUseNotice } from "./compose.ts";
import type { TenantEmailConfig } from "../_shared/tenant-email.ts";

const ROOT = "opalswift.com";
const BALLET = "11111111-1111-1111-1111-111111111111";
const PHOTO = "22222222-2222-2222-2222-222222222222";

Deno.test("the page's studio comes from redirect_to", () => {
  assertEquals(pageHostFromRedirect("https://harbour.opalswift.com/auth/callback?login_method=code", ROOT), {
    kind: "subdomain",
    subdomain: "harbour",
  });
  assertEquals(pageHostFromRedirect("https://app.example-studio.co.il/auth/callback", ROOT), {
    kind: "custom_domain",
    host: "app.example-studio.co.il",
  });
  for (const none of [
    "https://app.opalswift.com/auth/callback",
    "https://opalswift.com/auth/callback",
    "https://www.opalswift.com/auth/callback",
    "http://localhost:5173/auth/callback",
    "",
    "not a url",
  ]) {
    assertEquals(pageHostFromRedirect(none, ROOT), { kind: "none" }, none);
  }
  assertEquals(pageHostFromRedirect("http://localhost:5173/auth/callback", "localhost:5173"), { kind: "none" });
});

Deno.test("another studio's login asking on this studio's page never gets its own studio's email", () => {
  for (const action of ["magiclink", "recovery"]) {
    assert(isOtherStudioSignIn({ action, pageStudioId: BALLET, loginStudioId: PHOTO }), action);
    assert(!isOtherStudioSignIn({ action, pageStudioId: BALLET, loginStudioId: BALLET }), `${action} own studio`);
    assert(!isOtherStudioSignIn({ action, pageStudioId: null, loginStudioId: PHOTO }), `${action} platform host`);
    // The platform owner's login has no studio; its OpalSwift email names no studio.
    assert(!isOtherStudioSignIn({ action, pageStudioId: BALLET, loginStudioId: "" }), `${action} platform owner`);
  }
  // Emails a signed-in person or a studio starts (invite, email change) are not page requests.
  for (const action of ["invite", "email_change", "signup", "email_changed_notification"]) {
    assert(!isOtherStudioSignIn({ action, pageStudioId: BALLET, loginStudioId: PHOTO }), action);
  }
});

const page: TenantEmailConfig = {
  id: BALLET,
  name: "Harbour <Yoga>",
  subdomain: "harbour",
  language: "en",
  primary_color: "#000000",
  accent_color: "#ffffff",
  contact_email: "studio@example.com",
};

Deno.test("the note names only the page's own studio, with no link or code", () => {
  const msg = composeOtherStudioSignInNotice({ tenant: page });
  assertEquals(msg.subject, "Signing in to Harbour <Yoga>");
  assertStringIncludes(msg.html, "Harbour &lt;Yoga&gt;");
  assert(!msg.html.includes("<Yoga>"), "the studio name is escaped");
  assert(!/href="https?:/i.test(msg.html), "no link");
  assert(!/\d{6}/.test(msg.html), "no code");
  assert(!msg.html.includes("{"), "every placeholder is filled in");
  assertEquals(msg.replyTo, "studio@example.com");
  assertStringIncludes(msg.html, "Just reply to this email.");
});

Deno.test("the note in Hebrew, and OpalSwift's help address when the studio has no contact email", () => {
  const msg = composeOtherStudioSignInNotice({ tenant: { ...page, language: "he", contact_email: undefined } });
  assertEquals(msg.subject, "התחברות ל-Harbour <Yoga>");
  assertStringIncludes(msg.html, 'dir="rtl"');
  assertEquals(msg.replyTo, "hello@opalswift.com");
  assertStringIncludes(msg.html, "mailto:hello@opalswift.com");
});

const SIGNUP = "https://app.opalswift.com/create-studio";

Deno.test("create-your-studio page with an email that has a studio login: a neutral note, never that studio's email", () => {
  assert(isSignupWithStudioLogin({ action: "magiclink", redirectTo: SIGNUP, loginStudioId: PHOTO }));
  assert(isSignupWithStudioLogin({ action: "magiclink", redirectTo: `${SIGNUP}?private=1`, loginStudioId: PHOTO }));
  // A new person (no studio yet) and the platform owner get the normal sign-up email.
  assert(!isSignupWithStudioLogin({ action: "signup", redirectTo: SIGNUP, loginStudioId: "" }));
  assert(!isSignupWithStudioLogin({ action: "magiclink", redirectTo: SIGNUP, loginStudioId: "" }));
  // Other pages are not the sign-up page.
  assert(!isSignupWithStudioLogin({ action: "magiclink", redirectTo: "https://app.opalswift.com/auth/callback", loginStudioId: PHOTO }));

  for (const language of ["en", "he"] as const) {
    const msg = composeSignupEmailInUseNotice({ language });
    assert(!/href="https?:/i.test(msg.html), "no link");
    assert(!msg.html.includes("{"), "every placeholder is filled in");
    assertEquals(msg.replyTo, "hello@opalswift.com");
  }
  assertEquals(composeSignupEmailInUseNotice({ language: "en" }).subject, "Creating your studio on OpalSwift");
});
