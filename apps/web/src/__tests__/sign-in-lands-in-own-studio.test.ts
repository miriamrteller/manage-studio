import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Prevention for the 24 Dec 2026 sign-in loop (#926): a login belongs to one studio, and the
 * "go to your own studio" rule was written into the password/code sign-in only. The emailed
 * link signed people in and then sent them back to this studio's sign-in page, again and again.
 *
 * The whole kind: every place that signs a person in and then lands them on a studio page must
 * apply the one rule, goToOwnStudioIfElsewhere (lib/ownStudio.ts). A new sign-in place fails
 * here until it does, or until it is listed below with the reason it can't land on the wrong
 * studio.
 */
const SRC = resolve(__dirname, '..');
const SIGN_IN_CALLS = /\b(establishSessionFromAuthCallback|openSignInLink|verifyLoginEmailOtp|signInWithPassword)\(/;

/** Files that use a sign-in call but never land a person on another studio's pages. */
const NOT_A_LANDING: Record<string, string> = {
  'lib/authCallback.ts': 'the primitive itself; its callers are checked',
  'lib/loginEmailOtp.ts': 'the primitive itself; useLogin is checked',
  'features/auth/lib/clientSignIn.ts': 'the primitive itself; SignInLinkPage is checked',
  'features/auth/lib/setLoginPassword.ts': 're-checks the current password of someone already signed in here',
  'pages/auth/SessionHandoffPage.tsx': 'the destination of the handoff: the own studio, chosen by the rule',
  'pages/CreateStudioPage.tsx': 'the platform address, opening the studio just made for this login',
  'demo/fakeSupabase.ts': 'the demo stand-in for Supabase',
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === '__tests__' ? [] : files(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

describe('every sign-in lands in the person’s own studio', () => {
  const signInFiles = files(SRC)
    .map((f) => relative(SRC, f).split('\\').join('/'))
    .filter((f) => SIGN_IN_CALLS.test(readFileSync(join(SRC, f), 'utf8')));

  it('finds the sign-in places (the scan works)', () => {
    expect(signInFiles).toContain('pages/AuthCallbackPage.tsx');
    expect(signInFiles).toContain('hooks/useLogin.ts');
  });

  it.each(signInFiles.filter((f) => !(f in NOT_A_LANDING)))('%s applies the own-studio rule', (file) => {
    expect(readFileSync(join(SRC, file), 'utf8')).toMatch(/\bgoToOwnStudioIfElsewhere\(/);
  });

  it('lists no file that no longer signs anyone in', () => {
    for (const file of Object.keys(NOT_A_LANDING)) expect(signInFiles).toContain(file);
  });
});
