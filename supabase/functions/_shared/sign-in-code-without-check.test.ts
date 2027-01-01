// Bug 27 Dec 2026: a network that blocks Cloudflare's check locked people out of sign-in.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { authEmailToUse, parseSignInCodeRequest, safeRedirect, sendSignInCodeWithoutCheck } from "./sign-in-code-without-check.ts";
import { signupLoginKey, studioLoginKey } from "./email-dist/studioLogin.js";

const STUDIO = "11111111-1111-1111-1111-111111111111";

function fakeService(opts: { tenant?: string | null; profiles?: Array<{ tenant_id: string }>; blocked?: string[]; otpError?: string }) {
  const sent: Array<Record<string, unknown>> = [];
  const limited: string[] = [];
  const service = {
    rpc: (_fn: string, args: Record<string, unknown>) => {
      limited.push(args.p_contact_point as string);
      const blocked = (opts.blocked ?? []).some((p) => (args.p_contact_point as string).startsWith(p));
      return Promise.resolve({
        data: [{ attempt_count: 1, blocked_until: blocked ? new Date(Date.now() + 3_600_000).toISOString() : null }],
        error: null,
      });
    },
    from: (_table: string) => ({
      select: (_cols: string) => ({
        eq: () => ({ maybeSingle: () => Promise.resolve({ data: opts.tenant ? { id: opts.tenant } : null }) }),
        ilike: () => Promise.resolve({ data: opts.profiles ?? [] }),
      }),
    }),
    auth: {
      signInWithOtp: (args: Record<string, unknown>) => {
        sent.push(args);
        return Promise.resolve({ error: opts.otpError ? { message: opts.otpError, status: 400 } : null });
      },
    },
  };
  return { service, sent, limited };
}

const request = { kind: "sign_in" as const, firstName: null, lastName: null, email: "owner@b.test", subdomain: "hq", redirectTo: "https://hq.opalswift.com/auth/callback", language: null };

Deno.test("sends the same sign-in email, never making a login", async () => {
  const { service, sent } = fakeService({ tenant: STUDIO });
  assertEquals(await sendSignInCodeWithoutCheck(service, request, "1.2.3.4"), { ok: true });
  assertEquals(sent, [{
    email: "owner@b.test",
    options: { shouldCreateUser: false, emailRedirectTo: request.redirectTo, data: { subdomain: "hq" } },
  }]);
});

Deno.test("limited per email and per network address", async () => {
  const { service, sent, limited } = fakeService({ tenant: STUDIO, blocked: ["nocheck-ip:"] });
  const result = await sendSignInCodeWithoutCheck(service, request, "1.2.3.4");
  assertEquals(result.ok, false);
  assertEquals(sent.length, 0);
  assertEquals(limited, ["nocheck:owner@b.test", "nocheck-ip:1.2.3.4"]);
});

Deno.test("unknown studio or no login: same answer, nothing sent", async () => {
  const { service, sent } = fakeService({ tenant: null });
  assertEquals(await sendSignInCodeWithoutCheck(service, request, null), { ok: true });
  assertEquals(sent.length, 0);
  const missing = fakeService({ tenant: STUDIO, otpError: "Signups not allowed for otp" });
  assertEquals(await sendSignInCodeWithoutCheck(missing.service, request, null), { ok: true });
});

Deno.test("app host: counted against the login's own studio", async () => {
  const { service, sent } = fakeService({ profiles: [{ tenant_id: STUDIO }] });
  await sendSignInCodeWithoutCheck(service, { ...request, subdomain: null, language: "he" }, null);
  assertEquals((sent[0].options as { data: unknown }).data, { language: "he" });
});

Deno.test("bad requests are refused", () => {
  assertEquals(parseSignInCodeRequest({ email: "nope", redirect_to: "https://x.test/" }), null);
  assertEquals(parseSignInCodeRequest({ email: "a@b.test", redirect_to: "http://x.test/" }), null);
  assertEquals(safeRedirect("javascript:alert(1)"), null);
  assertEquals(parseSignInCodeRequest({ email: " A@B.test ", subdomain: "HQ", redirect_to: "https://hq.opalswift.com/cb" }), {
    kind: "sign_in",
    email: "a@b.test",
    subdomain: "hq",
    redirectTo: "https://hq.opalswift.com/cb",
    language: null,
    firstName: null,
    lastName: null,
    authEmail: null,
  });
  // A client sign-up needs a studio.
  assertEquals(parseSignInCodeRequest({ kind: "client", email: "a@b.test", redirect_to: "https://x.test/" }), null);
});

Deno.test("app host: a limit answers like a sent email (never says the email has a login)", async () => {
  const { service, sent } = fakeService({ profiles: [{ tenant_id: STUDIO }], blocked: ["nocheck:"] });
  assertEquals(await sendSignInCodeWithoutCheck(service, { ...request, subdomain: null }, null), { ok: true });
  assertEquals(sent.length, 0);
});

Deno.test("no password route: only a sign-in email, to the login's own inbox", async () => {
  const { service, sent } = fakeService({ tenant: STUDIO });
  await sendSignInCodeWithoutCheck(service, request, null);
  assertEquals(Object.keys(sent[0]).sort(), ["email", "options"]);
});

Deno.test("starting a studio: the same metadata as the page, counted against HQ", async () => {
  const { service, sent } = fakeService({ tenant: STUDIO });
  await sendSignInCodeWithoutCheck(service, {
    ...request, kind: "studio", subdomain: null, language: "he", firstName: "Dana", lastName: null,
  }, "1.2.3.4");
  assertEquals(sent[0].options, {
    shouldCreateUser: true,
    emailRedirectTo: request.redirectTo,
    data: { signup: "self_serve_studio", first_name: "Dana", language: "he" },
  });
});

Deno.test("starting a studio: the ?from= tag is kept on the account, a bad one is dropped", async () => {
  const { service, sent } = fakeService({ tenant: STUDIO });
  await sendSignInCodeWithoutCheck(service, {
    ...request, kind: "studio", subdomain: null, language: "en", firstName: "Dana", lastName: null, signupFrom: "status",
  }, null);
  assertEquals((sent[0].options as { data: Record<string, string> }).data.signup_from, "status");
  const parsed = parseSignInCodeRequest({
    kind: "studio", email: "owner@example.test", redirect_to: request.redirectTo, signup_from: "<script>",
  });
  assertEquals(parsed?.signupFrom ?? null, null);
});


Deno.test("a client sign-up belongs to the page's studio", async () => {
  const { service, sent } = fakeService({ tenant: STUDIO });
  await sendSignInCodeWithoutCheck(service, { ...request, kind: "client", subdomain: "ballet" }, null);
  assertEquals((sent[0].options as { data: unknown; shouldCreateUser: boolean }).data, { subdomain: "ballet" });
  assertEquals((sent[0].options as { shouldCreateUser: boolean }).shouldCreateUser, true);
});

// Separate logins for every studio (owner, 26 Dec 2026): the browser may name a private key as
// the Auth email, but only the key that belongs to this studio (or to sign-up) and this email.
Deno.test("separate logins: only this studio's own key for this email is used", async () => {
  const own = await studioLoginKey(STUDIO, request.email);
  const other = await studioLoginKey("22222222-2222-2222-2222-222222222222", request.email);
  const on = { serverOn: true, signupOn: true };
  assertEquals(await authEmailToUse({ ...request, authEmail: own }, STUDIO, on), own);
  assertEquals(await authEmailToUse({ ...request, authEmail: other }, STUDIO, on), request.email);
  assertEquals(await authEmailToUse({ ...request, authEmail: own }, null, on), request.email);
  const signup = await signupLoginKey(request.email);
  assertEquals(await authEmailToUse({ ...request, kind: "studio", authEmail: signup }, null, on), signup);
  assertEquals(await authEmailToUse({ ...request, kind: "studio", authEmail: own }, null, on), request.email);
});

Deno.test("live: a key only at a studio with separate logins, and the sign-up key only while sign-up uses it", async () => {
  const own = await studioLoginKey(STUDIO, request.email);
  const off = { serverOn: false, signupOn: false };
  // A studio without separate logins (every studio before 28 Dec 2026): the plain email.
  assertEquals(await authEmailToUse({ ...request, authEmail: own }, STUDIO, off), request.email);
  // A studio made with separate logins: its own key.
  assertEquals(await authEmailToUse({ ...request, authEmail: own }, STUDIO, { ...off, studioSeparate: true }), own);
  const signup = await signupLoginKey(request.email);
  assertEquals(await authEmailToUse({ ...request, kind: "studio", authEmail: signup }, null, off), request.email);
  assertEquals(await authEmailToUse({ ...request, kind: "studio", authEmail: signup }, null, { ...off, signupOn: true }), signup);
});
