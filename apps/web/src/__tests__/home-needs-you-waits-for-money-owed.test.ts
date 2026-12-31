/**
 * Bug 30 Dec 2026 (daily app tester, dev): Home said "Nothing needs you right now" for a second or
 * two while the studio was owed ₪400, until Owed to you had loaded. Every list Home's "Needs you"
 * reads must have loaded before it says there is nothing.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const text = readFileSync(join(__dirname, '../features/admin-dashboard/components/NeedsYouList.tsx'), 'utf8');

describe('Home "Needs you" waits for money owed (bug 30 Dec 2026)', () => {
  it('stays on Loading until every list it reads has loaded', () => {
    const gate = text.match(/if \(\s*(leadsLoading[\s\S]*?)\)\s*\{\s*return null;/)?.[1] ?? '';
    expect(gate).toContain('owedLoading');
    // Every list read with useX(...) whose loading flag is taken is part of the gate.
    const flags = [...text.matchAll(/isLoading: (\w+)\s*\}\s*=\s*use\w+\(/g)].map((m) => m[1]);
    expect(flags.length).toBeGreaterThan(3);
    for (const flag of flags) expect(gate).toContain(flag);
  });
});
