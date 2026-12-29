import { test } from 'node:test';
import assert from 'node:assert/strict';
import { problemsIn, statements } from './migration-safety.mjs';

const T = "SET lock_timeout = '10s';\n";
const what = (sql) => problemsIn(T + sql).map((p) => p.what);

test('statements are split outside quotes, functions and comments', () => {
  const s = statements("-- why; not a statement\nSELECT ';' AS a;\nCREATE FUNCTION f() RETURNS int LANGUAGE sql AS $$ SELECT 1; $$;\n/* ; */ SELECT 2");
  assert.deepEqual(s.map((x) => x.line), [2, 3, 4]);
  assert.match(s[0].comments, /why/);
});

test('a waiting limit is needed', () => {
  assert.equal(problemsIn('CREATE TABLE a (id int);').length, 1);
  assert.deepEqual(what('CREATE TABLE a (id int);'), []);
  assert.deepEqual(problemsIn("-- SET lock_timeout = '10s';\nSELECT 1;").length, 1, 'a comment is not a limit');
});

test('what breaks the live app is found', () => {
  for (const sql of [
    'ALTER TABLE people DROP COLUMN phone;',
    'ALTER TABLE people RENAME COLUMN phone TO mobile;',
    'ALTER TABLE people RENAME TO clients;',
    'ALTER TABLE public.people ALTER COLUMN phone TYPE int USING 1;',
    'ALTER TABLE people ALTER COLUMN phone SET NOT NULL;',
    'ALTER TABLE people ADD COLUMN IF NOT EXISTS x text NOT NULL;',
    'DROP TABLE IF EXISTS people;',
    'DROP FUNCTION IF EXISTS get_people(uuid);',
    "UPDATE people SET name = 'x';",
    'DELETE FROM people;',
    'TRUNCATE people;',
    'DO $$ BEGIN IF true THEN UPDATE people SET name = 1; END IF; END $$;',
  ]) assert.equal(what(sql).length, 1, sql);
});

test('ordinary additions are fine', () => {
  for (const sql of [
    'ALTER TABLE people ADD COLUMN IF NOT EXISTS x text;',
    "ALTER TABLE people ADD COLUMN x text NOT NULL DEFAULT '';",
    'ALTER TABLE people ADD COLUMN x text CHECK (x IS NOT NULL OR true);',
    'CREATE TABLE a (id int); ALTER TABLE a ALTER COLUMN id SET NOT NULL; INSERT INTO a VALUES (1); UPDATE a SET id = 2;',
    'DROP FUNCTION IF EXISTS f(int); CREATE FUNCTION f(a int, b int) RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;',
    'CREATE OR REPLACE FUNCTION g() RETURNS void LANGUAGE plpgsql AS $$ BEGIN UPDATE people SET a = 1; DELETE FROM people; END $$;',
    'ALTER TABLE people DROP CONSTRAINT IF EXISTS a; DROP POLICY IF EXISTS "x" ON people; DROP TRIGGER IF EXISTS t ON people;',
    'CREATE TRIGGER t AFTER UPDATE ON people FOR EACH ROW EXECUTE FUNCTION g();',
  ]) assert.deepEqual(what(sql), [], sql);
});

test('"-- safe: why" lets one statement through, and only with a why', () => {
  assert.deepEqual(what('-- safe: nothing reads it since #12\nALTER TABLE people DROP COLUMN phone;'), []);
  assert.equal(what('-- safe:\nALTER TABLE people DROP COLUMN phone;').length, 1);
  assert.equal(what('-- safe: unused\nALTER TABLE people DROP COLUMN phone;\nDROP TABLE other;').length, 1);
});
