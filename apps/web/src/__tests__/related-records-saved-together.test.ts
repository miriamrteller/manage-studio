/**
 * Prevention for bug 31 Dec 2026 (#1305): "Add" on Students saved the parent, the family, its
 * member and the student one after another from the browser, so leaving mid-save left half of it.
 *
 * The kind of bug: one action saves to two or more tables in separate calls from the browser.
 * Rule (.claude/rules/database.md): what must happen together happens in one database function.
 * This scan finds every browser function that writes (insert, update, upsert, delete) to more than
 * one table. KNOWN lists the ones found on 31 Dec 2026, still to move into one function each; the
 * list may only shrink. A new one fails here: save it with one database function instead.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(__dirname, '..');

/** Found 31 Dec 2026. Each is a later fix (one database function); remove it from here when done. */
const KNOWN: Record<string, string> = {
  'features/jobs/services/jobService.ts updateDetails': 'project details and its booking times',
  'features/teachers/service.ts delete': 'a teacher and the classes that name them',
  'features/enrolment/onboardingService.ts ensureGuardianPersonForParent': "a parent's own record and their sign-in",
  'features/class-cards/service.ts saveClassCardType': 'a class card and the classes it covers',
  // A signed-in parent with no family yet also comes this way, so its one function must let them
  // in as well (add_child_with_parent is for the studio's admin only).
  'features/enrolment/onboardingService.ts createMinorWithFamily': "enrolment's new family: parent, family, student, member",
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'demo' ? [] : files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

const START = /\n {2}(?:static )?async (\w+)\(|\nexport async function (\w+)\(|\nasync function (\w+)\(|\n {2}const (\w+) = async \(/g;
const WRITE = /TenantDB\.(?:insert|update|upsert|delete)\(\s*'(\w+)'|\.from\('(\w+)'\)\s*\.(?:insert|update|upsert|delete)\(/g;

/** "file name" for each browser function that writes to more than one table. */
export function writesToSeveralTables(file: string, text: string): string[] {
  const starts = [...text.matchAll(START)].map((m) => ({ at: m.index ?? 0, name: m[1] ?? m[2] ?? m[3] ?? m[4] }));
  return starts.flatMap((s, i) => {
    const body = text.slice(s.at, starts[i + 1]?.at ?? text.length);
    if (body.includes('ok(one-save)')) return [];
    const tables = new Set([...body.matchAll(WRITE)].map((m) => m[1] ?? m[2]));
    return tables.size > 1 ? [`${file} ${s.name}`] : [];
  });
}

describe('related records are saved together (prevention for bug 31 Dec 2026)', () => {
  const found = files(SRC).flatMap((f) => writesToSeveralTables(relative(SRC, f), readFileSync(f, 'utf8')));

  it('no new browser function saves to several tables one after another', () => {
    expect(found.filter((k) => !(k in KNOWN))).toEqual([]);
  });

  it('the known list only shrinks: each entry is still there until it is fixed', () => {
    expect(Object.keys(KNOWN).filter((k) => !found.includes(k))).toEqual([]);
  });

  it('catches the 31 Dec form as it was', () => {
    const before = `
  static async addChildWithParent(tenant: Tenant) {
    await TenantDB.insert('people', tenant, {});
    await TenantDB.insert('accounts', tenant, {});
    await TenantDB.insert('account_members', tenant, {});
  }
`;
    expect(writesToSeveralTables('x.ts', before)).toEqual(['x.ts addChildWithParent']);
    expect(writesToSeveralTables('x.ts', `\n  static async add() {\n    await supabase.rpc('add_child_with_parent', {});\n  }\n`)).toEqual([]);
  });
});
