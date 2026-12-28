/**
 * Separate logins for every studio (owner, 26 Dec 2026): the studio login key is written in
 * TypeScript (packages/shared/src/studioLogin.ts) and in SQL (private.studio_login_key). Both
 * must build the same key, or a login made in one place could never be found from the other.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  STUDIO_LOGIN_KEY_DOMAIN,
  STUDIO_LOGIN_KEY_HEX_LENGTH,
  isStudioLoginKey,
  REAL_EMAIL_METADATA_KEY,
  realLoginEmail,
  signupLoginKey,
  studioLoginKey,
} from '@shared/studioLogin';

const TENANT = '11111111-2222-4333-8444-555555555555';
const MIGRATIONS = join(__dirname, '../../../../supabase/migrations');

function latestSqlKeyFunction(name = 'studio_login_key'): string {
  const re = new RegExp(`FUNCTION private\\.${name}\\([\\s\\S]*?\\$\\$([\\s\\S]*?)\\$\\$`);
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
  let body = '';
  for (const f of files) {
    const sql = readFileSync(join(MIGRATIONS, f), 'utf8');
    const m = sql.match(re);
    if (m) body = m[1];
  }
  return body;
}

describe('studio login key', () => {
  it('is sha256("<studio id>:<email>"), lower case and trimmed, in the key form', async () => {
    const key = await studioLoginKey(TENANT.toUpperCase(), '  Someone@Example.COM ');
    const hex = createHash('sha256').update(`${TENANT}:someone@example.com`).digest('hex');
    expect(key).toBe(`s-${hex.slice(0, STUDIO_LOGIN_KEY_HEX_LENGTH)}@${STUDIO_LOGIN_KEY_DOMAIN}`);
    expect(isStudioLoginKey(key)).toBe(true);
    expect(isStudioLoginKey('someone@example.com')).toBe(false);
  });

  it('differs between studios for the same email', async () => {
    const other = '99999999-2222-4333-8444-555555555555';
    expect(await studioLoginKey(TENANT, 'a@example.com')).not.toBe(await studioLoginKey(other, 'a@example.com'));
  });

  it('the SQL twin builds the same key from the same parts', () => {
    const body = latestSqlKeyFunction().replace(/\s+/g, ' ');
    expect(body).toContain("'s-' || left(encode(sha256(convert_to(lower(p_tenant_id::text) || ':' || lower(btrim(p_email)), 'UTF8')), 'hex'), " + STUDIO_LOGIN_KEY_HEX_LENGTH + ')');
    expect(body).toContain(`'@${STUDIO_LOGIN_KEY_DOMAIN}'`);
  });

  it('the sign-up key is sha256("signup:<email>") in TypeScript and in SQL', async () => {
    const hex = createHash('sha256').update('signup:someone@example.com').digest('hex');
    expect(await signupLoginKey(' Someone@Example.com')).toBe(
      `s-${hex.slice(0, STUDIO_LOGIN_KEY_HEX_LENGTH)}@${STUDIO_LOGIN_KEY_DOMAIN}`,
    );
    const body = latestSqlKeyFunction('signup_login_key').replace(/\s+/g, ' ');
    expect(body).toContain("'s-' || left(encode(sha256(convert_to('signup:' || lower(btrim(p_email)), 'UTF8')), 'hex'), " + STUDIO_LOGIN_KEY_HEX_LENGTH + ')');
  });

  it('shows the real email for a key login, and the Auth email otherwise', async () => {
    const key = await studioLoginKey(TENANT, 'someone@example.com');
    expect(realLoginEmail({ email: key, user_metadata: { login_email: 'Someone@Example.com' } })).toBe('someone@example.com');
    // Supabase Auth copies the key into user_metadata.email: never shown as the real email.
    expect(realLoginEmail({ email: key, user_metadata: { email: key } })).toBe('');
    expect(realLoginEmail({ email: key, user_metadata: {} })).toBe('');
    expect(realLoginEmail({ email: 'plain@example.com' })).toBe('plain@example.com');
  });

  it('the real email is kept under the same metadata key in TypeScript and in SQL', () => {
    const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
    let handleNewUser = '';
    for (const f of files) {
      const sql = readFileSync(join(MIGRATIONS, f), 'utf8');
      const m = sql.match(/FUNCTION public\.handle_new_user\(\)[\s\S]*?\$function\$([\s\S]*?)\$function\$/);
      if (m) handleNewUser = m[1];
    }
    expect(REAL_EMAIL_METADATA_KEY).not.toBe('email');
    expect(handleNewUser).toContain(`raw_user_meta_data ->> '${REAL_EMAIL_METADATA_KEY}'`);
  });
});
