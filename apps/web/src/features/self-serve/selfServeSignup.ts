import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { sendAuthEmailWithoutCheck } from '@/lib/loginEmailOtp';
import { sessionStore } from '@/lib/browserStorage';
import { tenantOrigin } from '@/lib/tenantUrl';
import { chooseDevStudio, isDevPickerActive } from '@/lib/devStudioPicker';
import { dropSavedSession } from '@/lib/inactivity/signOutForInactivity';
import { functionError, type StudioSetupRequest } from '@/features/platform/services/studioSetupService';
import { SELF_SERVE_PATH, SELF_SERVE_SIGNUP_METADATA, SIGNUP_FROM_METADATA } from '@shared/selfServeSignup';
import { signupFromTag } from '@/features/self-serve/signupFrom';
import { signupAuthEmail } from '@/lib/studioAuthEmail';
import { REAL_EMAIL_METADATA_KEY } from '@shared/studioLogin';
import { PRIVATE_OFFER_METADATA_KEY, SELF_SERVE_SIGNUP_OPEN } from '@shared/platformPlan';
import { NEWS_CONSENT_PARAM } from '@shared/signupLead';
import { rememberedPrivateCode } from '@/features/self-serve/privateOfferCode';
import type { Language } from '@shared/i18n/languages';

/**
 * Self-serve studio signup (14 days free, no card) on app.opalswift.com.
 * Open when SELF_SERVE_SIGNUP_OPEN is true in code, or VITE_ENABLE_SELF_SERVE_SIGNUP=true. The
 * server has the same switches (SELF_SERVE_SIGNUP_ENABLED on the provision-studio function).
 */
export function isSelfServeSignupEnabled(): boolean {
  return SELF_SERVE_SIGNUP_OPEN || import.meta.env.VITE_ENABLE_SELF_SERVE_SIGNUP === 'true';
}

const PRIVATE_MARK = 'self-serve-private-link';

/**
 * The private sign-up link (/create-studio?private=1) opens the page while sign-up is off, so
 * the platform owner can test the real sign-up on the live site. It is not a door by itself:
 * the server lets only addresses on its private list (SELF_SERVE_PRIVATE_EMAILS) create a studio.
 * Remembered for this visit, because signing in from the email link rewrites the address.
 */
export function isPrivateSignupLink(): boolean {
  try {
    if (new URLSearchParams(window.location.search).get('private') === '1') {
      sessionStore.setItem(PRIVATE_MARK, '1');
      return true;
    }
  } catch {
    // No window (tests, server): not a private link.
  }
  return sessionStore.getItem(PRIVATE_MARK) === '1';
}

/** Whether /create-studio shows: sign-up switched on, or the private link. */
export function isSelfServePageOpen(): boolean {
  return isSelfServeSignupEnabled() || isPrivateSignupLink();
}


/** user_metadata.signup on these accounts; send-auth-email brands their emails as OpalSwift. */

/** Where the confirmation link lands: this page reads the link and opens the wizard. */
export { SELF_SERVE_PATH };

export interface SelfServeStartInput {
  email: string;
  firstName: string;
  lastName: string;
  language: Language;
  captchaToken?: string | null;
  /** The check can't load on this network: our server sends the same email. */
  checkUnavailable?: boolean;
  /** They ticked news and offers, in this language's words; null or left out: they didn't. */
  news?: Language | null;
}

/**
 * Where the email's link lands. The private link keeps its mark, so the page opens again; a
 * tick for news goes along, so send-auth-email keeps it with their lead (signupLead.ts).
 */
function confirmationRedirect(news: Language | null | undefined): string {
  const url = new URL(SELF_SERVE_PATH, window.location.origin);
  if (!isSelfServeSignupEnabled() && isPrivateSignupLink()) url.searchParams.set('private', '1');
  if (news) url.searchParams.set(NEWS_CONSENT_PARAM, news);
  return url.toString();
}

/**
 * Emails a confirmation link. The account is created now but has no studio and
 * no profile (handle_new_user) until the wizard creates the studio.
 */
export async function sendSelfServeConfirmation(input: SelfServeStartInput): Promise<void> {
  const email = input.email.trim().toLowerCase();
  // Separate logins per studio: a new owner signs up under their own sign-up key, so the same
  // email's logins at other studios never get in the way (lib/studioAuthEmail.ts).
  const authEmail = await signupAuthEmail(email);
  const redirectTo = confirmationRedirect(input.news);
  // Kept on the account so the tag survives the email link, including on another device.
  const signupFrom = signupFromTag(typeof window === 'undefined' ? '' : window.location.search);
  if (!input.captchaToken && input.checkUnavailable) {
    const { error } = await sendAuthEmailWithoutCheck({
      kind: 'studio',
      email,
      authEmail,
      redirectTo,
      language: input.language,
      firstName: input.firstName.trim(),
      lastName: input.lastName.trim(),
      signupFrom,
    });
    if (error) throw error;
    return;
  }
  const offerCode = rememberedPrivateCode();
  const { error } = await supabase.auth.signInWithOtp({
    email: authEmail,
    options: {
      shouldCreateUser: true,
      emailRedirectTo: redirectTo,
      data: {
        signup: SELF_SERVE_SIGNUP_METADATA,
        first_name: input.firstName.trim(),
        last_name: input.lastName.trim(),
        language: input.language,
        ...(offerCode ? { [PRIVATE_OFFER_METADATA_KEY]: offerCode } : {}),
        ...(authEmail !== email ? { [REAL_EMAIL_METADATA_KEY]: email } : {}),
        ...(signupFrom ? { [SIGNUP_FROM_METADATA]: signupFrom } : {}),
      },
      ...(input.captchaToken ? { captchaToken: input.captchaToken } : {}),
    },
  });
  if (error) throw error;
}

export type SelfServeStudioRequest = Omit<StudioSetupRequest, 'ownerEmail'> & {
  termsVersion: string;
  termsLanguage: Language;
  captchaToken?: string;
  checkUnavailable?: boolean;
  /** The ?from= tag from the sign-up link, already sanitised. */
  signupFrom?: string | null;
  /** A private offer code (privateOfferCode.ts). */
  offerCode?: string;
};

export interface SelfServeStudioResult {
  tenantId: string;
  subdomain: string;
  /** Only when the sign-up carried a private code: whether the studio got its offer. */
  offerApplied?: boolean;
}

/** Creates the signed-in account's studio (provision-studio, action "self_serve"). */
export async function createSelfServeStudio(request: SelfServeStudioRequest): Promise<SelfServeStudioResult> {
  const { data, error } = await supabase.functions.invoke('provision-studio', {
    body: { action: 'self_serve', ...request },
  });
  if (error) throw await functionError(error);
  return data as SelfServeStudioResult;
}

/**
 * Link that signs the owner in on their studio's own address: sessions are per
 * host, so the tokens travel in the URL fragment (never sent to a server) to
 * /auth/session-handoff there. Without a session, the studio's sign-in page.
 */
export function studioHandoffUrl(
  subdomain: string,
  session: Pick<Session, 'access_token' | 'refresh_token'> | null,
  /** A page on the studio's address to open instead of its home; signed out, it asks to sign in first. */
  next: string | null = null,
): string {
  const origin = tenantOrigin(subdomain);
  const page = safeNextPath(next);
  if (!session) return `${origin}${page ?? '/login'}`;
  const hash = new URLSearchParams({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    token_type: 'bearer',
  });
  const query = page ? `?${HANDOFF_NEXT_PARAM}=${encodeURIComponent(page)}` : '';
  return `${origin}/auth/session-handoff${query}#${hash.toString()}`;
}

/** /auth/session-handoff?next=: the page to open once the session is taken over. */
export const HANDOFF_NEXT_PARAM = 'next';

/**
 * Only a path on this same address, never another site. Browsers drop tabs and
 * new lines from a URL (so "/\t/evil" reads as "//evil"), so any control
 * character or backslash, typed or %-encoded, is refused, then the value is read as a URL against
 * this address and kept only if it stays here. Returns path, query and hash.
 */
export function safeNextPath(next: string | null | undefined): string | null {
  // eslint-disable-next-line no-control-regex -- refusing control characters is the point
  if (!next || !next.startsWith('/') || /[\u0000-\u001F\u007F\\]|%(?:[01][0-9a-f]|7f|5c)/i.test(next)) return null;
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://example.invalid';
  let url: URL;
  try {
    url = new URL(next, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Open a studio's own address signed in, from app.<root> (the studio card on
 * the welcome page, "Go to your studio" after signup). The studio's address
 * takes over this session, so this host stops refreshing it and forgets its
 * saved copy, so the two hosts never refresh the same token.
 *
 * Never call signOut here, not even with scope 'local': that still asks the
 * server to end this session, and the studio address is about to use that very
 * session. It then fails with "Session not found" and the person is sent back to
 * sign in, again and again. Without a session, the studio's sign-in page opens.
 */
export async function openStudioSignedIn(subdomain: string, next: string | null = null): Promise<void> {
  if (isDevPickerActive()) {
    // Dev website: every studio shares one address and one session, so open the studio in this
    // tab instead (a studio's own sub-address does not exist there).
    chooseDevStudio(subdomain, safeNextPath(next) ?? '/dashboard');
    return;
  }
  const { data } = await supabase.auth.getSession();
  const url = studioHandoffUrl(subdomain, data.session, next);
  if (data.session) {
    try {
      await supabase.auth.stopAutoRefresh();
    } catch {
      // Nothing to stop: the saved copy is still dropped below.
    }
    dropSavedSession();
  }
  window.location.assign(url);
}
