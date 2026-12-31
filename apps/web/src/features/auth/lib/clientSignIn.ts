import { supabase } from '@/lib/supabase';
import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import { buildAuthCallbackRedirect } from '@/lib/authRedirect';
import { AFTER_SIGN_REFRESH_TOKEN, forgetAfterSignAccess, rememberAfterSignAccess } from './afterSignSession';

/**
 * Booked clients sign in without a password (client-sign-in Edge Function).
 * - openSignInLink: the "Go to my page" button in a booking email (valid 3 days).
 * - prepareClientLogin: before the login page sends the sign-in email, makes the login
 *   of a booked client who has none yet. Never fails the sign-in: errors are ignored.
 */

/** The token from the link's fragment (#t=…), or null. */
export function signInTokenFromHash(hash: string): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const t = params.get('t')?.trim() ?? '';
  return /^[A-Za-z0-9_-]{32,128}$/.test(t) ? t : null;
}

export async function openSignInLink(token: string): Promise<void> {
  const { data, error } = await supabase.functions.invoke('client-sign-in', {
    body: { action: 'open', token },
  });
  const body = await parseFunctionInvokeBody(data, error);
  const afterSign = body?.after_sign === true;
  if (
    error || body?.ok !== true || typeof body.access_token !== 'string' ||
    (afterSign ? body.refresh_token !== null : typeof body.refresh_token !== 'string')
  ) {
    throw new Error('sign_in_link_failed');
  }
  // The after-sign sign-in has no renewal key: it ends with its access token (afterSignSession.ts).
  const { error: sessionError } = await supabase.auth.setSession({
    access_token: body.access_token,
    refresh_token: afterSign ? AFTER_SIGN_REFRESH_TOKEN : (body.refresh_token as string),
  });
  if (sessionError) throw new Error('sign_in_link_failed');
  if (afterSign) rememberAfterSignAccess(body.access_token);
  else forgetAfterSignAccess();
}

/**
 * app.<root>, separate logins (28 Dec 2026): asks the server to email each studio-key login of
 * `email` a sign-in link that opens its own studio. Fire and forget: the answer is always the
 * same and the page never waits for it, so nothing shows whether the email is known.
 */
export function askForOwnStudioLink(email: string): void {
  void supabase.functions
    .invoke('client-sign-in', { body: { action: 'own_studio_link', email, redirect_to: buildAuthCallbackRedirect('magic_link') } })
    .catch(() => undefined);
}

/**
 * Waits at most `timeoutMs`, so a slow answer never holds up the sign-in email. Returns the
 * Auth email this studio's sign-in uses for `email` (separate logins per studio), or null when
 * the answer didn't come in time.
 */
export async function prepareClientLogin(
  subdomain: string,
  email: string,
  { makeLogin = true, timeoutMs = 4000 }: { makeLogin?: boolean; timeoutMs?: number } = {},
): Promise<string | null> {
  // make_login: false (password, forgot password) asks only for the studio's rule and never
  // makes a booked client's login, so those ways change nothing on the server.
  const body = makeLogin ? { action: 'prepare', subdomain, email } : { action: 'prepare', subdomain, email, make_login: false };
  try {
    const answer = await Promise.race([
      supabase.functions.invoke('client-sign-in', { body }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
    const authEmail = (answer as { data?: { authEmail?: unknown } } | null)?.data?.authEmail;
    return typeof authEmail === 'string' && authEmail.includes('@') ? authEmail : null;
  } catch {
    // Ignored: the sign-in email is sent either way.
    return null;
  }
}
