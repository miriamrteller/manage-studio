import { test, type BrowserContext, type Page, type Request } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { signupLoginKey, studioLoginKey } from '../../../../packages/shared/src/studioLogin';

/**
 * Separate logins per studio (owner, 26 Dec 2026; PR #1093): the whole path on the DEV website,
 * in a real browser, for a brand new email and for an email that is already a client at another
 * dev studio:
 *
 *   sign up on /create-studio (under the sign-up key) → the emailed link → the studio is made
 *   (provision-studio, the call the wizard makes) → signed out → back in on the studio's own
 *   sign-in page by code, by link, by password, forgot password, and the email-a-code way when
 *   the security check can't load.
 *
 * Every emailed code and link is read from the dev project itself (Auth admin generateLink,
 * which sends nothing), so no inbox is needed.
 *
 * DEV ONLY: it refuses any project but the dev one. The repo and its Actions logs are public,
 * so nothing it prints holds an email address, code, link, token or key: each step prints its
 * name and ok, or a masked reason. No screenshots, traces or videos.
 * Run by .github/workflows/separate-logins-dev-check.yml.
 */

const DEV_REF = 'acmujrhavgbamdilzuew';
const DEV_URL = `https://${DEV_REF}.supabase.co`;
const SUPABASE_URL = (process.env.DEV_SUPABASE_URL ?? '').replace(/\/$/, '');
const ANON_KEY = process.env.DEV_SUPABASE_KEY ?? '';
const SERVICE_KEY = process.env.DEV_SERVICE_ROLE_KEY ?? '';
const DEV_HOST = process.env.DEV_HOST ?? '';
const ELSEWHERE_STUDIO = process.env.SEPARATE_LOGINS_ELSEWHERE_STUDIO ?? 'creativeballet';

const ready = SUPABASE_URL === DEV_URL && !!ANON_KEY && !!SERVICE_KEY && /\.workers\.dev$/.test(DEV_HOST);
if (!ready) {
  console.log('separate-logins dev check: not run (needs the dev project, its keys and the dev website).');
}

/** Never print an address, code, link or token. */
function mask(text: unknown): string {
  return String(text ?? '')
    .replace(/[^\s@"'<>]+@[^\s@"'<>]+/g, '<email>')
    .replace(/https?:\/\/\S+/g, '<link>')
    .replace(/\b\d{6}\b/g, '<code>')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<token>')
    .slice(0, 200);
}

/** One step: prints "ok <name>" or "FAIL <name>: <masked reason>", and throws only a masked error. */
async function step<T>(name: string, fn: () => Promise<T>): Promise<T> {
  try {
    const out = await fn();
    console.log(`ok   ${name}`);
    return out;
  } catch (err) {
    const reason = mask(err instanceof Error ? err.message : err);
    console.log(`FAIL ${name}: ${reason}`);
    throw new Error(`${name}: ${reason}`);
  }
}

function check(ok: boolean, what: string): void {
  if (!ok) throw new Error(what);
}

const admin = (): SupabaseClient => createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const anon = (): SupabaseClient => createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const site = (path: string, studio: string) => `https://${DEV_HOST}${path}${path.includes('?') ? '&' : '?'}studio=${studio}`;

/** What the page asked Supabase or our server for, read from its own requests (never printed). */
function watchAuth(page: Page) {
  const seen: Array<{ kind: string; email: string; body: Record<string, unknown>; status?: number }> = [];
  page.on('request', (r: Request) => {
    const u = r.url();
    if (r.method() !== 'POST') return;
    let kind = '';
    if (u.includes('/auth/v1/otp')) kind = 'otp';
    else if (u.includes('/auth/v1/recover')) kind = 'recover';
    else if (u.includes('/auth/v1/token') && u.includes('grant_type=password')) kind = 'password';
    else if (u.includes('/functions/v1/client-sign-in')) kind = 'client-sign-in';
    if (!kind) return;
    let body: Record<string, unknown> = {};
    try { body = JSON.parse(r.postData() ?? '{}'); } catch { /* not JSON */ }
    const entry: { kind: string; email: string; body: Record<string, unknown>; status?: number } = { kind, email: String(body.email ?? '').toLowerCase(), body };
    seen.push(entry);
    void r.response().then((res) => { entry.status = res?.status(); }).catch(() => {});
  });
  return seen;
}

async function waitFor<T>(fn: () => T | undefined | null | false, ms = 20_000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > until) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function goto(page: Page, url: string) {
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
  } catch {
    throw new Error('the page did not open');
  }
}

/** A fresh emailed code or link for `authEmail`, straight from the dev project (nothing is sent). */
async function freshLink(authEmail: string, redirectTo?: string) {
  const { data, error } = await admin().auth.admin.generateLink({ type: 'magiclink', email: authEmail, options: { redirectTo } });
  if (error || !data?.properties) throw new Error(`generate link: ${error?.message ?? 'nothing'}`);
  return data.properties;
}

async function signedIn(page: Page) {
  await page.waitForURL((u) => !/\/(login|auth\/callback)/.test(u.pathname), { timeout: 30_000 }).catch(() => {
    throw new Error('still on the sign-in page');
  });
}

async function openLogin(context: BrowserContext, subdomain: string, tab: 'Password' | 'Magic Link' | 'Code') {
  const page = await context.newPage();
  const seen = watchAuth(page);
  await goto(page, site('/login', subdomain));
  await page.getByRole('tab', { name: tab }).click();
  return { page, seen };
}

async function typeEmail(page: Page, email: string) {
  await page.locator('input[type="email"]').first().fill(email);
}

async function clickWhenOn(page: Page, name: string | RegExp) {
  const b = page.getByRole('button', { name }).first();
  for (let i = 0; i < 40 && (await b.isDisabled().catch(() => true)); i++) await page.waitForTimeout(500);
  await b.click();
}

test.skip(!ready, 'dev only');

for (const scenario of ['brand new email', 'email that is a client elsewhere'] as const) {
  test(`separate logins on dev: ${scenario}`, async ({ browser }) => {
    const keyed = scenario === 'email that is a client elsewhere';
    test.setTimeout(8 * 60_000);
    const stamp = randomBytes(4).toString('hex');
    const email = `owner-${stamp}@separate-logins.test`;
    const subdomain = `sl-check-${stamp}`;
    const password = randomBytes(18).toString('base64url');

    let elsewhereId = '';
    if (scenario === 'email that is a client elsewhere') {
      elsewhereId = await step('set up: the email is a client login at another studio', async () => {
        const { data, error } = await admin().auth.admin.createUser({
          email, email_confirm: true, password, user_metadata: { subdomain: ELSEWHERE_STUDIO },
        });
        if (error || !data.user) throw new Error(error?.message ?? 'no user');
        return data.user.id;
      });
    }

    // 1. Sign up on /create-studio: the request goes under the private sign-up key.
    const signupKey = await signupLoginKey(email);
    await step(`${scenario}: sign-up sends under the sign-up key`, async () => {
      const context = await browser.newContext({ locale: 'en-GB' });
      const page = await context.newPage();
      const seen = watchAuth(page);
      await goto(page, site('/create-studio', 'app'));
      await page.locator('#sss-first').fill('Check');
      await page.locator('#sss-last').fill('Separate');
      await page.locator('#sss-email').fill(email);
      const send = page.locator('form button[type="submit"]').last();
      for (let i = 0; i < 40 && (await send.isDisabled().catch(() => true)); i++) await page.waitForTimeout(500);
      await send.click();
      const sent = await waitFor(() => seen.find((s) => s.kind === 'otp' || (s.kind === 'client-sign-in' && s.body.action === 'send_code')));
      const authEmail = sent.kind === 'otp' ? sent.email : String(sent.body.auth_email ?? '').toLowerCase();
      check(authEmail === signupKey, 'sign-up did not use the sign-up key');
      if (sent.kind === 'otp') {
        const data = (sent.body.data ?? {}) as Record<string, unknown>;
        check(String(data.login_email ?? '').toLowerCase() === email, 'sign-up did not carry the real email');
      }
      await page.getByRole('heading', { name: /check your email/i }).waitFor({ timeout: 30_000 }).catch(() => {
        throw new Error(`no "Check your email" screen (the send answered ${sent.status ?? 'nothing'})`);
      });
      await context.close();
    });

    // 2. The emailed link, then the studio is made (the call the wizard makes).
    let ownerId = '';
    let tenantId = '';
    await step(`${scenario}: the emailed link and the new studio`, async () => {
      const props = await freshLink(signupKey);
      const c = anon();
      const { data, error } = await c.auth.verifyOtp({ type: 'magiclink', token_hash: props.hashed_token });
      if (error || !data.session) throw new Error(`link: ${error?.message ?? 'no session'}`);
      ownerId = data.session.user.id;
      check(ownerId !== elsewhereId, 'sign-up reused the other studio\'s login');
      const { data: made, error: fnError } = await c.functions.invoke('provision-studio', {
        body: {
          action: 'self_serve', name: 'Separate logins check', subdomain, plan: 'essential', vertical: 'generic',
          paymentProvider: 'grow', invoicingProvider: 'grow', termsVersion: 'dev-check', termsLanguage: 'en',
          checkUnavailable: true,
        },
      });
      if (fnError || !made?.tenantId) {
        // The function's own refusal code (e.g. self_serve_disabled), never the request.
        const ctx = (fnError as { context?: Response } | null)?.context;
        const body = ctx ? await ctx.json().catch(() => null) : made;
        const status = ctx?.status ?? '';
        throw new Error(`create studio: ${status} ${String((body as { error?: unknown } | null)?.error ?? 'no studio')}`);
      }
      tenantId = made.tenantId;
      const svc = admin();
      const { data: t } = await svc.from('tenants').select('separate_logins').eq('id', tenantId).maybeSingle();
      // Choice B (28 Dec 2026): the owner keeps a plain login when no other login has the
      // email; only an email already in use gets the studio's own key (and separate logins).
      check(t?.separate_logins === keyed, keyed ? 'the studio is not marked as using separate logins' : 'a brand new owner\'s studio was marked as using separate logins');
      const { data: u } = await svc.auth.admin.getUserById(ownerId);
      check(
        (u.user?.email ?? '') === (keyed ? await studioLoginKey(tenantId, email) : email),
        keyed ? 'the owner login is not under the studio key' : 'the brand new owner did not keep a plain login',
      );
      const { data: p } = await svc.from('user_profiles').select('email, tenant_id, role').eq('id', ownerId).maybeSingle();
      check(p?.tenant_id === tenantId && (p?.email ?? '').toLowerCase() === email, 'the owner profile is wrong');
      check((p?.role ?? []).includes('tenant_admin'), 'the owner is not the studio admin');
    });
    const ownerKey = keyed ? await studioLoginKey(tenantId, email) : email;

    // 3. Signed out, then back in on the studio's own page, every way.
    await step(`${scenario}: sign in by code`, async () => {
      const context = await browser.newContext({ locale: 'en-GB' });
      const { page, seen } = await openLogin(context, subdomain, 'Code');
      await typeEmail(page, email);
      await clickWhenOn(page, 'Send code');
      const sent = await waitFor(() => seen.find((s) => s.kind === 'otp'));
      check(sent.email === ownerKey, 'the code was asked for under another login');
      const props = await freshLink(ownerKey);
      await page.locator('input[autocomplete="one-time-code"], input[inputmode="numeric"]').first().fill(props.email_otp);
      await clickWhenOn(page, 'Verify code');
      await signedIn(page);
      await context.close();
    });

    await step(`${scenario}: sign in by link`, async () => {
      const context = await browser.newContext({ locale: 'en-GB' });
      const { page, seen } = await openLogin(context, subdomain, 'Magic Link');
      await typeEmail(page, email);
      await clickWhenOn(page, 'Send Link');
      await waitFor(() => seen.find((s) => s.kind === 'otp'));
      const sent = seen.find((s) => s.kind === 'otp');
      check(sent?.email === ownerKey, 'the link was asked for under another login');
      const props = await freshLink(ownerKey, site('/auth/callback', subdomain));
      await goto(page, props.action_link);
      await signedIn(page);
      await context.close();
    });

    await step(`${scenario}: sign in by password`, async () => {
      const { error } = await admin().auth.admin.updateUserById(ownerId, { password });
      if (error) throw new Error(error.message);
      const context = await browser.newContext({ locale: 'en-GB' });
      const { page, seen } = await openLogin(context, subdomain, 'Password');
      await typeEmail(page, email);
      await page.locator('input[type="password"]').first().fill(password);
      await clickWhenOn(page, 'Sign In');
      const sent = await waitFor(() => seen.find((s) => s.kind === 'password'));
      check(sent.email === ownerKey, 'the password was tried on another login');
      await signedIn(page);
      await context.close();
    });

    await step(`${scenario}: forgot password`, async () => {
      const context = await browser.newContext({ locale: 'en-GB' });
      const { page, seen } = await openLogin(context, subdomain, 'Password');
      await typeEmail(page, email);
      await clickWhenOn(page, 'Forgot password?');
      const sent = await waitFor(() => seen.find((s) => s.kind === 'recover'));
      check(sent.email === ownerKey, 'the reset was asked for under another login');
      await page.getByText(/we've emailed it a link to set a new password/i).waitFor({ timeout: 20_000 }).catch(() => {
        throw new Error('no "we\'ve emailed it a link" message');
      });
      await context.close();
    });

    await step(`${scenario}: email-a-code when the security check can't load`, async () => {
      const context = await browser.newContext({ locale: 'en-GB' });
      await context.route(/challenges\.cloudflare\.com/, (r) => r.abort());
      const { page, seen } = await openLogin(context, subdomain, 'Code');
      await typeEmail(page, email);
      await clickWhenOn(page, /Send code|Email me a sign-in code/);
      const sent = await waitFor(() => seen.find((s) => s.kind === 'otp' || (s.kind === 'client-sign-in' && s.body.action === 'send_code')));
      if (sent.kind === 'otp') {
        // The security check is off on dev, so the normal way was used; still the studio's login.
        check(sent.email === ownerKey, 'the code was asked for under another login');
      } else {
        const asked = String(sent.body.auth_email ?? '').toLowerCase();
        check(keyed ? asked === ownerKey : !asked || asked === email, 'our server was asked under another login');
      }
      const props = await freshLink(ownerKey);
      await page.locator('input[autocomplete="one-time-code"], input[inputmode="numeric"]').first().fill(props.email_otp);
      await clickWhenOn(page, 'Verify code');
      await signedIn(page);
      await context.close();
    });

    if (elsewhereId) {
      await step(`${scenario}: the other studio's login is untouched and still signs in`, async () => {
        const { data: u } = await admin().auth.admin.getUserById(elsewhereId);
        check((u.user?.email ?? '').toLowerCase() === email, 'the other studio\'s login changed');
        const { data: p } = await admin().from('user_profiles').select('tenant_id').eq('id', elsewhereId).maybeSingle();
        const { data: t } = await admin().from('tenants').select('id').eq('subdomain', ELSEWHERE_STUDIO).maybeSingle();
        check(!!p && p.tenant_id === t?.id, 'the other studio\'s profile moved');
        const { error } = await anon().auth.signInWithPassword({ email, password });
        if (error) throw new Error(`the other studio's login: ${error.message}`);
      });
    }
  });
}
