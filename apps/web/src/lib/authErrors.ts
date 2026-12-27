/**
 * Maps Supabase Auth error messages to user-facing i18n keys.
 * Used by login, signup, and auth callback flows.
 */

import { isNetworkError } from './networkError';
import { friendlyError } from './userError';

export type AuthErrorCategory =
  | 'network'
  | 'user_not_found'
  | 'email_delivery_failed'
  | 'rate_limited'
  | 'email_limit'
  | 'expired_link'
  | 'invalid_code'
  | 'redirect_mismatch'
  | 'invalid_callback'
  | 'session_exchange_failed'
  | 'generic';

const USER_NOT_FOUND_PATTERNS = [
  'user not found',
  'signups not allowed',
  'database error saving new user',
];

const EMAIL_DELIVERY_PATTERNS = [
  'error sending magic link email',
  'error sending confirmation email',
  'error sending email',
  'email provider',
  'smtp',
  'mailer',
  'failed to send',
];

/**
 * The project's hourly cap on auth emails (Supabase "Rate limit for sending emails", per hour,
 * every sign-in link, sign-up and password reset together): "email rate limit exceeded". Not
 * the 60-second wait for one address ("you can only request this after N seconds").
 * https://supabase.com/docs/guides/auth/rate-limits
 */
const EMAIL_LIMIT_PATTERNS = ['email rate limit exceeded'];

const RATE_LIMIT_PATTERNS = [
  'rate limit',
  'too many requests',
  'email rate limit',
  'over_email_send_rate_limit',
  'you can only request this after',
  '429',
];

const EXPIRED_LINK_PATTERNS = [
  'otp expired',
  'link is invalid or has expired',
  'invalid or expired',
  'link has expired',
  'token has expired',
  'one-time token not found',
];

const INVALID_OTP_PATTERNS = [
  'invalid otp',
  'otp is invalid',
  'token is invalid',
  'invalid token',
  'wrong otp',
];

const REDIRECT_MISMATCH_PATTERNS = [
  'redirect_uri',
  'url not allowed',
  'invalid redirect',
  'redirect url',
];

const INVALID_CALLBACK_PATTERNS = [
  'invalid callback',
  'auth code',
  'authorization code',
  'code verifier',
];

const SESSION_EXCHANGE_PATTERNS = [
  'session exchange',
  'exchange code',
  'invalid grant',
];

export function classifyAuthError(message: string): AuthErrorCategory {
  const normalized = message.toLowerCase().trim();
  if (!normalized) return 'generic';

  // "Failed to fetch (host)" and friends: the person's connection, never a hostname.
  if (isNetworkError({ message })) return 'network';

  if (USER_NOT_FOUND_PATTERNS.some((pattern) => normalized.includes(pattern))) {
    return 'user_not_found';
  }
  if (EMAIL_DELIVERY_PATTERNS.some((pattern) => normalized.includes(pattern))) {
    return 'email_delivery_failed';
  }
  if (EMAIL_LIMIT_PATTERNS.some((pattern) => normalized.includes(pattern))) {
    return 'email_limit';
  }
  if (RATE_LIMIT_PATTERNS.some((pattern) => normalized.includes(pattern))) {
    return 'rate_limited';
  }
  if (EXPIRED_LINK_PATTERNS.some((pattern) => normalized.includes(pattern))) {
    return 'expired_link';
  }
  if (INVALID_OTP_PATTERNS.some((pattern) => normalized.includes(pattern))) {
    return 'invalid_code';
  }
  if (REDIRECT_MISMATCH_PATTERNS.some((pattern) => normalized.includes(pattern))) {
    return 'redirect_mismatch';
  }
  if (INVALID_CALLBACK_PATTERNS.some((pattern) => normalized.includes(pattern))) {
    return 'invalid_callback';
  }
  if (SESSION_EXCHANGE_PATTERNS.some((pattern) => normalized.includes(pattern))) {
    return 'session_exchange_failed';
  }

  return 'generic';
}

export type TranslateFn = (key: string) => string;

const CATEGORY_I18N_KEYS: Record<Exclude<AuthErrorCategory, 'generic'>, string> = {
  network: 'errors.connection_failed',
  user_not_found: 'errors.user_not_found',
  email_delivery_failed: 'errors.email_delivery_failed',
  rate_limited: 'errors.rate_limited',
  email_limit: 'errors.email_limit',
  expired_link: 'errors.expired_link',
  invalid_code: 'pages.login.invalid_code',
  redirect_mismatch: 'errors.redirect_mismatch',
  invalid_callback: 'errors.invalid_callback',
  session_exchange_failed: 'errors.session_exchange_failed',
};

export function resolveAuthErrorMessage(
  message: string,
  t: TranslateFn,
  fallbackKey: string = 'errors.login_failed',
): string {
  const category = classifyAuthError(message);

  if (category !== 'generic') {
    return t(CATEGORY_I18N_KEYS[category]);
  }

  // Supabase's own wording can carry codes or addresses: only plain sentences pass through.
  return friendlyError(message, t, fallbackKey);
}

/**
 * For errors caught in a try/catch (thrown by code, not by Supabase Auth): show a known
 * friendly message, or the fallback. Never the raw text, which is for developers.
 */
export function resolveCaughtAuthError(
  error: unknown,
  t: TranslateFn,
  fallbackKey: string = 'errors.login_failed',
): string {
  const message = error instanceof Error ? error.message : '';
  const category = classifyAuthError(message);
  return t(category === 'generic' ? fallbackKey : CATEGORY_I18N_KEYS[category]);
}

export function isMagicLinkUserNotFoundError(message: string): boolean {
  return classifyAuthError(message) === 'user_not_found';
}
