/**
 * Bug (25 Dec 2026): when the site's hourly cap on sign-in emails was reached, a new studio saw
 * "We couldn't send the email. Please try again.", and the login page offered a 60-second
 * countdown that would only fail again. The cap is per hour, for every sign-in link, sign-up
 * and password reset together (https://supabase.com/docs/guides/auth/rate-limits), so every
 * screen now says so, politely, from one place (lib/authErrors.ts).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { classifyAuthError, resolveAuthErrorMessage, resolveCaughtAuthError } from '@/lib/authErrors';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';

const t = (key: string) => key;

describe('the hourly email cap', () => {
  it('is told apart from the 60-second wait for one address', () => {
    expect(classifyAuthError('email rate limit exceeded')).toBe('email_limit');
    expect(classifyAuthError('For security purposes, you can only request this after 42 seconds.')).toBe('rate_limited');
  });

  it('gets its own message, wherever the error comes from', () => {
    expect(resolveAuthErrorMessage('email rate limit exceeded', t)).toBe('errors.email_limit');
    expect(resolveCaughtAuthError(new Error('email rate limit exceeded'), t, 'self_serve.error_send')).toBe('errors.email_limit');
  });

  it('says it can take up to an hour, in English and Hebrew', () => {
    expect(en.errors.email_limit).toMatch(/up to an hour/);
    expect(he.errors.email_limit).toMatch(/עד שעה/);
  });

  it('is used by studio sign-up and the enrolment link resend', () => {
    const src = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8');
    expect(src('pages/CreateStudioPage.tsx')).not.toMatch(/catch \{\s*setError\(t\('self_serve\.error_send'\)\)/);
    expect(src('pages/EnrolCompletePage.tsx')).toMatch(/'email_limit'/);
  });
});
