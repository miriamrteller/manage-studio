// @vitest-environment jsdom
/**
 * The portal after signing a contract (#1317 follow-up, owner 31 Dec 2026): it opens straight
 * away, but only for about an hour, and the client's "contract signed" email carries their own
 * portal button. Covers: the after-sign sign-in has no renewal key (server and browser), every
 * other sign-in link is unchanged, the screen offers no password or login-email change in it,
 * the sign-in page says kindly why it shows, and the email button.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import i18n, { loadLanguages } from '@/i18n/i18n';
import { signInLinkSession } from '../../../../supabase/functions/_shared/client-login.ts';
import { renderPhotographerEmail } from '../../../../supabase/functions/_shared/photographer-emails/render.ts';
import { PHOTOGRAPHER_EMAIL_VARIABLES } from '../../../../supabase/functions/_shared/photographer-email-shells/generated.ts';
import { EMAIL_TEMPLATE_NAMES, getEmailStrings } from '@shared/i18n/email';
import {
  AFTER_SIGN_REFRESH_TOKEN,
  isAfterSignSession,
  rememberAfterSignAccess,
  settleAfterSignNote,
  takeAfterSignEndedNote,
} from '@/features/auth/lib/afterSignSession';

/** A token whose payload ends at `exp` (seconds), as the browser reads it. */
const tokenEnding = (exp: number) => `h.${btoa(JSON.stringify({ exp })).replace(/=+$/, '')}.s`;
const NOW = 1_800_000_000;
const LATER = NOW + 3600;

await loadLanguages(['en', 'he']);

const invoke = vi.hoisted(() => vi.fn());
const setSession = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => ({ current: null as null | { refresh_token: string; user: { id: string } } }));
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke }, auth: { setSession } } }));
vi.mock('@/hooks/useAuth', () => ({ useAuthSession: () => ({ session: session.current, isLoading: false }) }));
vi.mock('@/components/shared/SetPasswordDialog', () => ({ SetPasswordDialog: () => null }));
vi.mock('@/components/shared/ChangeLoginEmail', () => ({ ChangeLoginEmailDialog: () => null }));

const { openSignInLink } = await import('@/features/auth/lib/clientSignIn');
const { AccountMenu } = await import('@/components/shared/AccountMenu');

const TOKENS = { access_token: 'access-1', refresh_token: 'renew-1' };

beforeEach(async () => {
  await i18n.changeLanguage('en');
  invoke.mockReset();
  setSession.mockReset();
  setSession.mockResolvedValue({ error: null });
  window.localStorage.clear();
  session.current = null;
});

describe('server: what an opened sign-in link hands the browser', () => {
  it('the after-sign link: no renewal key', () => {
    expect(signInLinkSession(TOKENS, true)).toEqual({ ok: true, access_token: 'access-1', refresh_token: null, after_sign: true });
  });
  it('every other link: the normal sign-in, unchanged', () => {
    expect(signInLinkSession(TOKENS, false)).toEqual({ ok: true, access_token: 'access-1', refresh_token: 'renew-1' });
  });
});

describe('browser: opening the link', () => {
  it('after-sign: held with the marker, which can never be renewed, and remembered', async () => {
    const access = tokenEnding(LATER);
    invoke.mockResolvedValue({ data: { ok: true, access_token: access, refresh_token: null, after_sign: true }, error: null });
    await openSignInLink('t'.repeat(43));
    expect(setSession).toHaveBeenCalledWith({ access_token: access, refresh_token: AFTER_SIGN_REFRESH_TOKEN });
    expect(takeAfterSignEndedNote(NOW)).toBe(false); // still going: no note
    expect(takeAfterSignEndedNote(LATER)).toBe(true); // ended: said once
    expect(takeAfterSignEndedNote(LATER)).toBe(false);
  });

  it('a normal link (booking email, 3 days) keeps its own renewal key and forgets any old note', async () => {
    rememberAfterSignAccess(tokenEnding(NOW));
    invoke.mockResolvedValue({ data: { ok: true, ...TOKENS }, error: null });
    await openSignInLink('t'.repeat(43));
    expect(setSession).toHaveBeenCalledWith(TOKENS);
    expect(takeAfterSignEndedNote(LATER)).toBe(false);
  });

  it('refuses an answer that mixes the two', async () => {
    invoke.mockResolvedValue({ data: { ok: true, access_token: 'a', refresh_token: 'r', after_sign: true }, error: null });
    await expect(openSignInLink('t'.repeat(43))).rejects.toThrow('sign_in_link_failed');
    invoke.mockResolvedValue({ data: { ok: true, access_token: 'a', refresh_token: null }, error: null });
    await expect(openSignInLink('t'.repeat(43))).rejects.toThrow('sign_in_link_failed');
    expect(setSession).not.toHaveBeenCalled();
  });

  it('a failed opening sets no session and leaves no note', async () => {
    invoke.mockResolvedValue({ data: null, error: new Error('offline') });
    await expect(openSignInLink('t'.repeat(43))).rejects.toThrow('sign_in_link_failed');
    expect(setSession).not.toHaveBeenCalled();
    expect(takeAfterSignEndedNote(LATER)).toBe(false);
  });

  it('opened twice: the note is said once', async () => {
    rememberAfterSignAccess(tokenEnding(LATER));
    rememberAfterSignAccess(tokenEnding(LATER));
    expect(takeAfterSignEndedNote(LATER)).toBe(true);
    expect(takeAfterSignEndedNote(LATER)).toBe(false);
  });
});

describe('the note stays true', () => {
  it('signed out by hand before the end: no note for the next person', () => {
    rememberAfterSignAccess(tokenEnding(LATER));
    settleAfterSignNote('SIGNED_OUT', null, NOW);
    expect(takeAfterSignEndedNote(LATER)).toBe(false);
  });

  it('ended on its own: the note is kept for the sign-in page', () => {
    rememberAfterSignAccess(tokenEnding(LATER));
    settleAfterSignNote('SIGNED_OUT', null, LATER);
    expect(takeAfterSignEndedNote(LATER)).toBe(true);
  });

  it('a normal sign-in in the meantime forgets it', () => {
    rememberAfterSignAccess(tokenEnding(LATER));
    settleAfterSignNote('SIGNED_IN', { refresh_token: 'renew-1' }, NOW);
    expect(takeAfterSignEndedNote(LATER)).toBe(false);
  });

  it('an unreadable token leaves no note', () => {
    rememberAfterSignAccess('not-a-token');
    expect(takeAfterSignEndedNote(LATER)).toBe(false);
  });
});

describe('the portal menu', () => {
  const openMenu = () => {
    render(<I18nextProvider i18n={i18n}><AccountMenu onPreferences={() => {}} /></I18nextProvider>);
    fireEvent.click(screen.getByRole('button', { name: i18n.t('pages.portal.account_settings') }));
  };

  it('a normal sign-in offers password and login email, as before', () => {
    session.current = { refresh_token: 'renew-1', user: { id: 'u1' } };
    expect(isAfterSignSession(session.current)).toBe(false);
    openMenu();
    expect(screen.getByRole('button', { name: i18n.t('pages.portal.login_password') })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: i18n.t('login_email.change_title') })).toBeInTheDocument();
  });

  it('the after-sign sign-in offers neither', () => {
    session.current = { refresh_token: AFTER_SIGN_REFRESH_TOKEN, user: { id: 'u1' } };
    openMenu();
    expect(screen.queryByRole('button', { name: i18n.t('pages.portal.login_password') })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: i18n.t('login_email.change_title') })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: i18n.t('pages.portal.notification_preferences') })).toBeInTheDocument();
  });
});

describe('words', () => {
  it('the sign-in page line, in English and Hebrew', () => {
    expect(i18n.getResource('en', 'translation', 'pages.login.after_sign_ended')).toBe(
      'Your access after signing has ended. Please sign in to see your portal.',
    );
    expect(i18n.getResource('he', 'translation', 'pages.login.after_sign_ended')).toMatch(/הפורטל/);
  });
});

describe('"contract signed" email to the client', () => {
  const variables = (extra: Record<string, string> = {}) => ({
    ...Object.fromEntries(PHOTOGRAPHER_EMAIL_VARIABLES.contract_signed_client.map((name) => [name, `v-${name}`])),
    ...extra,
  });
  const words = (language: 'en' | 'he') => {
    const booking = getEmailStrings(language, EMAIL_TEMPLATE_NAMES.BOOKING_CONFIRMED) as Record<string, string>;
    const signed = getEmailStrings(language, EMAIL_TEMPLATE_NAMES.CONTRACT_SIGNED_CLIENT) as Record<string, string>;
    return { signInBody: booking.sign_in_body, signInCta: booking.sign_in_cta, signInBefore: signed.closing };
  };

  it.each(['en', 'he'] as const)('carries the client\'s own portal button (%s)', (language) => {
    const { html } = renderPhotographerEmail({
      key: 'contract_signed_client', language, schoolName: 'Studio', primaryColor: '#123456', accentColor: '#654321',
      variables: variables({ signInUrl: 'https://test.opalswift.com/signin#t=' + 'a'.repeat(43), ...words(language) }),
    });
    expect(html).toContain('https://test.opalswift.com/signin#t=');
    expect(html).toContain(words(language).signInCta);
  });

  it('without a link (it failed): the email is as before, with no button', () => {
    const { html } = renderPhotographerEmail({
      key: 'contract_signed_client', language: 'en', schoolName: 'Studio', primaryColor: '#123456', accentColor: '#654321',
      variables: variables(words('en')),
    });
    expect(html).not.toContain('/signin#t=');
  });

  it('refuses a link that is not a web address', () => {
    const { html } = renderPhotographerEmail({
      key: 'contract_signed_client', language: 'en', schoolName: 'Studio', primaryColor: '#123456', accentColor: '#654321',
      variables: variables({ signInUrl: 'javascript:alert(1)', ...words('en') }),
    });
    expect(html).not.toContain('javascript:');
  });
});
