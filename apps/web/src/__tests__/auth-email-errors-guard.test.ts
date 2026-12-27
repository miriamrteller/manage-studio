/**
 * Prevention for the hourly email limit bug (PR #994, 25 Dec 2026). Studio sign-up and the
 * enrolment link resend showed their own generic error (or "sent") when Supabase refused to
 * send a sign-in email, so a person was told the wrong thing. The login page had the right
 * words only because it went through `@/lib/authErrors`.
 *
 * Why it wasn't caught: each screen chose its own error text, and nothing checked that a
 * screen sending an auth email used the shared rules.
 *
 * This test finds every file that sends a Supabase auth email (signInWithOtp,
 * resetPasswordForEmail, signUp, resend). Each must either show the error through
 * `@/lib/authErrors` itself, or hand the error back to its callers, all of which must.
 * Run: pnpm -C apps/web test auth-email-errors-guard
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '..');
const SKIPPED_DIRS = new Set(['node_modules', '__tests__', 'test', 'demo']);
const SENDS_AUTH_EMAIL = /\bauth\s*\.\s*(signInWithOtp|resetPasswordForEmail|signUp|resend)\s*\(/;
const USES_SHARED_RULES = /from\s+['"]@\/lib\/authErrors['"]/;

/** Helpers that return or throw the error unchanged, so their callers show it: file -> the sending export. */
const HANDS_ERROR_BACK = new Map([
  ['features/auth/lib/passwordReset.ts', 'sendPasswordReset'],
  ['features/auth/hooks/useSignup.ts', 'useSignup'],
  ['features/self-serve/selfServeSignup.ts', 'sendSelfServeConfirmation'],
  ['lib/loginEmailOtp.ts', 'sendLoginEmailOtp'],
]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return SKIPPED_DIRS.has(name) ? [] : sourceFiles(full);
    if (!/\.(ts|tsx)$/.test(name) || /\.test\.(ts|tsx)$/.test(name) || name.endsWith('.d.ts')) return [];
    return [full];
  });
}

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const files = sourceFiles(SRC).map((full) => ({
  rel: relative(SRC, full).replace(/\\/g, '/'),
  code: stripComments(readFileSync(full, 'utf8')),
}));

/** Files that import `name` from `rel`. */
function callersOf(rel: string, name: string): typeof files {
  const mod = '@/' + rel.replace(/\.(ts|tsx)$/, '');
  const pattern = new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s+['"]${mod.replace(/[/.]/g, '\\$&')}['"]`);
  return files.filter((f) => pattern.test(f.code));
}

describe('every screen that sends a sign-in or reset email explains a refusal the shared way', () => {
  const senders = files.filter((f) => SENDS_AUTH_EMAIL.test(f.code));

  it('finds the senders', () => {
    expect(senders.length).toBeGreaterThan(3);
  });

  it.each(senders.map((f) => f.rel))('%s', (rel) => {
    const file = files.find((f) => f.rel === rel)!;
    if (USES_SHARED_RULES.test(file.code)) return;
    expect(HANDS_ERROR_BACK.has(rel), `${rel} sends an auth email: show its error with @/lib/authErrors`).toBe(true);
    const callers = callersOf(rel, HANDS_ERROR_BACK.get(rel)!);
    expect(callers.length, `${rel} has no callers`).toBeGreaterThan(0);
    for (const caller of callers) {
      expect(USES_SHARED_RULES.test(caller.code), `${caller.rel} calls ${rel}: show its error with @/lib/authErrors`).toBe(true);
    }
  });
});
