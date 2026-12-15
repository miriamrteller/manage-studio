/**
 * Login "couldn't connect": friendly message (no server address) and a quiet automatic retry.
 * Run: pnpm -C apps/web test login-connection-error
 */
import { describe, it, expect, vi } from 'vitest';
import { isNetworkError, retryOnNetworkError } from '@/lib/networkError';
import { classifyAuthError, resolveAuthErrorMessage, resolveCaughtAuthError } from '@/lib/authErrors';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';

const t = (key: string) => key;

describe('isNetworkError', () => {
  it.each([
    'Failed to fetch (abcdefghijklmnop.supabase.co)',
    'Failed to fetch',
    'NetworkError when attempting to fetch resource.',
    'Load failed',
    'Network request failed',
  ])('recognises %s', (message) => {
    expect(isNetworkError(new TypeError(message))).toBe(true);
  });

  it('recognises supabase-js connection failures (status 0)', () => {
    expect(isNetworkError({ name: 'AuthRetryableFetchError', status: 0, message: 'x' })).toBe(true);
  });

  it('does not treat a server answer (5xx) or a wrong password as a connection failure', () => {
    expect(isNetworkError({ name: 'AuthRetryableFetchError', status: 503, message: 'Service Unavailable' })).toBe(false);
    expect(isNetworkError({ name: 'AuthApiError', status: 400, message: 'Invalid login credentials' })).toBe(false);
    expect(isNetworkError(null)).toBe(false);
  });
});

describe('login error wording', () => {
  it('shows the friendly message, never the server address', () => {
    const raw = 'Failed to fetch (abcdefghijklmnop.supabase.co)';
    expect(classifyAuthError(raw)).toBe('network');
    expect(resolveAuthErrorMessage(raw, t)).toBe('errors.connection_failed');
    expect(resolveCaughtAuthError(new TypeError(raw), t)).toBe('errors.connection_failed');
  });

  it('never shows the raw text of an unexpected thrown error', () => {
    expect(resolveCaughtAuthError(new Error('Cannot read properties of undefined'), t)).toBe('errors.login_failed');
    expect(resolveCaughtAuthError('boom', t, 'pages.login.invalid_code')).toBe('pages.login.invalid_code');
  });

  it('has the message in English and Hebrew', () => {
    expect(en.errors.connection_failed).toBe("Couldn't connect. Check your internet and try again.");
    expect(he.errors.connection_failed).toMatch(/אינטרנט/);
  });
});

describe('retryOnNetworkError', () => {
  const offline = { data: null, error: { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' } };
  const ok = { data: { user: {} }, error: null };

  it('tries again after a connection failure and returns the success', async () => {
    const call = vi.fn().mockResolvedValueOnce(offline).mockResolvedValueOnce(ok);
    await expect(retryOnNetworkError(call, [0, 0])).resolves.toBe(ok);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('gives up after the set number of retries and returns the last error', async () => {
    const call = vi.fn().mockResolvedValue(offline);
    await expect(retryOnNetworkError(call, [0, 0])).resolves.toBe(offline);
    expect(call).toHaveBeenCalledTimes(3);
  });

  it('never retries an answer from the server (wrong password, rate limit)', async () => {
    const wrong = { data: null, error: { name: 'AuthApiError', status: 400, message: 'Invalid login credentials' } };
    const call = vi.fn().mockResolvedValue(wrong);
    await expect(retryOnNetworkError(call, [0, 0])).resolves.toBe(wrong);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('retries a thrown connection failure too', async () => {
    const call = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(ok);
    await expect(retryOnNetworkError(call, [0])).resolves.toBe(ok);
  });
});
