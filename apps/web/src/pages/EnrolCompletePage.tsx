import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { classifyAuthError } from '@/lib/authErrors';
import { useTenant } from '@/hooks/useTenant';
import { Button } from '@/components/ui/button';
import { WaiverStep } from '@/features/enrolment/components/WaiverStep';
import { WaiverSigningConsentTemplateSchema } from '@shared/schemas';
import type { WaiverSigningConsentTemplate } from '@shared/schemas';
import { linkAuthUserToPerson } from '@/features/enrolment/linkAuthUser';
import { JobAfterSignNextStep, JobPayFirstLink } from '@/features/jobs/components/JobAfterSignNextStep';
import { BackToPortalButton } from '@/features/jobs/components/BackToPortalButton';
import { resolveTenantSubdomain } from '@/lib/resolveTenantSubdomain';
import { useCaptcha } from '@/components/captcha/useCaptcha';
import { CheckUnavailableNotice } from '@/components/captcha/CheckUnavailableNotice';
import { sendAuthEmailWithoutCheck } from '@/lib/loginEmailOtp';
import { readerLanguage } from '@/legal/readerLanguage';
import { TenantDB } from '@/lib/db';
import { readFormStudent, type FormStudent } from '@/features/enrolment/lib/formStudent';

type PageState =
  | { kind: 'loading' }
  | { kind: 'link_expired'; email: string }
  | {
    kind: 'ready';
    personId: string;
    offeringId: string;
    template: WaiverSigningConsentTemplate;
    waiverToken: string | null;
    /** Photographer job contract (get-waiver-engagement isJob): continue to the deposit after signing. */
    isJob?: boolean;
    /** Guest link: name and phone of the person the link was sent to. */
    signerPrefill?: { fullName: string | null; phone: string | null };
    /** Who the form is for (a child when a parent signs) and the class. */
    student?: FormStudent;
    className?: string | null;
  }
  | { kind: 'already_signed'; isJob?: boolean }
  | { kind: 'cancelled' }
  | { kind: 'signed'; isJob?: boolean }
  | { kind: 'error'; message: string };

/**
 * EnrolCompletePage — /enrol/complete?engagementId=...&wt=<token>
 *
 * Two auth paths:
 *  1. Guest token path (wt param present): calls get-waiver-engagement Edge
 *     Function with WaiverToken auth — no Supabase session required.
 *  2. Session path (no wt, but active session): uses the existing RPC path for
 *     users who enrolled while already logged in.
 *
 * If neither is present the expired-link UI is shown with a resend form.
 */
export default function EnrolCompletePage() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const [searchParams] = useSearchParams();
  const engagementId = searchParams.get('engagementId') ?? '';
  const waiverToken = searchParams.get('wt') ?? null;

  const [state, setPageState] = useState<PageState>({ kind: 'loading' });
  const [resendEmail, setResendEmail] = useState('');
  const [resendSent, setResendSent] = useState(false);
  const [resendError, setResendError] = useState<string | null>(null);
  const [resendLoading, setResendLoading] = useState(false);
  const captcha = useCaptcha();

  useEffect(() => {
    if (!engagementId) return;
    // Session path needs tenant for the consent template query.
    if (!waiverToken && !tenant) return;

    let cancelled = false;
    // The form is already on the screen and this is a second read (the language or the studio's
    // details changed): if it fails, the form and what was typed in it stay.
    const setState = (next: PageState) =>
      setPageState((now) => (now.kind === 'ready' && (next.kind === 'error' || next.kind === 'link_expired') ? now : next));

    const init = async () => {
      // --- Path 1: guest waiver token (no session required) ---
      if (waiverToken) {
        try {
          const fnUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/get-waiver-engagement`;
          const resp = await fetch(fnUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `WaiverToken ${waiverToken}`,
              apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string,
            },
            body: JSON.stringify({ language: readerLanguage() }),
          });
          const data = await resp.json() as Record<string, unknown>;
          if (cancelled) return;

          if (!resp.ok) {
            if (resp.status === 401) {
              setState({ kind: 'link_expired', email: '' });
            } else if (data.error === 'studio_legal_not_ready') {
              setState({ kind: 'error', message: t('legal.pack.signing_not_ready') });
            } else {
              setState({ kind: 'error', message: (data.error as string) ?? t('common.error') });
            }
            return;
          }

          if (data.alreadySigned) {
            setState(data.isJob === true ? { kind: 'already_signed', isJob: true } : { kind: 'already_signed' });
            return;
          }
          if (data.cancelled)     { setState({ kind: 'cancelled' });      return; }

          const parsedTemplate = WaiverSigningConsentTemplateSchema.safeParse(data.template);
          if (!parsedTemplate.success) {
            console.error('[EnrolCompletePage] invalid waiver template:', parsedTemplate.error);
            setState({ kind: 'error', message: t('pages.enrol_complete.no_active_template') });
            return;
          }

          setState({
            kind: 'ready',
            personId: data.personId as string,
            offeringId: data.offeringId as string,
            template: parsedTemplate.data,
            waiverToken,
            ...(data.isJob === true ? { isJob: true } : {}),
            signerPrefill: readSignerPrefill(data.signerPrefill),
            student: readFormStudent(data.student),
            className: typeof data.className === 'string' ? data.className : null,
          });
        } catch (err) {
          if (cancelled) return;
          console.error('[EnrolCompletePage] waiver token init failed:', err);
          setState({ kind: 'error', message: t('common.error') });
        }
        return;
      }

      // --- Path 2: session-based (user logged in) ---
      const { data: sessionData } = await supabase.auth.getSession();
      const session = sessionData?.session;
      if (cancelled) return;

      if (!session?.user) {
        setState({ kind: 'link_expired', email: '' });
        return;
      }

      try {
        const { data: personIdToLink } = await supabase.rpc('get_engagement_person_id', {
          p_engagement_id: engagementId,
        });
        if (personIdToLink) {
          await linkAuthUserToPerson(personIdToLink as string);
        }
      } catch (linkErr) {
        console.warn('[EnrolCompletePage] person linking failed:', linkErr);
      }
      if (cancelled) return;

      const { data: engagementRows, error: engError } = await supabase.rpc(
        'get_pending_waiver_engagement',
        { p_engagement_id: engagementId },
      );
      if (cancelled) return;

      if (engError || !engagementRows?.length) {
        setState({ kind: 'error', message: t('pages.enrol_complete.engagement_not_found') });
        return;
      }

      const eng = engagementRows[0] as {
        person_id: string;
        offering_id: string;
        current_status: string;
      };

      if (eng.current_status === 'active') {
        // A paid place kept past its deadline without a form is active too: it still opens the form.
        const { data: kept } = await TenantDB.selectFor('engagements', tenant!)
          .select('form_missing_since')
          .eq('id', engagementId)
          .maybeSingle();
        if (cancelled) return;
        if (!(kept as { form_missing_since?: string | null } | null)?.form_missing_since) {
          setState({ kind: 'already_signed' });
          return;
        }
      }
      if (eng.current_status === 'cancelled') { setState({ kind: 'cancelled' });      return; }

      // The active form for this participant (child or adult health declaration by age).
      const { data: templateRow, error: tmplError } = await supabase
        .rpc('pick_active_consent_template', {
          p_tenant_id: tenant!.id,
          p_person_id: eng.person_id,
          p_language: readerLanguage(),
        })
        .maybeSingle();
      if (cancelled) return;

      if (tmplError || !templateRow) {
        setState({ kind: 'error', message: t('pages.enrol_complete.no_active_template') });
        return;
      }

      const parsedTemplate = WaiverSigningConsentTemplateSchema.safeParse(templateRow);
      if (!parsedTemplate.success) {
        setState({ kind: 'error', message: t('pages.enrol_complete.no_active_template') });
        return;
      }

      // Who the form is for, so a parent sees the child's name and the child fields.
      const { data: personRow } = await TenantDB.selectFor('people', tenant!)
        .select('name, date_of_birth')
        .eq('id', eng.person_id)
        .maybeSingle();
      if (cancelled) return;
      const person = personRow as { name: string | null; date_of_birth: string | null } | null;

      setState({
        kind: 'ready',
        personId: eng.person_id,
        offeringId: eng.offering_id,
        template: parsedTemplate.data,
        waiverToken: null,
        student: readFormStudent(person ? { name: person.name, dateOfBirth: person.date_of_birth } : null),
      });
    };

    void init();
    return () => {
      cancelled = true;
    };
  }, [engagementId, tenant, waiverToken, t]);

  const handleResend = async () => {
    if (!resendEmail.trim() || (!captcha.ready && !captcha.unavailable)) return;
    setResendLoading(true);
    setResendError(null);
    try {
      const redirectTo = `${window.location.origin}/auth/callback?pendingWaiverEngagementId=${encodeURIComponent(engagementId)}`;
      const subdomain = resolveTenantSubdomain() ?? '';
      // The check can't load on this network (filters): our server sends the same email.
      const { error } = !captcha.token && captcha.unavailable
        ? await sendAuthEmailWithoutCheck({ kind: 'client', email: resendEmail.trim(), redirectTo, subdomain })
        : await supabase.auth.signInWithOtp({
            email: resendEmail.trim(),
            options: {
              emailRedirectTo: redirectTo,
              // A new account belongs to this studio (the database refuses one without a studio).
              data: { subdomain },
              ...captcha.authOptions(),
            },
          });
      captcha.reset();
      // The site's hourly email cap: say so, rather than "sent" for an email that never went.
      if (error && classifyAuthError(error.message) === 'email_limit') {
        setResendError(t('errors.email_limit'));
        return;
      }
      setResendSent(true);
    } catch {
      setResendSent(true);
    } finally {
      setResendLoading(false);
    }
  };

  if (!engagementId) {
    return (
      <PageShell>
        <ErrorCard message={t('pages.enrol_complete.missing_id')} />
      </PageShell>
    );
  }

  if (state.kind === 'loading') {
    return (
      <PageShell>
        <div className="text-center">
          <div className="w-10 h-10 border-4 border-gray-200 border-t-primary rounded-full animate-spin mx-auto mb-4" />
          <p className="text-gray-600">{t('common.loading')}</p>
        </div>
      </PageShell>
    );
  }

  if (state.kind === 'link_expired') {
    return (
      <PageShell>
        <div className="space-y-5">
          <div className="rounded-lg border-2 border-amber-400 bg-amber-50 p-5">
            <h2 className="text-base font-bold text-amber-900 mb-2">
              {t('pages.enrol_complete.link_expired_heading')}
            </h2>
            <p className="text-sm text-amber-800">
              {t('pages.enrol_complete.link_expired_body')}
            </p>
          </div>

          {!resendSent ? (
            <div className="space-y-3">
              <label className="block text-sm font-medium text-gray-700">
                {t('pages.enrol_complete.your_email_label')}
              </label>
              <input
                type="email"
                className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                value={resendEmail}
                onChange={(e) => setResendEmail(e.target.value)}
                placeholder={t('pages.enrol_complete.email_placeholder')}
                onKeyDown={(e) => { if (e.key === 'Enter') void handleResend(); }}
              />
              {captcha.widget}
              {captcha.unavailable && <CheckUnavailableNotice />}
              {resendError && <p className="text-sm text-red-700" role="alert">{resendError}</p>}
              <Button
                type="button"
                variant="primary"
                onClick={() => void handleResend()}
                disabled={!resendEmail.trim() || resendLoading || (!captcha.ready && !captcha.unavailable)}
                className="w-full"
              >
                {resendLoading ? t('common.loading') : t('pages.enrol_complete.resend_btn')}
              </Button>
            </div>
          ) : (
            <div className="rounded-lg border border-green-300 bg-green-50 p-4 text-sm text-green-800">
              <p className="font-semibold mb-1">{t('pages.enrol_complete.resend_sent_heading')}</p>
              <p>{t('pages.enrol_complete.resend_sent_body')}</p>
            </div>
          )}
        </div>
      </PageShell>
    );
  }

  // Job contracts continue to the deposit (or the client portal), falling back
  // to the way back to the portal; dance waivers keep the dashboard button
  // exactly as before.
  const dashboardButton = (
    <Button type="button" variant="primary" onClick={() => { window.location.href = '/dashboard'; }} className="w-full">
      {t('pages.enrol_complete.go_to_dashboard')}
    </Button>
  );
  const nextStep = (isJob: boolean | undefined) =>
    isJob && waiverToken ? (
      <JobAfterSignNextStep
        engagementId={engagementId}
        waiverToken={waiverToken}
        fallback={<BackToPortalButton variant="primary" />}
      />
    ) : (
      dashboardButton
    );

  if (state.kind === 'already_signed') {
    return (
      <PageShell>
        <div className="text-center space-y-4">
          <div className="text-5xl">✅</div>
          <h2 className="text-lg font-semibold">{t('pages.enrol_complete.already_signed_heading')}</h2>
          <p className="text-gray-600">{t('pages.enrol_complete.already_signed_body')}</p>
          {nextStep(state.isJob)}
        </div>
      </PageShell>
    );
  }

  if (state.kind === 'cancelled') {
    return (
      <PageShell>
        <div className="text-center space-y-4">
          <div className="text-5xl">❌</div>
          <h2 className="text-lg font-semibold">{t('pages.enrol_complete.cancelled_heading')}</h2>
          <p className="text-gray-600">{t('pages.enrol_complete.cancelled_body')}</p>
          <Button type="button" variant="secondary" onClick={() => { window.location.href = '/classes'; }} className="w-full">
            {t('pages.enrol_complete.browse_classes')}
          </Button>
        </div>
      </PageShell>
    );
  }

  if (state.kind === 'signed') {
    return (
      <PageShell>
        <div className="text-center space-y-4">
          <div className="text-5xl">✅</div>
          <h2 className="text-lg font-semibold">{t('pages.enrol_complete.signed_heading')}</h2>
          <p className="text-gray-600">{t('pages.enrol_complete.signed_body')}</p>
          {nextStep(state.isJob)}
        </div>
      </PageShell>
    );
  }

  if (state.kind === 'error') {
    return (
      <PageShell>
        <ErrorCard message={state.message} />
      </PageShell>
    );
  }

  // state.kind === 'ready'
  return (
    <PageShell>
      <div className="space-y-4">
        <p className="text-sm text-gray-600">
          {t('pages.enrol_complete.sign_prompt')}
        </p>
        {state.isJob && state.waiverToken && (
          <JobPayFirstLink engagementId={engagementId} waiverToken={state.waiverToken} />
        )}
        <WaiverStep
          personId={state.personId}
          template={state.template}
          offeringId={state.offeringId}
          waiverToken={state.waiverToken ?? undefined}
          isJobContract={state.isJob === true}
          guestSignerPrefill={state.signerPrefill}
          studentName={state.student?.name ?? undefined}
          studentDateOfBirth={state.student?.dateOfBirth ?? undefined}
          className={state.className ?? undefined}
          isMinorStudent={state.student?.isMinor ?? false}
          onComplete={() => setPageState(state.isJob ? { kind: 'signed', isJob: true } : { kind: 'signed' })}
          onPrevious={() => { /* no back on standalone page */ }}
          canGoBack={false}
        />
      </div>
    </PageShell>
  );
}

/** Name and phone only from the guest-link response; anything else is ignored. */
function readSignerPrefill(raw: unknown): { fullName: string | null; phone: string | null } | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : null);
  return { fullName: str(r.full_name), phone: str(r.phone) };
}

function PageShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="min-h-screen bg-gray-50 flex items-start justify-center pt-10 px-4 pb-16">
      <div className="w-full max-w-xl">
        <h1 className="text-2xl font-bold text-gray-900 mb-6">
          {t('pages.enrol_complete.page_title')}
        </h1>
        {children}
      </div>
    </div>
  );
}

function ErrorCard({ message }: { message: string }) {
  const { t } = useTranslation();
  return (
    <div className="rounded-lg border-2 border-red-400 bg-red-50 p-5 space-y-3">
      <p className="text-sm text-red-800">{message}</p>
      <Button type="button" variant="secondary" onClick={() => { window.location.href = '/'; }}>
        {t('accessibility.go_home')}
      </Button>
    </div>
  );
}
