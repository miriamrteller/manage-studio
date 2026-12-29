import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { useAuthSession } from '../hooks/useAuth';
import { useCurrentUser } from '../hooks/useCurrentUser';
import queryClient from '../lib/query-client';
import { classifyAuthError, resolveAuthErrorMessage } from '@/lib/authErrors';
import { lastEmailSentTo } from '@/lib/emailSendCooldown';
import { useTenant } from '@/hooks/useTenant';
import {
  captureAuthCallbackUrl,
  clearAuthCallbackUrl,
  establishSessionFromAuthCallback,
} from '@/lib/authCallback';
import { linkGuardianForEngagement, linkMyGuardianAccounts } from '@/features/enrolment/linkAuthUser';
import { hasParentRole } from '@/lib/parentRoles';
import { CLIENT_PORTAL_PATH } from '@shared/appPaths';
import { goToOwnStudioIfElsewhere } from '@/lib/ownStudio';
import { signInOffNoticeWaiting } from '@/lib/signInOff';
import { openStudioSignedIn } from '@/features/self-serve/selfServeSignup';

import { queryKeys } from '@/lib/queryKeys';
import { sessionStore } from '@/lib/browserStorage';
/**
 * AuthCallbackPage: Handles magic link callback after Supabase email auth
 */
export default function AuthCallbackPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const tenant = useTenant();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [openingOwnStudio, setOpeningOwnStudio] = useState(false);
  const callbackUrlRef = useRef(captureAuthCallbackUrl());
  // The callback runs once; it navigates through a ref so it never re-runs (a link verifies only once).
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  const { session, isLoading: sessionLoading } = useAuthSession();
  const { user, isLoading: isUserLoading, isProfileChecked } = useCurrentUser();

  useEffect(() => {
    let cancelled = false;

    const handleCallback = async () => {
      const result = await establishSessionFromAuthCallback(callbackUrlRef.current);

      if (cancelled) return;

      if (!result.ok) {
        setErrorMessage(result.message);
        return;
      }

      // A login-email change link: confirmed here; there may be no session (another device),
      // so it goes straight to its own page instead of the usual sign-in routing.
      if (new URLSearchParams(callbackUrlRef.current.search).get('type') === 'email_change') {
        clearAuthCallbackUrl();
        navigateRef.current('/auth/email-changed', { replace: true });
        return;
      }

      clearAuthCallbackUrl();
      await queryClient.invalidateQueries({ queryKey: queryKeys.currentUser() });
      setSessionReady(true);
    };

    void handleCallback();

    return () => {
      cancelled = true;
    };
  }, []);

  const error =
    errorMessage === 'invalid_callback'
      ? t('errors.invalid_callback')
      : errorMessage === 'user_not_found'
        ? t('errors.user_not_found')
        : errorMessage === 'wrong_studio'
          ? t('pages.login.wrong_studio')
        : errorMessage
          ? resolveAuthErrorMessage(errorMessage, t, 'errors.session_exchange_failed')
          : null;

  useEffect(() => {
    if (!sessionReady || sessionLoading || isUserLoading || errorMessage) {
      return;
    }

    // The studio switched this client's sign-in off: the sign-in page says so.
    if (!user && signInOffNoticeWaiting()) {
      navigate('/login', { replace: true });
      return;
    }

    if (!session?.user) {
      return;
    }

    // A "Forgot password?" link: signed in from the email, now choose a new password.
    if (new URLSearchParams(callbackUrlRef.current.search).get('next') === 'new-password') {
      navigate('/auth/new-password', { replace: true });
      return;
    }

    if (!isProfileChecked) {
      return;
    }

    if (!user) {
      setErrorMessage('user_not_found');
      return;
    }

    const linkPortal = async () => {
      // A login that belongs to another studio: open that studio, signed in, instead of this
      // studio's sign-in page again and again (bug 24 Dec 2026). Same rule as useLogin.
      const where = await goToOwnStudioIfElsewhere(async (own) => {
        setOpeningOwnStudio(true);
        await openStudioSignedIn(own);
      });
      if (where === 'opening_own_studio') return;
      if (where === 'sign_in_off') {
        navigate('/login', { replace: true });
        return;
      }
      if (where === 'unknown_studio') {
        setErrorMessage('wrong_studio');
        return;
      }

      // Guest pending waiver: EnrolCompletePage handles account linking for brand-new users.
      const callbackSearch = new URLSearchParams(callbackUrlRef.current.search);
      const pendingWaiverEngagementId = callbackSearch.get('pendingWaiverEngagementId');
      if (pendingWaiverEngagementId) {
        navigate(`/enrol/complete?engagementId=${encodeURIComponent(pendingWaiverEngagementId)}`, {
          replace: true,
        });
        return;
      }

      // Connect this login to any family account that carries its verified email, so a
      // parent who enrolled as a guest finds their family on first sign-in. Never blocks sign-in.
      try {
        await linkMyGuardianAccounts();
      } catch (linkError) {
        console.warn('Family account link after auth callback:', linkError);
      }

      const resumeKey = sessionStore.getItem('enrolmentResumeKey');
      if (resumeKey) {
        sessionStore.removeItem('enrolmentResumeKey');
        navigate('/enrol', { replace: true, state: { resumeKey } });
        return;
      }

      const engagementId = sessionStore.getItem('portalEngagementId');
      if (engagementId && hasParentRole(user.role)) {
        try {
          await linkGuardianForEngagement(engagementId);
          sessionStore.removeItem('portalEngagementId');
          navigate(CLIENT_PORTAL_PATH, {
            replace: true,
            state: {
              highlightEngagementId: engagementId,
              enrolmentSuccess: true,
            },
          });
          return;
        } catch (linkError) {
          console.warn('Portal link after auth callback:', linkError);
        }
      }

      if (user.role.length > 0) {
        navigate('/dashboard', { replace: true });
      } else {
        navigate('/classes', { replace: true });
      }
    };

    void linkPortal();
  }, [
    user,
    session,
    sessionLoading,
    isUserLoading,
    isProfileChecked,
    errorMessage,
    navigate,
    sessionReady,
  ]);

  // A link that was already used, or replaced by a newer email (each new link or
  // code cancels the last one), e.g. an invite followed by "Send link" on /login.
  if (errorMessage && classifyAuthError(errorMessage) === 'expired_link') {
    const email = lastEmailSentTo();
    const loginHref = (mode: 'magic_link' | 'code') =>
      `/login?mode=${mode}${email ? `&email=${encodeURIComponent(email)}` : ''}`;
    return (
      <div className="min-h-screen flex items-center justify-center bg-white px-4">
        <div className="w-full max-w-md space-y-6">
          <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-6">
            <h1 className="mb-2 text-2xl font-bold text-gray-900">{t('auth.link_replaced_title')}</h1>
            <p className="text-gray-800">
              {t('auth.link_replaced_body', { studio: tenant?.name ?? 'OpalSwift' })}
            </p>
          </div>
          <Button type="button" variant="primary" fullWidth onClick={() => navigate(loginHref('magic_link'))}>
            {t('auth.link_replaced_new_link')}
          </Button>
          <p className="text-center text-sm text-gray-700">
            <a className="font-medium underline" href={loginHref('code')}>
              {t('auth.link_replaced_use_code')}
            </a>{' '}
            {t('auth.link_replaced_use_code_hint')}
          </p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white px-4">
        <div className="w-full max-w-md">
          <div
            role="alert"
            className="bg-red-50 border-2 border-red-500 rounded-lg p-6 mb-6"
          >
            <h1 className="text-2xl font-bold text-red-600 mb-2">
              {t('errors.session_setup_failed')}
            </h1>
            <p className="text-red-700 mb-4">{error}</p>
          </div>

          <div className="space-y-4">
            <Button
              type="button"
              variant="primary"
              fullWidth
              onClick={() => {
                window.location.href = '/login';
              }}
            >
              {t('common.back_to_login')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              fullWidth
              onClick={() => window.location.reload()}
            >
              {t('common.try_again')}
            </Button>
          </div>

          <p className="text-sm text-gray-600 text-center mt-6">
            {t('errors.contact_support')}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen flex items-center justify-center bg-white"
      role="status"
      aria-busy="true"
      aria-label={t('auth.signing_you_in')}
    >
      <div className="text-center">
        <div className="mb-6">
          <div className="w-12 h-12 border-4 border-gray-200 border-t-primary rounded-full animate-spin mx-auto" />
        </div>
        <h1 className="text-xl font-semibold text-gray-800 mb-2">
          {t('auth.signing_you_in')}
        </h1>
        <p className="text-gray-600">
          {openingOwnStudio ? t('pages.login.opening_own_studio') : t('auth.setting_up_access')}
        </p>
      </div>
    </div>
  );
}
