/**
 * Bug (25 Dec 2026): a new studio's "Email me a link" could stay on "Sending…" for good when
 * the sign-in request got no answer, because the Supabase client's requests had no time limit.
 * Sign-in requests now stop after AUTH_REQUEST_TIMEOUT_MS and fail like a network error.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'test-key');

const { fetchWithAuthTimeout } = await import('@/lib/supabase');

/** A fetch that never answers, except by rejecting when its signal aborts. */
const neverAnswers = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
  init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
}));

afterEach(() => {
  vi.useRealTimers();
  neverAnswers.mockClear();
});

describe('sign-in requests have a time limit', () => {
  it('stops a sign-in request that gets no answer', async () => {
    vi.useFakeTimers();
    const pending = fetchWithAuthTimeout('https://example.supabase.co/auth/v1/otp', { method: 'POST' }, 1_000, neverAnswers);
    const caught = pending.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(String(await caught)).toMatch(/timed out/i);
  });

  it('leaves database, storage and function calls without a limit', async () => {
    const answers = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response('{}'));
    await fetchWithAuthTimeout('https://example.supabase.co/functions/v1/import-clients', {}, 1, answers);
    expect(answers.mock.calls[0][1]).toEqual({});
  });

  it('still stops when the caller aborts', async () => {
    const outer = new AbortController();
    const pending = fetchWithAuthTimeout('https://example.supabase.co/auth/v1/token', { signal: outer.signal }, 60_000, neverAnswers).catch((e: unknown) => e);
    outer.abort(new Error('caller stopped'));
    expect(String(await pending)).toMatch(/caller stopped/);
  });
});
