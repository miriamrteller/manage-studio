import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { LoginForm } from '@/components/shared';
import { useLogin } from '@/hooks/useLogin';
import { persistEnrollmentIntent } from '@/lib/enrollment-intent';
import { INACTIVITY_LIMIT_MINUTES, INACTIVITY_LOGIN_REASON } from '@/lib/inactivity/config';
import { isPlatformAppHost } from '@/lib/resolveTenantSubdomain';
import { goToPlatformSignup } from '@/lib/platformSignup';
import { sessionStore } from '@/lib/browserStorage';
import { clearSignInOffNotice, signInOffNoticeWaiting } from '@/lib/signInOff';
import { takeAfterSignEndedNote } from '@/features/auth/lib/afterSignSession';

/**
 * LoginPage: Light composition page
 * - Acts as a route container, not a logic container
 * - Composes PublicLayout + LoginForm component
 * - Delegates form logic to useLogin hook
 * - Extracts intended destination from location state
 * - WCAG: Semantic structure maintained in child components
 */

export default function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  // "Send me a new link" / "Sign in with a code" from an expired-link page.
  const query = new URLSearchParams(location.search);
  const modeParam = query.get('mode');
  const initialMode = modeParam === 'magic_link' || modeParam === 'code' ? modeParam : undefined;
  const initialEmail = query.get('email') ?? undefined;
  // Signed out because the studio switched this client's sign-in off: said once.
  const [signInOff] = useState(signInOffNoticeWaiting);
  useEffect(() => clearSignInOffNotice(), []);
  // Signed out because the sign-in made after signing a contract ran out: said once.
  const [afterSignEnded] = useState(takeAfterSignEndedNote);
  // Sent here by the automatic sign-out after a period without activity.
  const signedOutForInactivity = query.get('reason') === INACTIVITY_LOGIN_REASON;
  const inactivityDuration =
    INACTIVITY_LIMIT_MINUTES === 60
      ? t('pages.login.inactivity_duration_hour')
      : INACTIVITY_LIMIT_MINUTES % 60 === 0
        ? t('pages.login.inactivity_duration_hours', { count: INACTIVITY_LIMIT_MINUTES / 60 })
        : t('pages.login.inactivity_duration_minutes', { count: INACTIVITY_LIMIT_MINUTES });
  
  // Preserve enrollment intent (classId) through login → dashboard redirect chain
  const postLoginState =
    location.state && typeof location.state === 'object'
      ? (location.state as Record<string, unknown>)
      : undefined;
  const resumeKey =
    typeof postLoginState?.resumeKey === 'string' ? postLoginState.resumeKey : undefined;

  useEffect(() => {
    if (resumeKey) {
      sessionStore.setItem('enrolmentResumeKey', resumeKey);
    }
  }, [resumeKey]);

  useEffect(() => {
    if (
      postLoginState?.classId ||
      postLoginState?.mode ||
      postLoginState?.from?.toString().startsWith('/admin')
    ) {
      persistEnrollmentIntent({
        classId:
          typeof postLoginState.classId === 'string' ? postLoginState.classId : undefined,
        seasonId:
          typeof postLoginState.seasonId === 'string' ? postLoginState.seasonId : undefined,
        personId:
          typeof postLoginState.personId === 'string' ? postLoginState.personId : undefined,
        mode:
          postLoginState.mode === 'admin' || postLoginState.mode === 'parent'
            ? postLoginState.mode
            : undefined,
        from: typeof postLoginState.from === 'string' ? postLoginState.from : undefined,
      });
    }
  }, [
    postLoginState?.classId,
    postLoginState?.seasonId,
    postLoginState?.personId,
    postLoginState?.mode,
    postLoginState?.from,
  ]);

  const returnTo =
    typeof postLoginState?.from === 'string' &&
    postLoginState.from.startsWith('/') &&
    !postLoginState.from.startsWith('//')
      ? postLoginState.from
      : undefined;

  const {
    isLoading,
    message,
    codeStep,
    codeEmail,
    captcha,
    onSubmit,
    resetMessage,
    verifyEmailCode,
    resendEmailCode,
    backToCodeSend,
    forgotPassword,
  } = useLogin({
    to: resumeKey ? '/enrol' : returnTo ?? '/dashboard',
    state: postLoginState,
  });

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-white px-4">
      <div className="w-full max-w-md">
        <h1 className="text-3xl font-bold text-primary mb-2 text-center">
          {t('pages.login.title')}
        </h1>
        <p className="text-gray-600 text-center mb-8">
          {t('pages.login.subtitle')}
        </p>

        {signedOutForInactivity && (
          <p
            role="status"
            className="mb-6 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
          >
            {t('pages.login.inactivity_notice', { duration: inactivityDuration })}
          </p>
        )}

        {afterSignEnded && !signInOff && !message && (
          <p role="status" className="mb-6 rounded-md border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-800">
            {t('pages.login.after_sign_ended')}
          </p>
        )}

        {signInOff && !message && (
          <p role="status" className="mb-6 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {t('pages.login.sign_in_off')}
          </p>
        )}

        {/* Delegate form UI to component, logic to hook */}
        <LoginForm
          isLoading={isLoading}
          message={message}
          codeStep={codeStep}
          codeEmail={codeEmail}
          onSubmit={onSubmit}
          onVerifyEmailCode={verifyEmailCode}
          onResendEmailCode={resendEmailCode}
          onBackToCodeSend={backToCodeSend}
          onMessageDismiss={resetMessage}
          captcha={captcha}
          initialMode={initialMode}
          initialEmail={initialEmail}
          onForgotPassword={forgotPassword}
        />

        {isPlatformAppHost() && (
          <p className="mt-6 rounded-md bg-gray-50 p-3 text-sm text-gray-700" data-testid="platform-client-hint">
            {t('pages.login.platform_client_hint')}
          </p>
        )}

        {/* Help Text */}
        <p className="text-sm text-gray-600 text-center mt-6">
          {t('pages.login.no_account')}{' '}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => (isPlatformAppHost() ? goToPlatformSignup(navigate) : navigate('/signup'))}
            className="text-primary hover:underline focus-visible:outline-2 outline-primary outline-offset-2"
          >
            {t('pages.login.signup')}
          </Button>
        </p>
      </div>
    </div>
  );
}
