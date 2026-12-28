/**
 * Prevention for the Students email column bug (28 Dec 2026, daily tester): `break-all` let a
 * squeezed table column break an email between any two letters, one letter per line. An email
 * in a list stays on one line, cut short with the full address on hover (`truncate` and `title`).
 * An address shown to be read or copied uses `break-words`, which breaks it only when it is wider
 * than the whole box. This scans every screen, not only the Students table.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'demo' ? [] : files(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });
}

// An element with break-all whose only content is an expression naming an email.
const BREAK_ALL_EMAIL = /<(\w+)[^>]*className=[^>]*\bbreak-all\b[^>]*>\s*\{[^}]*email[^}]*\}\s*<\/\1>/gi;

describe('emails never break between letters', () => {
  it('no element shows an email with break-all', () => {
    const found: string[] = [];
    for (const file of files(SRC)) {
      for (const m of readFileSync(file, 'utf8').matchAll(BREAK_ALL_EMAIL)) {
        found.push(`${relative(SRC, file)}: ${m[0].slice(0, 120)}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('the check finds the mistake it is for', () => {
    const sample = '<div className="break-all text-gray-500">{row.client_email}</div>';
    expect(sample.match(BREAK_ALL_EMAIL)).not.toBeNull();
  });
});
