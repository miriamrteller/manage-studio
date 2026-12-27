import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Prevention for the 26 Dec 2026 bug (PR 1026): a studio's sign-in page sent another studio's
 * sign-in email. Why it wasn't caught: the server picked the studio from the login alone and
 * never compared it with the studio that asked. Studios are entirely separate, so the whole
 * kind is "the server acts on a login without checking it is this studio's":
 *
 * 1. A server-made session (admin.generateLink) comes only from sessionForStudioLogin, which
 *    refuses any login that isn't the given studio's.
 * 2. The auth email hook checks the asking page's studio (isOtherStudioSignIn) and the sign-up
 *    page (isSignupWithStudioLogin) before it composes any sign-in email.
 */
const FUNCTIONS = resolve(__dirname, '../../../../supabase/functions');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === 'email-dist' || name === 'node_modules' ? [] : files(full);
    return name.endsWith('.ts') && !name.endsWith('.test.ts') ? [full] : [];
  });
}

describe('server sessions and sign-in emails stay inside their studio', () => {
  it('only sessionForStudioLogin makes a session on the server', () => {
    const makers = files(FUNCTIONS)
      .filter((f) => /\badmin\.generateLink\(/.test(readFileSync(f, 'utf8')))
      .map((f) => relative(FUNCTIONS, f).split('\\').join('/'));
    expect(makers).toEqual(['_shared/client-login.ts']);
    const source = readFileSync(join(FUNCTIONS, '_shared/client-login.ts'), 'utf8');
    expect(source.match(/admin\.generateLink\(/g)).toHaveLength(1);
    const fn = source.slice(source.indexOf('export async function sessionForStudioLogin'));
    expect(fn.indexOf('tenant_id !== params.tenantId')).toBeGreaterThan(-1);
    expect(fn.indexOf('tenant_id !== params.tenantId')).toBeLessThan(fn.indexOf('admin.generateLink('));
  });

  it('the auth email hook checks the asking page before it composes a sign-in email', () => {
    const hook = readFileSync(join(FUNCTIONS, 'send-auth-email/index.ts'), 'utf8');
    const compose = hook.indexOf('composeAuthEmail({');
    expect(compose).toBeGreaterThan(-1);
    for (const check of ['isSignupWithStudioLogin(', 'isOtherStudioSignIn(']) {
      const at = hook.indexOf(check);
      expect(at, check).toBeGreaterThan(-1);
      expect(at, `${check} comes before composeAuthEmail`).toBeLessThan(compose);
    }
  });
});
