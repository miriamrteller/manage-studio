import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compare, countRules, findIn, isChecked, MAX_LINES } from './ratchets.mjs';

const SERVER = 'supabase/functions/x/index.ts';
const WEB = 'apps/web/src/x.ts';
const rules = (code, file = SERVER) => findIn(file, `async function f(db: Db, id: string) {\n${code}\n}`).map((x) => x.rule);

test('a database error nobody looks at is found', () => {
  for (const code of [
    "const { data } = await db.from('people').select('id').eq('id', id).maybeSingle();",
    "await db.from('people').update({ a: 1 }).eq('id', id);",
    "await db.rpc('do_it');",
    "db.from('people').delete().eq('id', id);",
    "void db.from('people').delete().eq('id', id);",
    "const q = db.from('people').select('id').limit(1); const { data } = await q; return data;",
    "const n = (await db.from('people').select('id').limit(1)).data;",
    "const res = await db.from('people').select('id').limit(1); return res.data;",
    "const [{ data: a }, { data: b, error }] = await Promise.all([db.from('a').select('x').limit(1), db.from('b').select('x').limit(1)]); if (error) throw error; return [a, b];",
  ]) assert.deepEqual(rules(code), ['ignored-error'], code);
});

test('an error that is looked at, thrown or handed on is fine', () => {
  for (const code of [
    "const { data, error } = await db.from('people').select('id').eq('id', id).maybeSingle(); if (error) throw error; return data;",
    "const res = await db.from('people').update({ a: 1 }).eq('id', id); if (res.error) throw res.error;",
    "return await db.from('people').select('id').limit(1);",
    "const row = mustRead(await db.from('people').select('id').limit(1));",
    "const res = await db.from('people').select('id').limit(1); return check(res);",
    "await db.from('people').delete().eq('id', id).throwOnError();",
    "const q = db.from('people').select('id').limit(1); const { data, error } = await q; if (error) throw error; return data;",
    "const list = Array.from(ids); await wait(list);",
  ]) assert.deepEqual(rules(code), [], code);
});

test('a server call without a time limit is found; one with a signal is fine', () => {
  assert.deepEqual(rules("await fetch('https://a.test');"), ['no-time-limit']);
  assert.deepEqual(rules("await fetch('https://a.test', { method: 'POST' });"), ['no-time-limit']);
  assert.deepEqual(rules("await fetch('https://a.test', { signal: AbortSignal.timeout(5000) });"), []);
  assert.deepEqual(rules("await fetch('https://a.test');", WEB), [], 'the browser has its own');
});

test('a list with no end is found; one row, a count, a page or a later limit is fine', () => {
  const read = (rest) => rules(`const { data, error } = await db.from('people')${rest}; if (error) throw error; return data;`);
  assert.deepEqual(read(".select('id').eq('tenant_id', id)"), ['no-limit']);
  assert.deepEqual(read(".select('id').eq('tenant_id', id).limit(20)"), []);
  assert.deepEqual(read(".select('id').range(0, 99)"), []);
  assert.deepEqual(read(".select('id').eq('id', id)"), []);
  assert.deepEqual(read(".select('id', { count: 'exact', head: true })"), []);
  assert.deepEqual(read(".insert({ a: 1 }).select('id')"), []);
  assert.deepEqual(rules("let q = db.from('people').select('id'); q = q.limit(5); const { error } = await q; if (error) throw error;"), []);
});

test('any and @ts-ignore are found', () => {
  assert.deepEqual(rules('const a: any = 1; return a;'), ['any']);
  assert.deepEqual(rules('// @ts-ignore\nreturn 1;'), ['any']);
  assert.deepEqual(rules('const many: unknown = 1; return many;'), []);
});

test('a file past the limit is found', () => {
  assert.deepEqual(findIn(WEB, 'let a = 1;\n'.repeat(MAX_LINES)), []);
  assert.equal(findIn(WEB, 'let a = 1;\n'.repeat(MAX_LINES + 1))[0].rule, 'long-file');
});

test('"ok(rule): why" lets one through, and only with a why', () => {
  const read = "const { data, error } = await db.from('week').select('day'); if (error) throw error; return data;";
  assert.deepEqual(rules(`// ok(no-limit): one row per weekday\n${read}`), []);
  assert.deepEqual(rules(`// ok(no-limit):\n${read}`), ['no-limit']);
  assert.deepEqual(rules(`// ok(any): wrong rule\n${read}`), ['no-limit']);
});

test('old cases are allowed, one more is not, and moving code is fine', () => {
  const one = { rule: 'any', text: 'a: any', line: 1 };
  const two = { rule: 'any', text: 'b: any', line: 9 };
  assert.deepEqual(compare([one], [{ ...one, line: 40 }]), []);
  assert.deepEqual(compare([one, two], [one]), []);
  assert.deepEqual(compare([one], [one, two]), [{ rule: 'any', more: 1, cases: [two] }]);
  assert.equal(countRules([one, two]).any, 2);
});

test('tests, generated files and the examples are left out', () => {
  assert.ok(isChecked('supabase/functions/owed/index.ts'));
  assert.ok(isChecked('packages/shared/src/money.ts'));
  for (const f of ['apps/web/src/a.test.ts', 'apps/web/src/__tests__/a.ts', 'apps/web/src/test/a.ts', 'packages/shared/src/database.types.ts', 'supabase/functions/_shared/email-dist/a.ts', 'apps/web/src/demo/seed.ts', 'docs/a.md']) assert.ok(!isChecked(f), f);
});

// 1 Jan 2027, after the refund fixes: every outside call on the server has a time limit, the old
// ones too (CLAUDE.md rule 4). The ratchet alone only stopped new ones, so 22 older calls (Grow's
// saved-card charge among them) could wait for ever. Now none may exist anywhere.
test('no call to another service anywhere on the server is left without a time limit', async () => {
  const { execFileSync } = await import('node:child_process');
  const { readFileSync } = await import('node:fs');
  const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(isChecked);
  const missing = files.flatMap((f) =>
    findIn(f, readFileSync(f, 'utf8')).filter((x) => x.rule === 'no-time-limit').map((x) => `${f}:${x.line}`));
  assert.deepEqual(missing, [], 'Give each a signal: AbortSignal.timeout(ms), and say what happens when it runs out.');
});

// 2 Jan 2027, after the receipts queue fixes: the ratchet only stops new ignored errors, so older ones
// in the code that makes receipts and credit documents stayed. A failed read there could make a document
// without the buyer's number; a failed save could leave a receipt looking not made. Now none may exist
// in the document code and YPay's payment code (CLAUDE.md rule 2).
const DOCUMENT_CODE = /^supabase\/functions\/_shared\/(invoicing|payments\/ypay)\//;
test('no database answer is ignored in the code that makes receipts and credit documents', async () => {
  const { execFileSync } = await import('node:child_process');
  const { readFileSync } = await import('node:fs');
  const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter((f) => isChecked(f) && DOCUMENT_CODE.test(f));
  assert.ok(files.length > 10, 'the document code was not found');
  const ignored = files.flatMap((f) =>
    findIn(f, readFileSync(f, 'utf8')).filter((x) => x.rule === 'ignored-error').map((x) => `${f}:${x.line}`));
  assert.deepEqual(ignored, [], 'Look at `error`: a failed read is not an empty one, and a failed save is not saved.');
});
