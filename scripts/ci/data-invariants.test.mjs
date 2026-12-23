import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadInvariants, summarise, wrap } from './data-invariants.mjs';

test('every invariant is one SELECT with a comment saying what must be true', () => {
  const all = loadInvariants();
  assert.ok(all.length > 0);
  for (const inv of all) {
    assert.match(inv.name, /^\d{3}_[a-z0-9_]+$/, `${inv.name}: name it NNN_snake_case.sql`);
    assert.ok(inv.about.length > 10, `${inv.name}: start with a -- comment saying what must be true`);
    assert.match(inv.sql.replace(/^--.*$/gm, '').trim(), /^SELECT\b/i, `${inv.name}: must be a single SELECT`);
    assert.doesNotMatch(inv.sql, /;\s*\S/, `${inv.name}: one statement only`);
    assert.doesNotMatch(inv.sql, /\b(insert|update|delete|alter|drop|create|grant|truncate)\b/i, `${inv.name}: read only`);
  }
});

test('queries run read only and can only return a number', () => {
  const sql = wrap('SELECT count(*) FROM t');
  assert.match(sql, /^BEGIN READ ONLY;/);
  assert.match(sql, /SELECT \(SELECT count\(\*\) FROM t\)::bigint;/);
  assert.match(sql, /ROLLBACK;$/);
});

test('summary: broken beats could-not-check beats fine', () => {
  const ok = { name: '001_a', about: 'x', count: 0 };
  assert.equal(summarise('dev', [ok]).code, 0);
  assert.equal(summarise('dev', [ok, { name: '002_b', about: 'y', count: null, error: 'e' }]).code, 2);
  const s = summarise('dev', [ok, { name: '003_c', about: 'z', count: 4 }]);
  assert.equal(s.code, 1);
  assert.match(s.md, /4 row\(s\) break it/);
});
