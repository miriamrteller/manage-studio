/**
 * Prevention for the 24 Dec 2026 fixture bug: test data used surnames copied from a studio's
 * real clients and payments, in a public repository. People's names in test fixtures may only
 * use words from one agreed made-up list (scripts/ci/made-up-names.json), checked once against
 * live data when they were added. To use a new name, add it to that list after checking that
 * no live client or payment has it. Never put a real person's name in the list or here.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(__dirname, '../../../..');
const LIST = JSON.parse(readFileSync(join(ROOT, 'scripts/ci/made-up-names.json'), 'utf8')) as {
  names: string[];
  placeholders: string[];
};
const ALLOWED = new Set([...LIST.names, ...LIST.placeholders].map((w) => w.toLowerCase()));

const SCAN = ['apps/web/src', 'supabase/functions', 'supabase/tests', 'packages'];
// The demo studio's data is product content (see apps/web/src/demo), not test fixtures.
const SKIP_DIR = new Set(['node_modules', 'dist', 'email-dist', '.turbo', 'demo']);

/** Fields that hold a person's name. */
const PERSON_KEYS =
  'payer_name|client_name|full_name|first_name|last_name|student_name|parent_name|emergency_contact_name|person_name|buyer_name|customer_name';
const TS_PERSON = new RegExp(`\\b(?:${PERSON_KEYS})\\s*:\\s*(['"])([^'"\\n]+)\\1`, 'g');
/** `name:` on a line that also has an email is a person. */
const TS_NAME_WITH_EMAIL = /\bname\s*:\s*(['"])([^'"\n]+)\1(?=.*\bemail\s*:)/g;
/** jsonb_build_object('name', '…') / ('payer_name', '…') in SQL tests. */
const SQL_PERSON = new RegExp(`'(?:name|${PERSON_KEYS})',\\s*'([^'\\n]+)'`, 'g');

function isTestFile(path: string): boolean {
  return /(\.test\.[cm]?[tj]sx?|_test\.ts|[/\\]__tests__[/\\].+\.[tj]sx?|_test\.sql)$/.test(path);
}

function walk(dir: string, out: string[]): string[] {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIR.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (isTestFile(full)) out.push(full);
  }
  return out;
}

/** Words of a fixture name that need checking: letters only, no emails or ids. */
export function nameWords(value: string): string[] {
  if (value.includes('@') || value.includes('{{')) return [];
  return value
    .split(/[\s\-.,()/]+/)
    .map((w) => w.replace(/^['"]|['"]$/g, ''))
    .filter((w) => /^\p{Lu}[\p{L}']+$/u.test(w));
}

function fixtureNames(src: string, sql: boolean): string[] {
  const values: string[] = [];
  if (sql) for (const m of src.matchAll(SQL_PERSON)) values.push(m[1]);
  else {
    for (const m of src.matchAll(TS_PERSON)) values.push(m[2]);
    for (const line of src.split('\n')) for (const m of line.matchAll(TS_NAME_WITH_EMAIL)) values.push(m[2]);
  }
  return values;
}

describe('test fixtures use only made-up names', () => {
  it('reads names out of fixtures', () => {
    expect(nameWords('Sam Marlow-Alder')).toEqual(['Sam', 'Marlow', 'Alder']);
    expect(nameWords('nobody@example.test')).toEqual([]);
    expect(fixtureNames("{ name: 'Sam Marlow', email: 'a@example.test' }", false)).toEqual(['Sam Marlow']);
    expect(fixtureNames("{ name: 'Ballet' }", false)).toEqual([]);
    expect(fixtureNames("jsonb_build_object('payer_name', 'Sam Marlow')", true)).toEqual(['Sam Marlow']);
  });

  it('every person name in a test fixture comes from scripts/ci/made-up-names.json', () => {
    const offenders: string[] = [];
    for (const dir of SCAN) {
      for (const file of walk(join(ROOT, dir), [])) {
        const src = readFileSync(file, 'utf8');
        for (const value of fixtureNames(src, file.endsWith('.sql'))) {
          for (const word of nameWords(value)) {
            if (!ALLOWED.has(word.toLowerCase())) offenders.push(`${relative(ROOT, file)}: ${word}`);
          }
        }
      }
    }
    expect(offenders, 'Use a name from scripts/ci/made-up-names.json (add one only after checking no live client has it)').toEqual([]);
  });
});
