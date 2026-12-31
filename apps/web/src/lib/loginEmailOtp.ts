import { supabase } from '@/lib/supabase';
import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import type { LoginOtpOptions } from '@/lib/loginOtpOptions';

/** Send a login email OTP (6-digit code). Includes emailRedirectTo so any link in the email lands on /auth/callback. */
export async function sendLoginEmailOtp(
  email: string,
  options: LoginOtpOptions,
  emailRedirectTo: string,
  /** Turnstile token, required once Supabase CAPTCHA is on. */
  captchaToken?: string,
) {
  return supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: options.shouldCreateUser,
      emailRedirectTo,
      data: options.data,
      ...(captchaToken ? { captchaToken } : {}),
    },
  });
}

/** Verify a login email OTP and establish a session. */
export async function verifyLoginEmailOtp(email: string, token: string) {
  return supabase.auth.verifyOtp({
    email,
    token,
    type: 'email',
  });
}

/** What a sign-in or sign-up email is for (client-sign-in "send_code"). */
export type AuthEmailKind = 'sign_in' | 'client' | 'studio';

export interface AuthEmailWithoutCheck {
  kind: AuthEmailKind;
  email: string;
  redirectTo: string;
  subdomain?: string | null;
  language?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  /** The Auth email the page chose (lib/studioAuthEmail.ts), when it is a login key. */
  authEmail?: string | null;
  /** Self-serve sign-up: the ?from= tag, kept on the account through the email link. */
  signupFrom?: string | null;
}

/**
 * The same sign-in or sign-up email, sent by our server when Cloudflare's security check
 * can't load on this network (client-sign-in "send_code"). Limited per email and per
 * network. Answers like signInWithOtp: { error } or no error.
 */
export async function sendAuthEmailWithoutCheck(
  input: AuthEmailWithoutCheck,
): Promise<{ error: { message: string; status?: number; code?: string } | null }> {
  const { data, error } = await supabase.functions.invoke('client-sign-in', {
    body: {
      action: 'send_code',
      kind: input.kind,
      email: input.email,
      subdomain: input.subdomain ?? null,
      language: input.language ?? null,
      first_name: input.firstName ?? null,
      last_name: input.lastName ?? null,
      redirect_to: input.redirectTo,
      auth_email: input.authEmail && input.authEmail !== input.email ? input.authEmail : null,
      signup_from: input.signupFrom ?? null,
    },
  });
  const body = await parseFunctionInvokeBody(data, error);
  if (body?.ok === true) return { error: null };
  if (body?.code === 'rate_limited') {
    return { error: { message: 'Email rate limit exceeded', status: 429, code: 'over_email_send_rate_limit' } };
  }
  const message = typeof body?.message === 'string' ? body.message : error?.message ?? 'send_failed';
  return { error: { message, status: typeof body?.status === 'number' ? body.status : undefined } };
}

/** Sign-in email (code + link) without the check; never makes a login. */
export function sendLoginEmailWithoutCheck(email: string, options: LoginOtpOptions, emailRedirectTo: string, authEmail?: string) {
  return sendAuthEmailWithoutCheck({
    kind: 'sign_in',
    email,
    authEmail: authEmail ?? null,
    redirectTo: emailRedirectTo,
    subdomain: options.data.subdomain ?? null,
    language: options.data.language ?? null,
  });
}
