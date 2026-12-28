// Dev message check: sends MADE-UP client messages (English and Hebrew, short and messy, every
// name, number and address invented) to the real Paste a message reader on the DEV project, and
// checks what comes back. Never a real message. Run by .github/workflows/dev-message-check.yml.
//
//   SUPABASE_URL=… PUBLISHABLE_KEY=… DEV_PASSWORD=… node scripts/ci/message-check/check.mjs
//
// Writes a Markdown report to $GITHUB_STEP_SUMMARY (or stdout) and exits 1 if any case is wrong.

import { appendFileSync, readFileSync } from 'node:fs';

const PROD_REF = 'oogxajjanbyqhljxcmql';
const url = process.env.SUPABASE_URL ?? '';
const key = process.env.PUBLISHABLE_KEY ?? '';
const password = process.env.DEV_PASSWORD ?? '';
if (!url || url.includes(PROD_REF)) throw new Error('SUPABASE_URL must be the dev project.');

const cases = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8'));
const out = [];
const say = (line) => out.push(line);

async function signIn(email) {
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json();
  if (!body.access_token) throw new Error(`Could not sign in to dev as ${email}.`);
  console.log(`::add-mask::${body.access_token}`);
  return { token: body.access_token, userId: body.user.id };
}

async function rest(token, path) {
  const res = await fetch(`${url}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

/** The studio's active packages, as New project sends them. */
async function packagesOf(login) {
  const [profile] = await rest(login.token, `user_profiles?select=tenant_id&id=eq.${login.userId}`);
  return rest(
    login.token,
    `offerings?select=id,name&tenant_id=eq.${profile.tenant_id}&offering_type=eq.appointment&status=eq.active&order=name`,
  );
}

const digits = (v) => (v ?? '').replace(/\D/g, '');
const has = (v, part) => (v ?? '').toLocaleLowerCase().includes(part.toLocaleLowerCase());

/** What is wrong with one reading, compared with what the case expects. Empty when right. */
function problems(reading, expect, choiceId) {
  const wrong = [];
  for (const [field, want] of Object.entries(expect)) {
    const got = reading?.[field] ?? null;
    if (want === null) {
      if (got !== null) wrong.push(`${field} should be empty, got "${got}"`);
    } else if (field === 'phone') {
      if (digits(got) !== want) wrong.push(`phone "${got}"`);
    } else if (field === 'choiceId') {
      if (got !== choiceId) wrong.push(`package ${got}`);
    } else if (want === '*') {
      if (!got) wrong.push(`${field} missing`);
    } else if (field === 'startsAt' || field === 'birthDate') {
      if (!(got ?? '').startsWith(want)) wrong.push(`${field} "${got}"`);
    } else if (!has(got, want)) {
      wrong.push(`${field} "${got}"`);
    }
  }
  return wrong;
}

const logins = {};
let fail = 0;
say('## Paste a message check (dev, made-up messages)');
for (const c of cases) {
  logins[c.login] ??= await signIn(c.login);
  const login = logins[c.login];
  let choices;
  let text = c.text;
  let choiceId = null;
  if (c.form === 'project') {
    choices = (await packagesOf(login)).slice(0, 100);
    if (!choices.length) throw new Error(`${c.login} has no packages on dev.`);
    text = text.replace('{{package}}', choices[0].name);
    choiceId = choices[0].id;
  }
  const res = await fetch(`${url}/functions/v1/translate-email-text`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${login.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ task: 'read_message', text, form: c.form, language: c.language, choices }),
  });
  const body = await res.json().catch(() => ({}));
  const reading = body.reading ?? null;
  let wrong;
  if (c.expectNothing) {
    wrong = res.status === 422 || (reading && Object.values(reading).every((v) => v === null)) ? [] : [`expected nothing, got HTTP ${res.status}`];
  } else {
    wrong = res.status === 200 ? problems(reading, c.expect, choiceId) : [`HTTP ${res.status} ${JSON.stringify(body)}`];
  }
  if (wrong.length) fail = 1;
  say(`### ${c.name}: ${wrong.length ? `**wrong** (${wrong.join('; ')})` : '**right**'}`);
  say(`Message: ${text}`);
  say('```json');
  say(JSON.stringify(reading ?? body, null, 2));
  say('```');
  if (wrong.length) console.log(`::error::${c.name}: ${wrong.join('; ')}`);
}

const report = out.join('\n') + '\n';
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
else console.log(report);
process.exit(fail);
