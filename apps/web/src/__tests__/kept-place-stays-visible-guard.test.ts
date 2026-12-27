/**
 * Prevention for #767: a paid place kept past its form deadline must keep showing that the form
 * is owed. Any code that turns a 'pending_waiver' place 'active' without a signature must set
 * form_missing_since in the same update. (The data side is checked nightly by
 * supabase/invariants/002 and 003.)
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const FUNCTIONS = resolve(__dirname, '../../../../supabase/functions');

describe('keeping a place never hides a missing form', () => {
  it('every update that keeps an unsigned place active also sets form_missing_since', () => {
    const offenders: string[] = [];
    for (const dir of readdirSync(FUNCTIONS)) {
      const index = resolve(FUNCTIONS, dir, 'index.ts');
      if (!existsSync(index)) continue;
      const src = readFileSync(index, 'utf8');
      // The kept-place path is the one that clears the deadline while making the place active.
      for (const m of src.matchAll(/\.update\(\{[^}]*status:\s*"active"[^}]*waiver_deadline:\s*null[^}]*\}\)/g)) {
        if (!m[0].includes('form_missing_since')) offenders.push(dir);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('the kept-place path exists (so the guard is really looking at it)', () => {
    const src = readFileSync(resolve(FUNCTIONS, 'send-waiver-reminder/index.ts'), 'utf8');
    expect(src).toMatch(/status:\s*"active",\s*waiver_deadline:\s*null,\s*form_missing_since/);
  });
});
