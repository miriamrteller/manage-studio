// Real sign-in check (27 Dec 2026, separate logins per studio, PR #1093). On the throwaway local
// Supabase of CI's local-stack job, with every migration applied, it signs real logins in through
// Supabase Auth itself, not a mock:
//
//   - an existing studio admin and an existing client: by password, by emailed code and by
//     emailed link;
//   - a new studio owner: signs up with an emailed code, gets the studio
//     (create_self_serve_studio), then signs back in by password, code and link;
//   - a new studio owner who signs up under the private sign-up key (the separate-logins way):
//     after the emailed code confirms the login, the studio is made and the owner keeps their
//     real email. Supabase Auth rewrites user_metadata.email when it confirms an email, so this
//     is the step that proves the real email survives (dev check, 28 Dec 2026: the studio was
//     refused with account_has_studio).
//
// Codes and links are read from the local stack's own mail catcher (Mailpit). Everything runs on
// 127.0.0.1 only: the script refuses any other address. Nothing it prints holds an email address,
// code, link or key: only "ok <step>" lines, and a masked reason when a step fails.
//
//   API_URL=… ANON_KEY=… SERVICE_ROLE_KEY=… node scripts/ci/real-sign-in-check.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';

const require = createRequire(new URL('../../apps/web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');

const API_URL = process.env.API_URL ?? '';
const ANON_KEY = process.env.ANON_KEY ?? '';
const SERVICE_ROLE_KEY = process.env.SERVICE_ROLE_KEY ?? '';
const MAIL_URL = process.env.MAIL_URL ?? 'http://127.0.0.1:54324';
const STUDIO = 'creativeballet'; // seeded by supabase/seed.sql

const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;
if (!LOCAL.test(API_URL.replace(/\/$/, '')) || !LOCAL.test(MAIL_URL.replace(/\/$/, '')) || !ANON_KEY || !SERVICE_ROLE_KEY) {
  console.error('real-sign-in-check: runs against the local Supabase only (API_URL and MAIL_URL on 127.0.0.1, with its keys).');
  process.exit(1);
}

/** Never print an address, code, link or token. */
function mask(text) {
  return String(text ?? '')
    .replace(/[^\s@"'<>]+@[^\s@"'<>]+/g, '<email>')
    .replace(/https?:\/\/\S+/g, '<link>')
    .replace(/\b\d{6}\b/g, '<code>')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<token>')
    .slice(0, 200);
}

let failures = 0;
async function step(name, fn) {
  try {
    await fn();
    console.log(`ok   ${name}`);
  } catch (err) {
    failures++;
    console.log(`FAIL ${name}: ${mask(err instanceof Error ? err.message : err)}`);
  }
}

const service = createClient(API_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const anon = () => createClient(API_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = randomBytes(4).toString('hex');
const PASSWORD = randomBytes(18).toString('base64url');

async function tenantId(subdomain) {
  const { data, error } = await service.from('tenants').select('id').eq('subdomain', subdomain).maybeSingle();
  if (error || !data?.id) throw new Error(`no studio ${subdomain}`);
  return data.id;
}

/** The newest message to `email` that arrived after `since`, as text. */
async function latestMail(email, since) {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`${MAIL_URL}/api/v1/messages?limit=50`);
    if (res.ok) {
      const { messages = [] } = await res.json();
      const hit = messages.find((m) => (m.To ?? []).some((t) => (t.Address ?? '').toLowerCase() === email)
        && new Date(m.Created).getTime() >= since);
      if (hit) {
        const full = await (await fetch(`${MAIL_URL}/api/v1/message/${hit.ID}`)).json();
        return `${full.Text ?? ''}\n${full.HTML ?? ''}`;
      }
    }
    await sleep(500);
  }
  throw new Error('no email arrived');
}

async function requestEmail(email, options) {
  await sleep(1_200); // the local stack allows one email a second per address
  const since = Date.now() - 1_000;
  const { error } = await anon().auth.signInWithOtp({ email, options });
  if (error) throw new Error(`send: ${error.message}`);
  return latestMail(email, since);
}

function codeIn(mail) {
  const m = mail.match(/Your code:\s*(\d{6})\b/);
  if (!m) throw new Error('the email has no code');
  return m[1];
}

function linkIn(mail) {
  const m = mail.replace(/&amp;/g, '&').match(/https?:\/\/[^\s"'<>]*\/auth\/v1\/verify\?[^\s"'<>]+/);
  if (!m) throw new Error('the email has no sign-in link');
  return m[0];
}

/** The signed-in login's own profile, through its own session (row security applies). */
async function ownProfile(client) {
  const { data: u } = await client.auth.getUser();
  const { data, error } = await client.from('user_profiles').select('tenant_id, role').eq('id', u.user.id).maybeSingle();
  if (error || !data) throw new Error(`profile: ${error?.message ?? 'none'}`);
  return data;
}

async function expectStudio(client, studioId, role) {
  const p = await ownProfile(client);
  if (p.tenant_id !== studioId) throw new Error('signed in to the wrong studio');
  if (role && !(p.role ?? []).includes(role)) throw new Error(`missing role ${role}`);
}

async function signInAllWays(label, email, studioId, role) {
  await step(`${label}: password`, async () => {
    const c = anon();
    const { error } = await c.auth.signInWithPassword({ email, password: PASSWORD });
    if (error) throw new Error(error.message);
    await expectStudio(c, studioId, role);
  });
  await step(`${label}: emailed code`, async () => {
    const mail = await requestEmail(email, { shouldCreateUser: false });
    const c = anon();
    const { error } = await c.auth.verifyOtp({ email, token: codeIn(mail), type: 'email' });
    if (error) throw new Error(error.message);
    await expectStudio(c, studioId, role);
  });
  await step(`${label}: emailed link`, async () => {
    const mail = await requestEmail(email, { shouldCreateUser: false });
    const res = await fetch(linkIn(mail), { redirect: 'manual' });
    const to = res.headers.get('location') ?? '';
    const hash = new URLSearchParams(to.split('#')[1] ?? '');
    const access = hash.get('access_token');
    const refresh = hash.get('refresh_token');
    if (!access || !refresh) throw new Error(`the link did not sign in (${res.status})`);
    const c = anon();
    const { error } = await c.auth.setSession({ access_token: access, refresh_token: refresh });
    if (error) throw new Error(error.message);
    await expectStudio(c, studioId, role);
  });
}

async function makeLogin(email, subdomain) {
  const { data, error } = await service.auth.admin.createUser({
    email, password: PASSWORD, email_confirm: true, user_metadata: { subdomain },
  });
  if (error || !data?.user?.id) throw new Error(`create login: ${error?.message ?? 'no user'}`);
  return data.user.id;
}

const studioId = await tenantId(STUDIO);

// An existing studio admin and an existing client of the seeded studio.
const adminEmail = `admin-${stamp}@signin-check.test`;
const clientEmail = `client-${stamp}@signin-check.test`;
await step('set up: studio admin and client logins', async () => {
  const adminId = await makeLogin(adminEmail, STUDIO);
  const { error } = await service.from('user_profiles').update({ role: ['tenant_admin'] }).eq('id', adminId);
  if (error) throw new Error(error.message);
  await makeLogin(clientEmail, STUDIO);
});
await signInAllWays('studio admin', adminEmail, studioId, 'tenant_admin');
await signInAllWays('client', clientEmail, studioId);

// The screens read a child's receipt language through the family account to the parent, in one read
// with two joins (RECEIPT_LANGUAGE_CLIENT_COLUMNS). A join named wrongly would leave the receipt box
// empty, and no unit test can see that, so it is read here as the admin, row security on.
await step('studio admin: a child’s receipt language comes from the parent', async () => {
  const source = readFileSync(new URL('../../packages/shared/src/receiptLanguage.ts', import.meta.url), 'utf8');
  const columns = source.match(/RECEIPT_LANGUAGE_CLIENT_COLUMNS =\s*'([^']+)'/)?.[1];
  if (!columns) throw new Error('the columns were not found');
  const c = anon();
  const { error: signIn } = await c.auth.signInWithPassword({ email: adminEmail, password: PASSWORD });
  if (signIn) throw new Error(signIn.message);
  const { data: account, error: accountError } = await service.from('accounts').select('id, person_id').eq('tenant_id', studioId).limit(1).single();
  if (accountError) throw new Error(accountError.message);
  const { data: child, error: childError } = await service.from('people')
    .insert({ tenant_id: studioId, name: `Child ${stamp}`, account_id: account.id }).select('id').single();
  if (childError) throw new Error(childError.message);
  const { error: chosen } = await c.from('people').update({ receipt_language: 'en' }).eq('id', account.person_id);
  if (chosen) throw new Error(chosen.message);
  const { data, error } = await c.from('people').select(columns).eq('id', child.id).single();
  if (error) throw new Error(error.message);
  if (data.account?.holder?.receipt_language !== 'en') throw new Error('the parent’s choice was not read');
  for (const read of [
    c.from('payments').select(`id, person:people!payments_person_id_fkey(id, ${columns})`).limit(1),
    c.from('imported_income').select(`id, person:people!imported_income_person_id_fkey(id, ${columns})`).limit(1),
  ]) {
    const { error: joined } = await read;
    if (joined) throw new Error(joined.message);
  }
});

// A new studio owner signs up (the self-serve way), gets the studio, and signs back in.
const ownerEmail = `owner-${stamp}@signin-check.test`;
const subdomain = `signin-check-${stamp}`;
let newStudioId = '';
await step('new studio: sign up with an emailed code', async () => {
  const mail = await requestEmail(ownerEmail, {
    shouldCreateUser: true,
    data: { signup: 'self_serve_studio', first_name: 'Check', last_name: '', language: 'en' },
  });
  const c = anon();
  const { data, error } = await c.auth.verifyOtp({ email: ownerEmail, token: codeIn(mail), type: 'email' });
  if (error || !data.user) throw new Error(error?.message ?? 'no user');
  const { data: tenant, error: rpcError } = await service.rpc('create_self_serve_studio', {
    p_user_id: data.user.id, p_name: 'Sign-in check', p_subdomain: subdomain, p_plan: 'essential',
    p_vertical: 'generic', p_language_default: 'en', p_country: 'IL', p_currency: 'ILS', p_phone_region: 'IL',
    p_payment_provider: 'grow', p_invoicing_provider: 'grow', p_primary_color: '#5B6CFF', p_accent_color: '#21D1C2',
    p_terms_version: 'v-check', p_terms_language: 'en',
  });
  if (rpcError || !tenant) throw new Error(`create studio: ${rpcError?.message ?? 'no studio'}`);
  newStudioId = tenant;
  await expectStudio(c, newStudioId, 'tenant_admin');
  const { error: pwError } = await service.auth.admin.updateUserById(data.user.id, { password: PASSWORD });
  if (pwError) throw new Error(pwError.message);
});
if (newStudioId) await signInAllWays('new studio owner', ownerEmail, newStudioId, 'tenant_admin');

// The same sign-up under the private sign-up key, as the app does (separate logins, sign-up on
// live since 28 Dec 2026). Mirrors signupLoginKey, studioLoginKey and REAL_EMAIL_METADATA_KEY in
// packages/shared/src/studioLogin.ts. Choice B: a brand new email keeps a plain login; an email
// that already has a login (here the studio's client) gets the new studio's own key.
const hex = (input) => createHash('sha256').update(input).digest('hex').slice(0, 48);
const signupKeyFor = (email) => `s-${hex(`signup:${email}`)}@login.opalswift.com`;
const studioKeyFor = (studioId, email) => `s-${hex(`${studioId.toLowerCase()}:${email}`)}@login.opalswift.com`;

async function signUpUnderKey(label, email, sub) {
  let made = null;
  await step(`new studio, sign-up key, ${label}: the code confirms, the studio is made, the real email is kept`, async () => {
    const key = signupKeyFor(email);
    const mail = await requestEmail(key, {
      shouldCreateUser: true,
      data: { signup: 'self_serve_studio', first_name: 'Check', last_name: '', language: 'en', login_email: email },
    });
    const c = anon();
    const { data, error } = await c.auth.verifyOtp({ email: key, token: codeIn(mail), type: 'email' });
    if (error || !data.user) throw new Error(error?.message ?? 'no user');
    const { data: tenant, error: rpcError } = await service.rpc('create_self_serve_studio', {
      p_user_id: data.user.id, p_name: 'Sign-in check', p_subdomain: sub, p_plan: 'essential',
      p_vertical: 'generic', p_language_default: 'en', p_country: 'IL', p_currency: 'ILS', p_phone_region: 'IL',
      p_payment_provider: 'grow', p_invoicing_provider: 'grow', p_primary_color: '#5B6CFF', p_accent_color: '#21D1C2',
      p_terms_version: 'v-check', p_terms_language: 'en',
    });
    if (rpcError || !tenant) throw new Error(`create studio: ${rpcError?.message ?? 'no studio'}`);
    const { data: profile } = await service.from('user_profiles').select('email, tenant_id').eq('id', data.user.id).maybeSingle();
    if (profile?.tenant_id !== tenant) throw new Error('the owner is not on the new studio');
    if (String(profile?.email ?? '').toLowerCase() !== email) throw new Error('the owner lost their real email');
    const { data: u } = await service.auth.admin.getUserById(data.user.id);
    const { data: t } = await service.from('tenants').select('separate_logins').eq('id', tenant).maybeSingle();
    made = { id: data.user.id, tenant, authEmail: String(u?.user?.email ?? '').toLowerCase(), separate: t?.separate_logins === true };
  });
  return made;
}

const keyOwnerEmail = `keyowner-${stamp}@signin-check.test`;
const fresh = await signUpUnderKey('brand new email', keyOwnerEmail, `${subdomain}-k`);
if (fresh) {
  await step('new studio, sign-up key, brand new email: the owner keeps a plain login', async () => {
    if (fresh.authEmail !== keyOwnerEmail) throw new Error('the login is not the plain email');
    if (fresh.separate) throw new Error('the studio was marked as using separate logins');
  });
}
const taken = await signUpUnderKey('email already in use', clientEmail, `${subdomain}-c`);
if (taken) {
  await step('new studio, sign-up key, email already in use: the owner gets the studio key, the other login is untouched', async () => {
    if (taken.authEmail !== studioKeyFor(taken.tenant, clientEmail)) throw new Error('the login is not the studio key');
    if (!taken.separate) throw new Error('the studio is not marked as using separate logins');
    const { data: other } = await service.from('user_profiles').select('tenant_id').eq('tenant_id', studioId).ilike('email', clientEmail);
    if ((other ?? []).length !== 1) throw new Error('the other studio\'s login changed');
  });
}

if (failures) {
  console.log(`real-sign-in-check: ${failures} step(s) failed`);
  process.exit(1);
}
console.log('real-sign-in-check: all steps passed');
