/**
 * Bug (28 Dec 2026, daily tester): on a desktop, the Students table's email column wrapped one
 * letter per line. Studios without "Get new features early" still had `break-all` there, which
 * lets a squeezed column break an email between any two letters. An email stays on one line,
 * cut short with the full address on hover, whatever look the studio has.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const columns = readFileSync(
  resolve(__dirname, '../features/students/components/students-list/useStudentsListColumns.tsx'),
  'utf8',
);

describe('Students table email', () => {
  it('never breaks between letters', () => {
    expect(columns).not.toContain('break-all');
  });

  it('stays on one line, with the full address on hover', () => {
    const emailSpans = columns.match(/<span[^>]*title=\{email\}[^>]*>/g) ?? [];
    expect(emailSpans.length).toBe(2);
    for (const span of emailSpans) expect(span).toContain('truncate');
  });
});
