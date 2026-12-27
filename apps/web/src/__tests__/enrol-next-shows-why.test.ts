/**
 * Bug (25 Dec 2026, client journey checks): on the enrolment form, Next turned grey with no
 * hint while the guest's email was being checked. A client who pressed it in that moment saw
 * nothing happen and no reason why.
 *
 * Fix: while the email check runs, Next shows it is busy (isLoading: a spinner) instead of
 * being silently disabled. Every other reason Next waits already shows its own message (the
 * age check, "you already have an account").
 *
 * Guard: on these forms, an email check never only greys Next out; it always shows as busy.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const DIR = resolve(__dirname, '../features/enrolment/components/select-student');

describe('enrolment Next shows why it waits (bug 25 Dec 2026)', () => {
  for (const [file, flag] of [['NewFamilyForm.tsx', 'guardianEmailChecking'], ['NewAdultForm.tsx', 'adultEmailChecking']]) {
    it(`${file}: the email check shows as busy, not as a silent grey button`, () => {
      const src = readFileSync(resolve(DIR, file), 'utf8');
      expect(src).toContain(`isLoading={${flag}}`);
      const disabled = src.match(/disabled=\{([^}]*)\}/g) ?? [];
      for (const d of disabled) expect(d, `${flag} must not only disable Next`).not.toContain(flag);
    });
  }
});
