/**
 * Bug (23 Dec 2026): the studio's "Send form link" made a link that ran out at the form
 * deadline. Sent after the deadline (before the 6-hourly job had kept the paid place), the link
 * was already expired when the parent opened it, and the email asked them to sign by a past date.
 * Every form link the studio sends must work for at least the next 7 days once the deadline
 * has passed, and never show a past date.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SRC = readFileSync(
  resolve(__dirname, '../../../../supabase/functions/send-admin-waiver-link/index.ts'),
  'utf8',
);

describe('a form link sent after the deadline still works', () => {
  it('the link expiry falls back to 7 days from now when the deadline has passed', () => {
    expect(SRC).toMatch(/const expireAt = deadlineSec > nowSec \? deadlineSec : nowSec \+ 7 \* 24 \* 3600;/);
  });
  it('the email never asks to sign by a date that has passed', () => {
    expect(SRC).toMatch(/deadlineDate: deadlineSec > nowSec \? \(waiverDeadline \?\? undefined\) : new Date\(expireAt \* 1000\)\.toISOString\(\)/);
  });
});
