/**
 * app.opalswift.com is the door for studio owners (owner's yes, 26 Dec 2026). A studio's
 * client or teacher who asks for a sign-in email there gets their own studio's email, which
 * opens their studio's own address, with no code to type on app.opalswift.com.
 * Run: cd supabase/functions && deno test --allow-env --allow-read send-auth-email/app-host-own-studio.test.ts
 */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isPlatformAppPage, redirectOnStudio, sendsToOwnStudio } from "./page-studio.ts";

const ROOT = "opalswift.com";
const APP = "https://app.opalswift.com/auth/callback?login_method=code";
const STUDIO = "33333333-3333-3333-3333-333333333333";

Deno.test("only app.<root> is the platform app page", () => {
  assert(isPlatformAppPage(APP, ROOT));
  assert(isPlatformAppPage("https://APP.opalswift.com./auth/callback", ROOT));
  for (const other of [
    "https://harbour.opalswift.com/auth/callback",
    "https://opalswift.com/auth/callback",
    "https://app.example-studio.co.il/auth/callback",
    "not a url",
    "",
  ]) {
    assert(!isPlatformAppPage(other, ROOT), other);
  }
  assert(!isPlatformAppPage("http://localhost:5173/auth/callback", "localhost:5173"));
});

Deno.test("a client or teacher asking on app.opalswift.com is sent to their own studio", () => {
  for (const action of ["magiclink", "recovery"]) {
    assert(sendsToOwnStudio({ action, redirectTo: APP, rootDomain: ROOT, loginStudioId: STUDIO, isStudioOwner: false }), action);
  }
});

Deno.test("owners, the platform owner, studio pages and other emails are unchanged", () => {
  const base = { action: "magiclink", redirectTo: APP, rootDomain: ROOT, loginStudioId: STUDIO, isStudioOwner: false };
  assert(!sendsToOwnStudio({ ...base, isStudioOwner: true }), "studio owner");
  assert(!sendsToOwnStudio({ ...base, loginStudioId: "" }), "platform owner / no studio");
  assert(!sendsToOwnStudio({ ...base, redirectTo: "https://harbour.opalswift.com/auth/callback" }), "studio page");
  for (const action of ["invite", "signup", "email_change", "email_changed_notification"]) {
    assert(!sendsToOwnStudio({ ...base, action }), action);
  }
});

Deno.test("separate logins: a studio-key owner on app.opalswift.com is sent to their own studio", () => {
  const base = { action: "magiclink", redirectTo: APP, rootDomain: ROOT, loginStudioId: STUDIO, isStudioOwner: true };
  assert(sendsToOwnStudio({ ...base, keyLogin: true }));
  assert(!sendsToOwnStudio({ ...base, keyLogin: false }));
});

Deno.test("the link keeps its path and query, on the studio's own address", () => {
  assertEquals(
    redirectOnStudio(APP, "https://harbour.opalswift.com"),
    "https://harbour.opalswift.com/auth/callback?login_method=code",
  );
  assertEquals(
    redirectOnStudio("https://app.opalswift.com/reset-password", "https://app.example-studio.co.il"),
    "https://app.example-studio.co.il/reset-password",
  );
});
