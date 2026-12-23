/**
 * Bug (23 Dec 2026): a parent wrote "it says my name instead of Tamar". The automatic form
 * reminders already name the child ("Tamar's Kita 3-5"); the studio's "Send form link" email
 * did not. Every sender of the form email must name the child when a parent gets it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const FUNCTIONS = resolve(__dirname, '../../../../supabase/functions');

describe('every form email names the child when a parent gets it', () => {
  it('each function that sends WAIVER_REMINDER uses classForChild', () => {
    // Job contracts go to the client themself, never to a parent for a child.
    const NOT_FOR_CHILDREN = new Set(['send-job-contract-link']);
    const senders = readdirSync(FUNCTIONS).filter((dir) => {
      if (NOT_FOR_CHILDREN.has(dir)) return false;
      const index = resolve(FUNCTIONS, dir, 'index.ts');
      return existsSync(index) && readFileSync(index, 'utf8').includes('EMAIL_TEMPLATE_NAMES.WAIVER_REMINDER');
    });
    expect(senders.length).toBeGreaterThanOrEqual(2);
    for (const dir of senders) {
      expect(readFileSync(resolve(FUNCTIONS, dir, 'index.ts'), 'utf8'), dir).toContain('classForChild(');
    }
  });
});
