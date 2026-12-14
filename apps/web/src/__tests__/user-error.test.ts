/**
 * friendlyError: every error box shows plain words, never developer text.
 * Run: pnpm -C apps/web test user-error
 */
import { describe, it, expect } from 'vitest';
import { friendlyError, looksTechnical } from '@/lib/userError';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';

const t = (key: string) => key;

describe('friendlyError', () => {
  it.each([
    ['Failed to fetch (abcdefghijklmnop.supabase.co)', 'errors.connection_failed'],
    ['PersonService.list failed after 3 retries: Failed to fetch', 'errors.connection_failed'],
    ['JWT expired', 'errors.signed_out'],
    ['new row violates row-level security policy for table "people"', 'errors.forbidden'],
    ['permission denied for function record_payment', 'errors.forbidden'],
    ['duplicate key value violates unique constraint "people_email_key"', 'errors.duplicate'],
    ['update or delete on table "levels" violates foreign key constraint', 'errors.in_use'],
    ['Too many requests', 'errors.rate_limited_generic'],
    ['upstream request timeout', 'errors.server_busy'],
  ])('%s -> %s', (raw, key) => {
    expect(friendlyError(new Error(raw), t)).toBe(key);
  });

  it('uses the screen’s own fallback for developer text', () => {
    for (const raw of [
      'Edge Function returned a non-2xx status code',
      "Cannot read properties of undefined (reading 'id')",
      'slug_taken',
      'MOCK_PAYMENT_DECLINED',
      'column people.foo does not exist',
      'TestService.list failed after 3 retries: something odd',
      '',
    ]) {
      expect(friendlyError(new Error(raw), t, 'pages.jobs.error_generic')).toBe('pages.jobs.error_generic');
    }
    expect(friendlyError(undefined, t)).toBe('errors.unexpected');
    expect(friendlyError({ weird: true }, t)).toBe('errors.unexpected');
  });

  it('keeps messages written for people, in either language', () => {
    expect(friendlyError(new Error('This class is full.'), t)).toBe('This class is full.');
    expect(friendlyError(new Error('השיעור מלא.'), t)).toBe('השיעור מלא.');
    expect(friendlyError('A client with this email already exists.', t)).toBe('A client with this email already exists.');
  });

  it('spots developer text', () => {
    expect(looksTechnical('https://x.supabase.co/rest/v1')).toBe(true);
    expect(looksTechnical('{"code":"42501"}')).toBe(true);
    expect(looksTechnical('Please choose a date.')).toBe(false);
  });

  it('has every message it can show in English and Hebrew', () => {
    const keys = ['connection_failed', 'signed_out', 'forbidden', 'duplicate', 'in_use', 'rate_limited_generic', 'server_busy', 'unexpected', 'generic'];
    for (const key of keys) {
      expect((en.errors as unknown as Record<string, string>)[key], key).toBeTruthy();
      expect((he.errors as unknown as Record<string, string>)[key], key).toBeTruthy();
    }
  });
});
