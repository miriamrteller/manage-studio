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
  assert.equal(problemsIn("SET lock_timeout = 0; SELECT 1;").length, 1, '0 waits for ever');
  assert.equal(problemsIn("SELECT 1; SET lock_timeout = '10s';").length, 1, 'too late');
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
    'DO $$ BEGIN -- tidy\n UPDATE people SET name = 1; END $$;',
    "DO $$ BEGIN EXECUTE 'ALTER TABLE people DROP COLUMN phone'; END $$;",
    "DO $$ BEGIN EXECUTE format('DROP TABLE %I', 'x'); END $$;",
    'WITH old AS (SELECT 1) DELETE FROM people USING old;',
    'WITH gone AS (DELETE FROM people RETURNING id) SELECT 1;',
    "INSERT INTO people (id) VALUES (1) ON CONFLICT (id) DO UPDATE SET name = 'x';",
    'ALTER TABLE people DROP phone;',
    'ALTER TABLE people ADD x text NOT NULL;',
    'ALTER TABLE people ADD COLUMN a text, DROP COLUMN phone;',
    'CREATE TABLE a (id int); DROP TABLE a, people;',
    "SELECT E'it\\'s'; DROP TABLE people;",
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
    "INSERT INTO storage.buckets (id) VALUES ('a') ON CONFLICT (id) DO UPDATE SET public = false; UPDATE feature_definitions SET a = 1;",
    'CREATE TEMP TABLE a (id int); UPDATE a SET id = 1; DROP TABLE a;',
    "INSERT INTO settings (id) VALUES (1) ON CONFLICT DO NOTHING;",
    "COMMENT ON TABLE people IS 'we never UPDATE people here; DROP TABLE people';",
    "INSERT INTO settings (note) VALUES ('please update people');",
    'CREATE POLICY p ON people FOR UPDATE USING (true); GRANT UPDATE, DELETE ON people TO authenticated;',
    'ALTER TABLE people ALTER COLUMN x DROP NOT NULL, ALTER COLUMN x DROP DEFAULT, RENAME CONSTRAINT a TO b;',
    'ALTER TABLE people ADD CONSTRAINT c CHECK (x IS NOT NULL) NOT VALID, ADD CHECK (x IS NOT NULL);',
  ]) assert.deepEqual(what(sql), [], sql);
});

test('"-- safe: why" lets one statement through, and only with a why', () => {
  assert.deepEqual(what('-- safe: nothing reads it since #12\nALTER TABLE people DROP COLUMN phone;'), []);
  assert.equal(what('-- safe:\nALTER TABLE people DROP COLUMN phone;').length, 1);
  assert.equal(what('-- safe:\n-- another line\nALTER TABLE people DROP COLUMN phone;').length, 1);
  assert.equal(what('-- this is not safe: ask\nALTER TABLE people DROP COLUMN phone;').length, 1);
  assert.equal(what('SELECT 1; -- safe: only this one\nALTER TABLE people DROP COLUMN phone;').length, 1);
  assert.deepEqual(what('ALTER TABLE people DROP COLUMN phone; -- safe: nothing reads it'), []);
  assert.equal(what('-- safe: unused\nALTER TABLE people DROP COLUMN phone;\nDROP TABLE other;').length, 1);
});
