import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { openSignInLink, signInTokenFromHash } from '@/features/auth/lib/clientSignIn';
import { goToOwnStudioIfElsewhere } from '@/lib/ownStudio';
import { clearSignInOffNotice } from '@/lib/signInOff';
import { openStudioSignedIn } from '@/features/self-serve/selfServeSignup';

/**
 * /signin#t=<token> — the "Go to my page" button in a booking confirmation email.
 * Signs the client in (valid 3 days) and opens their page. The token rides in the
 * fragment and is dropped from the address straight away.
 */
export default function SignInLinkPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [failed, setFailed] = useState<false | 'expired' | 'sign_in_off'>(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = signInTokenFromHash(window.location.hash);
    window.history.replaceState(null, '', '/signin');
    if (!token) {
      setFailed('expired');
      return;
    }
    openSignInLink(token)
      // Same rule as every sign-in: a login from another studio opens that studio, signed in,
      // never this studio's sign-in page again and again (bug 24 Dec 2026).
      .then(() => goToOwnStudioIfElsewhere(openStudioSignedIn))
      .then((where) => {
        if (where === 'here') navigate('/dashboard', { replace: true });
        else if (where === 'unknown_studio') setFailed('expired');
        else if (where === 'sign_in_off') {
          clearSignInOffNotice();
          setFailed('sign_in_off');
        }
      })
      .catch(() => setFailed('expired'));
  }, [navigate]);

  return (
    <div className="mx-auto max-w-md space-y-3 p-8 text-center">
      <h1 className="text-xl font-semibold">{t('pages.sign_in_link.title')}</h1>
      {failed ? (
        <>
          <p className="text-sm text-error" role="alert">
            {t(failed === 'sign_in_off' ? 'pages.login.sign_in_off' : 'pages.sign_in_link.expired')}
          </p>
          {failed === 'expired' && (
            <Link className="text-sm font-medium underline" to="/login">
              {t('pages.sign_in_link.sign_in')}
            </Link>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground" role="status">{t('pages.sign_in_link.opening')}</p>
      )}
    </div>
  );
}
