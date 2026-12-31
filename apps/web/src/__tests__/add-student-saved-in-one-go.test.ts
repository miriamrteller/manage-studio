/**
 * Bug 31 Dec 2026 (daily app tester, dev): "Add" on Students saved the parent, the family, the
 * family member and the student in four separate saves from the browser. Leaving the page part-way
 * left a parent with no student, and the student that was typed was lost. Now one database
 * function saves them together, so half is never saved.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const service = readFileSync(join(__dirname, '../features/enrolment/onboardingService.ts'), 'utf8');
const body = service.slice(service.indexOf('static async addChildWithParent('), service.indexOf('static async createAdultSolo('));
const migrations = join(__dirname, '../../../../supabase/migrations');
const sql = readdirSync(migrations)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(join(migrations, f), 'utf8'))
  .filter((text) => text.includes('FUNCTION public.add_child_with_parent('))
  .pop() ?? '';

describe('Add a student is saved in one go (bug 31 Dec 2026)', () => {
  it('the screen makes one call, never a save per table', () => {
    expect(body).toContain("supabase.rpc('add_child_with_parent'");
    expect(body).not.toMatch(/TenantDB\.insert\(/);
  });

  it('the database function saves the parent, the family, its member and the student together', () => {
    for (const table of ['people', 'accounts', 'account_members']) expect(sql).toContain(`INSERT INTO ${table} `);
    // Only the studio's own admin, and only into their own studio.
    expect(sql).toContain("'tenant_admin' = ANY(role)");
    expect(sql).toContain('get_my_tenant_id()');
    expect(sql).toContain('SECURITY INVOKER');
  });
});
