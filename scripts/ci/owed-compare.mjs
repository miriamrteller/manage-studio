#!/usr/bin/env node
/**
 * What clients owe, worked out by two versions of the `owed` function on the same throwaway studio:
 * the answers must be the same, and it shows how long each takes. Every call to the database waits
 * 30 ms first, about what it takes live, because those waits are what made it slow (29 Dec 2026).
 *
 *   node scripts/ci/owed-compare.mjs old=/tmp/old new=.
 *
 * Needs a started local Supabase with the demo studios (API_URL, ANON_KEY, SERVICE_ROLE_KEY, DB_URL)
 * and Deno. It changes that throwaway studio: some places wait for their first payment, one month
 * has failed. Used by .github/workflows/owed-compare.yml.
 */
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import http from 'node:http';
import { isDeepStrictEqual } from 'node:util';

const { API_URL, ANON_KEY, SERVICE_ROLE_KEY, DB_URL } = process.env;
const DB_WAIT_MS = 30;
const RUNS = 15;
const PROXY_PORT = 54398;
const OWNER = { email: 'admin@opalswift.com', password: process.env.E2E_ADMIN_PASSWORD ?? 'devPassword123' };

const sql = (text) => execFileSync('psql', [DB_URL, '-XAtq', '-v', 'ON_ERROR_STOP=1', '-c', text], { encoding: 'utf8' }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (list) => Math.round([...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]);

const tenant = sql("select id from tenants where subdomain = 'creativeballet'");
const waiting = sql(`
  set session_replication_role = replica;
  update seasons set start_date = current_date - 7, end_date = current_date + 90 where tenant_id = '${tenant}';
  update offerings set price_per_class_minor = 6000
    where tenant_id = '${tenant}' and season_id is not null and day_of_week is not null and price_minor is not null;
  -- Everyone waits to pay for one class priced by the term; two more have a failed month.
  insert into engagements (tenant_id, person_id, offering_id, season_id, status, created_at)
    select '${tenant}', p.id, o.id, o.season_id, 'pending_payment', now() - (row_number() over (order by p.id)) * interval '1 hour'
    from (select id from people where tenant_id = '${tenant}' order by id limit 8) p,
         (select id, season_id from offerings where tenant_id = '${tenant}' and price_per_class_minor is not null order by id limit 1) o;
  with failed as (
    insert into engagements (tenant_id, person_id, offering_id, season_id, status, discount_lines)
      select '${tenant}', p.id, o.id, o.season_id, 'active', '[{"kind":"coupon","amount_minor":1500}]'::jsonb
      from (select id from people where tenant_id = '${tenant}' order by id limit 2) p,
           (select id, season_id from offerings where tenant_id = '${tenant}' and price_per_class_minor is not null order by id offset 1 limit 1) o
      returning id)
  insert into billing_schedules (tenant_id, engagement_id, next_billing_date, attempt_count, first_failed_at)
    select '${tenant}', id, date_trunc('month', current_date)::date, 1, now() - interval '3 days' from failed;
  select count(*) from engagements where tenant_id = '${tenant}' and status = 'pending_payment';
`).split('\n').pop();
console.log(`${waiting} places wait for their first payment`);

let calls = 0;
const target = new URL(API_URL);
const proxy = http.createServer((req, res) => {
  calls += 1;
  setTimeout(() => {
    const up = http.request(
      { host: target.hostname, port: target.port, path: req.url, method: req.method, headers: { ...req.headers, host: target.host }, agent: false },
      (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); },
    );
    up.on('error', () => { res.writeHead(502); res.end(); });
    req.pipe(up);
  }, DB_WAIT_MS);
}).listen(PROXY_PORT, '127.0.0.1');

const versions = process.argv.slice(2).map((a, i) => {
  const [name, folder] = a.split('=');
  const port = 8901 + i;
  const child = spawn('deno', ['run', '-A', '--no-lock', '--config', `${folder}/supabase/functions/owed/deno.json`, `${folder}/supabase/functions/owed/index.ts`], {
    env: { ...process.env, DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${port}`, SUPABASE_URL: `http://127.0.0.1:${PROXY_PORT}`, SUPABASE_ANON_KEY: ANON_KEY, SUPABASE_SERVICE_ROLE_KEY: SERVICE_ROLE_KEY },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  return { name, port, child, times: [], calls: 0, answer: null };
});

let failed = '';
try {
  const signIn = await fetch(`${API_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: ANON_KEY, 'content-type': 'application/json' }, body: JSON.stringify(OWNER),
  });
  const { access_token: token } = await signIn.json();
  if (!token) throw new Error(`the demo owner could not sign in (${signIn.status})`);

  const ask = async (v, authorization = `Bearer ${token}`) => {
    const from = performance.now();
    const r = await fetch(`http://127.0.0.1:${v.port}/`, { method: 'POST', headers: { authorization, 'content-type': 'application/json' }, body: '{}' });
    const answer = await r.json();
    return { status: r.status, answer, ms: performance.now() - from };
  };
  for (const v of versions) {
    for (let i = 0; ; i++) {
      if (await fetch(`http://127.0.0.1:${v.port}/`, { method: 'OPTIONS' }).then((r) => r.ok, () => false)) break;
      if (i > 90) throw new Error(`${v.name} did not start`);
      await sleep(1000);
    }
    const refused = await ask(v, `Bearer ${token.slice(0, -6)}AAAAAA`);
    if (refused.status !== 401) throw new Error(`${v.name} answered ${refused.status} to a token that isn't real`);
  }
  for (let run = -1; run < RUNS; run++) {
    for (const v of run % 2 ? [...versions].reverse() : versions) {
      calls = 0;
      const { status, answer, ms } = await ask(v);
      if (status !== 200) throw new Error(`${v.name} answered ${status}: ${JSON.stringify(answer)}`);
      if (run >= 0) v.times.push(ms);
      v.calls = calls;
      v.answer = answer.items;
    }
  }
  const [old, ...rest] = versions;
  const kinds = {};
  for (const i of old.answer) kinds[i.kind] = (kinds[i.kind] ?? 0) + 1;
  const table = ['| Version | Middle | Slowest | Database calls |', '| --- | --- | --- | --- |',
    ...versions.map((v) => `| ${v.name} | ${median(v.times)} ms | ${Math.round(Math.max(...v.times))} ms | ${v.calls} |`),
    '', `Owed lines: ${JSON.stringify(kinds)}`].join('\n');
  console.log(table);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n`);
  if (!kinds.class_place || !kinds.monthly_failed) failed = 'a waiting place or a failed month is missing, so this compared too little';
  for (const v of rest) {
    if (!isDeepStrictEqual(v.answer, old.answer)) {
      failed = `${v.name} gives another answer than ${old.name}`;
      old.answer.forEach((line, i) => {
        if (!isDeepStrictEqual(line, v.answer[i])) console.log(line.kind, line.amountMinor, '->', v.answer[i]?.kind, v.answer[i]?.amountMinor);
      });
    }
  }
} catch (err) {
  failed = err.message;
} finally {
  for (const v of versions) v.child.kill();
  proxy.close();
}
if (failed) console.log(`::error::${failed}`);
process.exit(failed ? 1 : 0);
