/**
 * Owner rule (22 Dec 2026): automatic reminders go only to active people. The fix for
 * inactive pupils still getting reminders (#702) covered three senders; a sender added
 * later could forget it again. So every scheduled Edge Function (it calls
 * rejectUnlessCron) must be listed in supabase/security/automatic-senders-reviewed.json:
 * it either reaches the shared rule (personGetsReminders or personGetsAutomaticReminders) through its imports, or says why it
 * doesn't need it or keeps writing to inactive people on purpose, or waits in to_review. A new scheduled function fails here until
 * someone decides.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const ROOT = join(__dirname, '../../../..');
const FUNCTIONS = join(ROOT, 'supabase/functions');
const reviewed = JSON.parse(readFileSync(join(ROOT, 'supabase/security/automatic-senders-reviewed.json'), 'utf8')) as {
  uses_active_person_rule: string[];
  not_a_client_reminder: Record<string, string>;
  kept_for_inactive_on_purpose: Record<string, string>;
  to_review: Record<string, string>;
};

function scheduledFunctions(): string[] {
  return readdirSync(FUNCTIONS, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_') && existsSync(join(FUNCTIONS, d.name, 'index.ts')))
    .map((d) => d.name)
    .filter((n) => /\brejectUnlessCron\s*\(/.test(readFileSync(join(FUNCTIONS, n, 'index.ts'), 'utf8')))
    .sort();
}

/** Every local file a function imports, followed through relative imports. */
function reachable(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file) || !existsSync(file)) return seen;
  seen.add(file);
  const src = readFileSync(file, 'utf8');
  for (const m of src.matchAll(/(?:import|export)[^'"]*?from\s*["'](\.[^"']+)["']/g)) {
    reachable(resolve(dirname(file), m[1]), seen);
  }
  return seen;
}

function reachesRule(name: string): boolean {
  return [...reachable(join(FUNCTIONS, name, 'index.ts'))].some(
    (f) => !f.includes('/email-dist/') && /\bpersonGets(?:Automatic)?Reminders\s*\(/.test(readFileSync(f, 'utf8')),
  );
}

describe('automatic senders and the active-person rule', () => {
  const listed = [
    ...reviewed.uses_active_person_rule,
    ...Object.keys(reviewed.not_a_client_reminder),
    ...Object.keys(reviewed.kept_for_inactive_on_purpose),
    ...Object.keys(reviewed.to_review),
  ];

  it('every scheduled Edge Function is listed once', () => {
    expect(listed.filter((n, i) => listed.indexOf(n) !== i)).toEqual([]);
    expect(scheduledFunctions().filter((n) => !listed.includes(n))).toEqual([]);
    expect(listed.filter((n) => !scheduledFunctions().includes(n))).toEqual([]);
  });

  it('the ones listed as using the rule really reach it', () => {
    expect(reviewed.uses_active_person_rule.filter((n) => !reachesRule(n))).toEqual([]);
  });

  it('every exception says why', () => {
    const reasons = [
      ...Object.values(reviewed.not_a_client_reminder),
      ...Object.values(reviewed.kept_for_inactive_on_purpose),
      ...Object.values(reviewed.to_review),
    ];
    expect(reasons.filter((r) => r.trim().length < 10)).toEqual([]);
  });
});
