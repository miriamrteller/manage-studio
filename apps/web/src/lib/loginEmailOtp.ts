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

/**
 * The same sign-in email (code + link), sent by our server when Cloudflare's security
 * check can't load on this network (client-sign-in "send_code"). Never makes a login;
 * limited per email and per network. Answers like signInWithOtp: { error } or no error.
 */
export async function sendLoginEmailWithoutCheck(
  email: string,
  options: LoginOtpOptions,
  emailRedirectTo: string,
): Promise<{ error: { message: string; status?: number; code?: string } | null }> {
  const { data, error } = await supabase.functions.invoke('client-sign-in', {
    body: {
      action: 'send_code',
      email,
      subdomain: options.data.subdomain ?? null,
      language: options.data.language ?? null,
      redirect_to: emailRedirectTo,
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
