import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';

// Enforce environment variables at initialization
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Missing Supabase configuration. Ensure VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY are set in .env.local'
  );
}

/** How long a sign-in request (send a link, sign in, refresh) may take before we give up on it. */
export const AUTH_REQUEST_TIMEOUT_MS = 30_000;

/**
 * fetch for the Supabase client: a sign-in request (/auth/v1/…) that gets no answer is stopped
 * after AUTH_REQUEST_TIMEOUT_MS and fails like a network error, so no button is left on
 * "Sending…" for good (25 Dec 2026: a new studio's "Email me a link" waited with no end).
 * Database, storage and function calls are left as they are: some, such as imports, take long.
 * Plain AbortController and setTimeout, so older phones without AbortSignal.timeout/any work too.
 */
export function fetchWithAuthTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  ms: number = AUTH_REQUEST_TIMEOUT_MS,
  baseFetch: typeof fetch = fetch,
): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!url.includes('/auth/v1/')) return baseFetch(input, init);
  const controller = new AbortController();
  const outer = init.signal;
  if (outer?.aborted) controller.abort(outer.reason);
  else outer?.addEventListener('abort', () => controller.abort(outer.reason), { once: true });
  const timer = setTimeout(() => controller.abort(new DOMException('Sign-in request timed out', 'TimeoutError')), ms);
  return baseFetch(input, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer));
}

/**
 * Supabase client with auto-refresh middleware
 * - Handles session persistence
 * - Auto-refreshes tokens before expiry
 * - No hardcoded secrets in code (all from env vars)
 */
export const supabase: SupabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    flowType: 'pkce',
    persistSession: true,
    autoRefreshToken: true,
    // Handled explicitly on /auth/callback to avoid racing PKCE code exchange.
    detectSessionInUrl: false,
  },
  global: { fetch: (input, init) => fetchWithAuthTimeout(input, init) },
});

/**
 * Type-safe session getter
 * Returns null if no session, never throws
 */
export async function getSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    console.warn('Failed to get session:', error.message);
    return null;
  }
  return data.session;
}

/**
 * Type-safe auth user getter
 * Extracted from session, used for queries
 */
export async function getAuthUser() {
  const session = await getSession();
  return session?.user || null;
}
