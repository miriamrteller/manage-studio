import { realLoginEmail } from '@shared/studioLogin';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { LegalFooterLinks } from '@/components/LegalFooterLinks';
import { OpalSwiftShell } from '@/components/OpalSwiftShell';
import { useAuthSession } from '@/hooks/useAuth';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { tenantOrigin } from '@/lib/tenantUrl';
import { isPlatformAppHost } from '@/lib/resolveTenantSubdomain';
import {
  captureAuthCallbackUrl,
  clearAuthCallbackUrl,
  establishSessionFromAuthCallback,
} from '@/lib/authCallback';
import { rememberSignupField } from '@/features/skins/wizardFields';
import { rememberSignupFrom } from '@/features/self-serve/signupFrom';
import {
  forgetPrivateCode,
  rememberAccountPrivateCode,
  rememberedPrivateCode,
  rememberPrivateCode,
} from '@/features/self-serve/privateOfferCode';
import { useMyStudios } from '@/features/platform-shell/useMyStudios';
import { settingsTabPath } from '@/components/Navigation/navigationConfig';
import { PRIVATE_OFFER_PARAM } from '@shared/platformPlan';
import { OperatorOnboardingWizard } from '@/features/platform/components/OperatorOnboardingWizard';
import { TrialPriceNote } from '@/features/platform/components/TrialPriceNote';
import { useCaptcha } from '@/components/captcha/useCaptcha';
import { resolveCaughtAuthError } from '@/lib/authErrors';
import { LegalPackPanel } from '@/components/legal/LegalPackPanel';
import {
  isSelfServePageOpen,
  sendSelfServeConfirmation,
  openStudioSignedIn,
  type SelfServeStudioResult,
} from '@/features/self-serve/selfServeSignup';
import { forgetWebsiteStart, takeWebsiteStart, type WebsiteStart } from '@/features/self-serve/websiteStart';
import { NEWS_CONSENT_WORDING } from '@shared/signupLead';
import { languageOf, type Language } from '@shared/i18n/languages';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The confirmation email's link lands here with ?token_hash=… (send-auth-email). */
function hasAuthLinkParams(url: { search: string; hash: string }): boolean {
  return /[?&](token_hash|code)=/.test(url.search) || /access_token=/.test(url.hash);
}

/**
 * app.opalswift.com/create-studio: self-serve studio signup (free beta, no card).
 * 1. Name + email → confirmation link (the account has no studio until step 2).
 * 2. The link signs them in here → the setup wizard in self-serve mode.
 * 3. Studio created → "Go to your studio" signs them in on its own address.
 */
export default function CreateStudioPage() {
  if (!isSelfServePageOpen() || !isPlatformAppHost()) return <Navigate to="/login" replace />;
  return (
    <OpalSwiftShell footer={<LegalFooterLinks />}>
      <SelfServeSignup />
    </OpalSwiftShell>
  );
}

function SelfServeSignup() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // Remember a marketing link's field and ?from= tag before the auth callback clears the address.
  useState(() => {
    rememberSignupField(window.location.search);
    rememberSignupFrom(window.location.search);
  });
  // The email they left on opalswift.com, taken out of the address before anything keeps it.
  const [websiteStart] = useState(takeWebsiteStart);
  useState(() => rememberPrivateCode(window.location.search));
  const callbackUrl = useRef(captureAuthCallbackUrl());
  const [linkState, setLinkState] = useState<'none' | 'checking' | 'failed'>(
    hasAuthLinkParams(callbackUrl.current) ? 'checking' : 'none',
  );
  const { session, isLoading: sessionLoading } = useAuthSession();
  const { user, isLoading: profileLoading, isProfileChecked } = useCurrentUser();
  const [created, setCreated] = useState<{ result: SelfServeStudioResult; name: string } | null>(null);

  useEffect(() => {
    if (linkState !== 'checking') return;
    let cancelled = false;
    void establishSessionFromAuthCallback(callbackUrl.current).then((result) => {
      if (cancelled) return;
      clearAuthCallbackUrl();
      setLinkState(result.ok ? 'none' : 'failed');
    });
    return () => {
      cancelled = true;
    };
  }, [linkState]);

  // The email link opened on another device: the code is on the account.
  useEffect(() => rememberAccountPrivateCode(session?.user.user_metadata), [session]);

  if (created) return <StudioReady result={created.result} name={created.name} />;

  if (linkState === 'checking' || sessionLoading || (session && (profileLoading || !isProfileChecked))) {
    return <p role="status">{linkState === 'checking' ? t('self_serve.signing_in') : t('common.loading')}</p>;
  }

  if (!session) return <StartForm linkFailed={linkState === 'failed'} fromWebsite={websiteStart} />;

  // Any profile means the account already has a studio (or is the platform owner).
  if (user) {
    if (user.role.includes('tenant_admin') && rememberedPrivateCode()) return <OpenPlanWithCode user={user} />;
    return (
      <>
        <h1 className="mb-6 text-3xl font-bold">{t('self_serve.has_studio_title')}</h1>
        <div>
          <Button variant="primary" onClick={() => navigate('/')}>
            {t('platform_welcome.your_studio')}
          </Button>
        </div>
      </>
    );
  }

  return (
    <div className="text-start">
      <p className="mb-4 text-sm text-gray-700">
        {t('self_serve.signed_in_as', { email: realLoginEmail(session.user) })}
      </p>
      <OperatorOnboardingWizard
        mode="self_serve"
        onSelfServeCreated={(result, name) => setCreated({ result, name })}
      />
    </div>
  );
}

/** The studio's plan page, with a founder code filled in. */
export function founderPlanPath(code: string): string {
  const path = settingsTabPath('plan');
  return `${path}${path.includes('?') ? '&' : '?'}${PRIVATE_OFFER_PARAM}=${encodeURIComponent(code)}`;
}

/**
 * A founder link opened by someone whose studio is already open (founder-link-trial-studio, 1 Jan
 * 2027): the code goes to their own studio's plan page, filled in, never into a second studio.
 */
function OpenPlanWithCode({ user }: { user: Parameters<typeof useMyStudios>[0] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const studios = useMyStudios(user);
  const studio = studios.data?.length === 1 ? studios.data[0] : null;
  const started = useRef(false);
  useEffect(() => {
    const code = rememberedPrivateCode();
    if (!studio || !code || started.current) return;
    started.current = true;
    forgetPrivateCode();
    void openStudioSignedIn(studio.subdomain, founderPlanPath(code));
  }, [studio]);
  if (studios.isError || (studios.isSuccess && !studio)) {
    return (
      <>
        <h1 className="mb-6 text-3xl font-bold">{t('self_serve.has_studio_title')}</h1>
        <div>
          <Button variant="primary" onClick={() => navigate('/')}>
            {t('platform_welcome.your_studio')}
          </Button>
        </div>
      </>
    );
  }
  return <p role="status">{t('auth.handoff_opening')}</p>;
}

function StartForm({ linkFailed, fromWebsite }: { linkFailed: boolean; fromWebsite: WebsiteStart | null }) {
  const { t, i18n } = useTranslation();
  const language: Language = languageOf(i18n.language);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState(fromWebsite?.email ?? '');
  // The tick is asked once: with the email on opalswift.com, or here for any other email.
  const [newsTicked, setNewsTicked] = useState(false);
  const sameAsWebsite = fromWebsite !== null && email.trim().toLowerCase() === fromWebsite.email.toLowerCase();
  const news: Language | null = sameAsWebsite ? fromWebsite.news : newsTicked ? language : null;
  // Runs out of sight and never holds the button (owner, 30 Dec 2026: "hide it"): a press waits
  // for it. Where it can't run (filters) our server sends the same email.
  const captcha = useCaptcha();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [resent, setResent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const kept = useKeptTyping({
    key: 'create-studio-start',
    values: { firstName, lastName, email, newsTicked },
    restore: (v) => {
      setNewsTicked(v.newsTicked === true);
      setFirstName(v.firstName);
      setLastName(v.lastName);
      setEmail(v.email);
    },
    thisVisitOnly: true,
  });

  const canSend = firstName.trim() !== '' && EMAIL_RE.test(email.trim());

  // Plain-words reason the button is greyed out.
  const missingHint =
    firstName.trim() === ''
      ? 'self_serve.need_first_name'
      : !EMAIL_RE.test(email.trim())
        ? 'self_serve.need_email'
        : sending && captcha.needsTick
          ? 'self_serve.captcha_needed'
          : null;

  // What the form says now, for a send that waited for the check.
  const latest = useRef({ email, firstName, lastName, language, news, canSend });
  latest.current = { email, firstName, lastName, language, news, canSend };

  /** Waits for the check, sends the link and answers where it went; null when nothing was sent. */
  async function send(): Promise<string | null> {
    setSending(true);
    setError(null);
    try {
      const check = await captcha.pass();
      const { canSend: stillRight, ...details } = latest.current;
      if (!stillRight) return null;
      await sendSelfServeConfirmation({ ...details, ...check });
      return details.email.trim().toLowerCase();
    } catch (err) {
      setError(resolveCaughtAuthError(err, t, 'self_serve.error_send'));
      return null;
    } finally {
      setSending(false);
      // A security-check token works once; the next send needs a fresh one.
      captcha.reset();
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canSend || sending) return;
    const to = await send();
    if (!to) return;
    kept.done();
    forgetWebsiteStart();
    setSentTo(to);
    setResent(false);
  }

  async function onResend() {
    if (sending) return;
    if (await send()) setResent(true);
  }

  if (sentTo) {
    return (
      <>
        <h1 className="mb-3 text-3xl font-bold">{t('self_serve.check_email_title')}</h1>
        <p className="mb-2 text-gray-700" role="status">
          {t('self_serve.check_email_body', { email: sentTo })}
        </p>
        <p className="mb-6 text-sm text-gray-700">{t('self_serve.check_spam')}</p>
        {captcha.widget}
        {sending && captcha.needsTick && <p className="mb-3 text-sm text-gray-700" role="status">{t('self_serve.captcha_needed')}</p>}
        <div aria-live="polite" className="mb-3 min-h-5 text-sm">
          {resent && <span>{t('self_serve.resent', { email: sentTo })}</span>}
        </div>
        {error && <p className="mb-3 text-sm text-red-700" role="alert">{error}</p>}
        <div className="flex flex-wrap gap-3">
          <Button variant="primary" disabled={sending} onClick={() => void onResend()}>
            {sending ? t('self_serve.sending') : t('self_serve.resend')}
          </Button>
          <Button variant="outline" disabled={sending} onClick={() => { setSentTo(null); setResent(false); setError(null); }}>
            {t('self_serve.use_other_email')}
          </Button>
        </div>
      </>
    );
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="space-y-4 text-start" noValidate>
      <KeptTyping kept={kept} />
      <h1 className="text-center text-3xl font-bold">{t('self_serve.start_title')}</h1>
      <p className="text-center text-gray-700"><TrialPriceNote /></p>
      {linkFailed && (
        <p className="text-sm text-red-700" role="alert">{t('self_serve.link_failed')}</p>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <label className="block text-sm font-medium" htmlFor="sss-first">{t('self_serve.first_name')}</label>
          <input id="sss-first" className="form-input w-full" autoComplete="given-name" required value={firstName} onChange={(e) => setFirstName(e.target.value)} />
        </div>
        <div className="space-y-2">
          <label className="block text-sm font-medium" htmlFor="sss-last">{t('self_serve.last_name')}</label>
          <input id="sss-last" className="form-input w-full" autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
        </div>
      </div>
      <div className="space-y-2">
        <label className="block text-sm font-medium" htmlFor="sss-email">{t('self_serve.email')}</label>
        <input id="sss-email" type="email" dir="ltr" className="form-input w-full" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} aria-describedby={sameAsWebsite ? 'sss-from-website' : undefined} />
        {sameAsWebsite ? (
          <p id="sss-from-website" className="text-sm text-gray-700">{t('self_serve.email_from_website')}</p>
        ) : (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={newsTicked} onChange={(e) => setNewsTicked(e.target.checked)} />
            <span>{NEWS_CONSENT_WORDING[language]}</span>
          </label>
        )}
      </div>
      {captcha.widget}
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      {missingHint && (
        <p id="sss-hint" className="text-center text-sm text-gray-700" role="status">{t(missingHint)}</p>
      )}
      <div className="text-center">
        <Button type="submit" disabled={sending || !canSend} variant="primary" aria-describedby={missingHint ? 'sss-hint' : undefined}>
          {sending ? t('self_serve.sending') : t('self_serve.send_link')}
        </Button>
      </div>
    </form>
  );
}

function StudioReady({ result, name }: { result: SelfServeStudioResult; name: string }) {
  const { t } = useTranslation();
  const [going, setGoing] = useState(false);
  const address = tenantOrigin(result.subdomain).replace(/^https?:\/\//, '');

  async function goToStudio() {
    setGoing(true);
    await openStudioSignedIn(result.subdomain);
  }

  return (
    <section className="space-y-6 text-start">
      <h1 className="text-center text-3xl font-bold">{t('self_serve.created_title', { name })}</h1>
      <p>
        {t('self_serve.created_body')}{' '}
        <span dir="ltr" className="font-mono">{address}</span>
      </p>
      {result.offerApplied !== undefined && (
        <p role="status">{t(result.offerApplied ? 'self_serve.offer_saved' : 'self_serve.offer_not_saved')}</p>
      )}
      <LegalPackPanel tenantId={result.tenantId} mode="acknowledge" offerUploads />

      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{t('setup_guide.ready_title')}</h2>
        <p>{t('setup_guide.ready_body')}</p>
      </div>
      <div className="text-center">
        <Button onClick={() => void goToStudio()} disabled={going} variant="primary">
          {t('self_serve.go_to_studio')}
        </Button>
      </div>
    </section>
  );
}
