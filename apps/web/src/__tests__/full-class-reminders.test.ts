/**
 * Full classes missed their reminders (bug, 27 Dec 2026): run-class-reminders picked only classes
 * with status 'active', so a class the studio marked Full got no morning reminder and no "No class"
 * notice. A full class still runs, so it is picked like any running class.
 * Run: pnpm -C apps/web test full-class-reminders
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RUNNING_CLASS_STATUSES } from '@shared/enrolmentStatuses';

const source = readFileSync(resolve(__dirname, '../../../../supabase/functions/run-class-reminders/index.ts'), 'utf8');

/** The query that picks which classes get family reminders. */
function classQuery(): string {
  const start = source.indexOf('.from("offerings")');
  expect(start).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf(';', start));
}

describe('class reminders go to every class that still runs', () => {
  it('a full class is picked, not only active ones', () => {
    expect(RUNNING_CLASS_STATUSES).toContain('full');
    expect(classQuery()).toContain('.in("status", [...RUNNING_CLASS_STATUSES])');
    expect(classQuery()).not.toMatch(/\.eq\("status", "active"\)/);
  });
});
