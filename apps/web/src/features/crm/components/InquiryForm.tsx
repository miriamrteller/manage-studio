import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { lazyPage as lazy } from '@/lib/lazyPage';
import { useSearchParams } from 'react-router-dom';
import { useLeadFormInvite } from '../hooks/useLeadFormInvite';
import { useTranslation } from 'react-i18next';
import { ConsentCheckboxes } from '@/components/legal/ConsentCheckboxes';
import { PrivacyNotice } from '@/components/PrivacyNotice';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { PoweredByOpalSwift } from '@/components/PoweredByOpalSwift';
import { useCaptcha } from '@/components/captcha/useCaptcha';
import { CheckUnavailableNotice } from '@/components/captcha/CheckUnavailableNotice';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useTenant } from '@/hooks/useTenant';
import { useFillWhenEmpty, useSignedInPrefill } from '@/hooks/useSignedInPrefill';
import { CONSENT_WORDING_VERSION, MARKETING_KINDS, consentWording, type ConsentState } from '@/legal/consents';
import { useLegalLang } from '@/legal/useLegalDocument';
import { supabase } from '@/lib/supabase';
import { resolveTenantSubdomain } from '@/lib/resolveTenantSubdomain';
import { readInquiryTags } from '../lib/inquiryTags';
import {
  EMPTY_LEAD_FORM,
  asksForTrial,
  builtinSetting,
  formText,
  leadContactProblem,
  missingBuiltins,
  orderedFields,
  validateLeadAnswers,
  type FormTextKey,
  type LeadContactProblem,
  type NamedFormPublic,
} from '@shared/index';
import { useLeadFormQuestions } from '../hooks/useLeadFormQuestions';
import { LeadQuestionFields } from './LeadQuestionFields';
import { EditThisFormLink } from './EditThisFormLink';
import { useBookableOfferings } from '@/features/home/useBookableOfferings';
import { pickText, type Language } from '@shared/i18n/languages';
// Only after "Yes" to a free trial: the signing step loads then, not with the form.
const TrialWaiver = lazy(() => import('./TrialWaiver').then((m) => ({ default: m.TrialWaiver })));

/**
 * Public enquiry form — the "website" capture channel, and via ?src= tags the
 * landing spot for every social capture link (Instagram bio, WhatsApp status,
 * LinkedIn) — docs/plans/crm-lead-capture-channels.md. Rendered on /inquire
 * and, without the app chrome, on /embed/inquire (iframe on the studio's own
 * site). Posts to the public crm-lead-capture edge function; no login.
 *
 * Spam: hidden `website` honeypot, a time trap (elapsedMs), Turnstile when
 * VITE_TURNSTILE_SITE_KEY is set (checked server-side), the server's spam
 * check on the name and message, and the server's rate limit. Marketing opt-ins
 * are never pre-ticked and are sent separately from the source/campaign tags.
 */
export function InquiryForm({
  embedded = false,
  namedForm = null,
}: {
  embedded?: boolean;
  /** A named form (/f/<slug>): its own title, intro, image, question subset and class/package. */
  namedForm?: NamedFormPublic | null;
}) {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const { src, campaign } = readInquiryTags(searchParams);
  const captcha = useCaptcha();
  // "Enquire" on a package (price on request, or not bookable online): /inquire?package=<id>.
  // The package is filled in from the studio's own list; an unknown id is ignored.
  const packageParam = namedForm ? null : searchParams.get('package');
  const { offerings: packages } = useBookableOfferings(Boolean(packageParam));
  const aboutPackage = packageParam ? (packages.find((o) => o.id === packageParam) ?? null) : null;

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  // Signed in: start from what OpalSwift already knows (only empty fields; still editable).
  const known = useSignedInPrefill();
  useFillWhenEmpty(known.name, setName);
  useFillWhenEmpty(known.email, setEmail);
  useFillWhenEmpty(known.phone, setPhone);
  const [message, setMessage] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [marketing, setMarketing] = useState<ConsentState>({});
  const lang = useLegalLang();
  const tenant = useTenant();
  // An admin's "Send form" link: start with the name and email they typed.
  const invite = useLeadFormInvite(tenant?.id);
  useEffect(() => {
    if (!invite.prefill) return;
    const { name: invitedName, email: invitedEmail } = invite.prefill;
    setName((v) => v || invitedName);
    setEmail((v) => v || invitedEmail);
  }, [invite.prefill]);
  // The class example only for studios that teach classes; a general one for everyone else.
  // The Classes tick decides, never the skin (audit N1).
  const teachesClasses = tenant?.profile?.teachesClasses ?? true;
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error' | 'captcha' | 'answers' | 'spam' | 'own_email' | LeadContactProblem>('idle');

  // Embedded on a studio's own website: once sent, show the thank-you at the
  // top and tell the host page, so it can scroll the form back into view
  // (otherwise the visitor is left looking at blank space below it).
  useEffect(() => {
    if (status !== 'sent' || !embedded) return;
    window.scrollTo(0, 0);
    if (window.parent !== window) {
      window.parent.postMessage({ type: 'opalswift:form-sent' }, '*');
    }
  }, [status, embedded]);
  // Time trap: when the form first showed (the server ignores enquiries sent within seconds).
  const [shownAt] = useState(() => Date.now());
  const { questions, config = EMPTY_LEAD_FORM, loading: questionsLoading } = useLeadFormQuestions(namedForm?.question_keys ?? null);
  // The studio's own words where it changed them (Lead forms > Edit form), else ours.
  const words = (key: FormTextKey, fallback: string) => formText(config, key, lang) ?? fallback;
  const phoneSetting = builtinSetting(config, 'phone');
  const messageSetting = builtinSetting(config, 'message');
  // A form made for one class or package starts with it chosen.
  const [answers, setAnswers] = useState<Record<string, unknown>>(() =>
    namedForm?.offering_id ? { class_interest: namedForm.offering_id } : {},
  );
  // A link can choose answers for the form: /f/trial?c_cls=2 starts with the third class
  // chosen (owner, 29 Nov 2026: each class on the studio's website books its own trial).
  // Select questions only, a real answer only, and never over what the person picked.
  const [linkRead, setLinkRead] = useState(false);
  useEffect(() => {
    if (tenant && !questionsLoading) setLinkRead(true);
    const fromLink = answersFromLink(questions, searchParams);
    if (Object.keys(fromLink).length === 0) return;
    setAnswers((current) => {
      const next = { ...current };
      for (const [key, value] of Object.entries(fromLink)) {
        const now = next[key];
        if (now === undefined || now === '' || (Array.isArray(now) && now.length === 0)) next[key] = value;
      }
      return next;
    });
  }, [questions, searchParams, tenant, questionsLoading]);
  const [invalid, setInvalid] = useState<string[]>([]);
  // A free trial is confirmed by email, and a form with no phone box asks only for one.
  const emailNeeded = builtinSetting(config, 'email').required || asksForTrial(questions, answers);
  const emailWrong = status === 'email_required' || status === 'email_invalid' || status === 'contact_required';
  const phoneWrong = status === 'phone_invalid' || status === 'contact_required';
  // "Yes" to a trial question: sign the studio's form next, which books the free trial.
  const [trial, setTrial] = useState<{ token: string | null; booked: boolean } | null>(null);

  // Contact details OpalSwift filled in itself are not typing.
  const filledIn = {
    name: known.name || invite.prefill?.name || '',
    email: known.email || invite.prefill?.email || '',
    phone: known.phone,
  };
  // Written answers can be about health, so only the answers picked from a list are kept.
  const listQuestions = questions.filter((q) => q.type === 'select' || q.type === 'multi_select').map((q) => q.key);
  /** Typed on an earlier visit: sending it straight away is not a robot being fast. */
  const putBack = useRef(false);
  const kept = useKeptTyping<Record<string, unknown>>({
    key: `enquiry:${namedForm?.slug ?? ''}`,
    values: {
      name: name === filledIn.name ? '' : name,
      email: email === filledIn.email ? '' : email,
      phone: phone === filledIn.phone ? '' : phone,
      message,
      ...Object.fromEntries(listQuestions.map((key) => [`answer:${key}`, answers[key]])),
    },
    restore: (v) => {
      putBack.current = true;
      setName(String(v.name || filledIn.name));
      setEmail(String(v.email || filledIn.email));
      setPhone(String(v.phone || filledIn.phone));
      setMessage(String(v.message ?? ''));
      setAnswers((current) => ({ ...current, ...Object.fromEntries(listQuestions.map((key) => [key, v[`answer:${key}`]])) }));
    },
    // The studio's questions and the answers named in the link come first.
    ready: linkRead,
    thisVisitOnly: true,
  });

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || status === 'sending') return;
    // A phone number or an email, so the studio can always reply (the server checks the same way).
    const contactProblem = leadContactProblem({ email, phone: phoneSetting.enabled ? phone : '' }, emailNeeded);
    if (contactProblem) {
      setStatus(contactProblem);
      return;
    }
    const checked = validateLeadAnswers(questions, answers);
    const missing = missingBuiltins(config, { phone, message });
    setInvalid([...missing, ...checked.invalid]);
    if (!checked.ok || missing.length > 0) {
      setStatus('answers');
      return;
    }
    if (!captcha.ready && !captcha.unavailable) {
      setStatus('captcha');
      return;
    }
    setStatus('sending');
    try {
      const { data, error } = await supabase.functions.invoke('crm-lead-capture', {
        body: {
          tenantSubdomain: resolveTenantSubdomain(),
          name: name.trim(),
          email: email.trim() || null,
          phone: phoneSetting.enabled ? phone.trim() || null : null,
          message: messageSetting.enabled ? message.trim() || null : null,
          src,
          campaign,
          captchaToken: captcha.token,
          checkUnavailable: captcha.unavailable,
          answers: questions.length > 0 ? pickAnswers(answers, questions.map((q) => q.key)) : null,
          formSlug: namedForm?.slug ?? null,
          packageId: aboutPackage?.id ?? null,
          invite: invite.token,
          website: honeypot || null,
          elapsedMs: putBack.current ? null : Date.now() - shownAt,
          marketingConsent: marketingPayload(marketing, lang, tenant?.name),
          lang,
        },
      });
      if (error || (data && typeof data === 'object' && 'error' in data)) {
        captcha.reset();
        const body = await errorBodyFrom(error, data);
        const fields = invalidFieldsFrom(body);
        if (fields.length > 0) {
          setInvalid(fields);
          setStatus('answers');
          return;
        }
        setStatus(
          refusedAsSpam(body) ? 'spam' : refusedAsOwnEmail(body) ? 'own_email' : (contactRefusal(body) ?? 'error'),
        );
        return;
      }
      kept.done();
      setTrial(readTrial(data));
      setStatus('sent');
    } catch {
      captcha.reset();
      setStatus('error');
    }
  };

  const namedTitle = namedForm ? pickText({ en: namedForm.title_en, he: namedForm.title_he }, lang) : null;
  const namedIntro = namedForm ? pickText({ en: namedForm.intro_en, he: namedForm.intro_he }, lang) : null;
  const wrapper = embedded ? 'w-full max-w-lg mx-auto p-4 space-y-6' : 'max-w-lg mx-auto py-8 px-4 space-y-6';

  if (status === 'sent') {
    return (
      <div className={`${wrapper} text-center`}>
        <h1 className="text-2xl font-bold" dir="auto">
          {words('sent_title', t('pages.crm.inquire.sent_title'))}
        </h1>
        <p role="status" dir="auto">
          {words('sent_message', t('pages.crm.inquire.sent_message'))}
        </p>
        {trial?.token && (
          <div className="card border p-4">
            <Suspense fallback={<p role="status">{t('common.loading')}</p>}>
              <TrialWaiver token={trial.token} />
            </Suspense>
          </div>
        )}
        {trial && !trial.token && trial.booked && (
          <p data-testid="trial-booked">{t('pages.crm.trial.booked_body')}</p>
        )}
      </div>
    );
  }

  const fields = orderedFields(config, [...questions.filter((q) => q.trial), ...questions.filter((q) => !q.trial)].map((q) => q.key));
  const phoneMissing = invalid.includes('phone');
  const phoneBox = (
    <div key="phone">
      <label htmlFor="inquire-phone" className="block text-sm font-medium mb-1" dir="auto">
        {words('phone', t('pages.crm.inquire.phone'))}
        {phoneSetting.required && ' *'}
      </label>
      <input
        id="inquire-phone"
        placeholder={formText(config, 'phone_placeholder', lang) ?? undefined}
        type="tel"
        autoComplete="tel"
        required={phoneSetting.required}
        aria-invalid={phoneMissing || phoneWrong || undefined}
        aria-describedby={phoneMissing ? 'inquire-phone-error' : phoneWrong ? 'inquire-contact-error' : undefined}
        className="w-full border rounded px-3 py-2"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
      />
      {phoneMissing && (
        <p id="inquire-phone-error" className="text-xs text-destructive mt-1">
          {t('pages.crm.inquire.answer_required')}
        </p>
      )}
    </div>
  );
  const emailBox = (
    <div key="email">
      <label htmlFor="inquire-email" className="block text-sm font-medium mb-1" dir="auto">
        {words('email', t('pages.crm.inquire.email'))}
        {emailNeeded && ' *'}
      </label>
      <input
        id="inquire-email"
        placeholder={formText(config, 'email_placeholder', lang) ?? undefined}
        type="email"
        required={emailNeeded}
        aria-invalid={emailWrong || undefined}
        aria-describedby={emailWrong ? 'inquire-contact-error' : undefined}
        autoComplete="email"
        className="w-full border rounded px-3 py-2"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
    </div>
  );

  return (
    <div className={wrapper}>
      {/* Signed-in admins of this studio only; never inside a studio's own website. */}
      {!embedded && <EditThisFormLink />}
      <div className="space-y-2">
        {namedForm?.image_url && (
          <img src={namedForm.image_url} alt="" className="w-full max-h-56 object-cover rounded" loading="lazy" />
        )}
        <h1 className="text-2xl font-bold" dir="auto">
          {namedTitle ||
            formText(config, 'title', lang) ||
            (embedded && tenant?.name ? t('pages.crm.inquire.embed_title', { studio: tenant.name }) : t('pages.crm.inquire.title'))}
        </h1>
        <p className="text-sm text-muted-foreground whitespace-pre-line" dir="auto">
          {namedIntro || words('subtitle', t('pages.crm.inquire.subtitle'))}
        </p>
        {aboutPackage && (
          <p className="text-sm font-medium" dir="auto" data-testid="enquiry-package">
            {t('pages.crm.inquire.about_package', { name: aboutPackage.name })}
          </p>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-4" aria-label={t('pages.crm.inquire.title')}>
        <KeptTyping kept={kept} />
        {fields.map(
          (key) => {
            if (key === 'name') {
              return (
                <div key={key}>
                  <label htmlFor="inquire-name" className="block text-sm font-medium mb-1" dir="auto">
                    {words('name', t('pages.crm.inquire.name'))} *
                  </label>
                  <input
                    id="inquire-name"
                    placeholder={formText(config, 'name_placeholder', lang) ?? undefined}
                    required
                    autoComplete="name"
                    className="w-full border rounded px-3 py-2"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
              );
            }
            // How to reach them: phone and email together, where the first of them comes in the
            // studio's order. A phone number, an email or both.
            if (key === 'email' || key === 'phone') {
              const pair = fields.filter((f) => f === 'email' || f === 'phone');
              if (pair[0] !== key) return null;
              if (pair.length === 1) return emailBox;
              return (
                <fieldset key="reach" className="space-y-2" aria-describedby={emailNeeded ? undefined : 'inquire-reach-hint'}>
                  <legend className="block text-sm font-medium">{t('pages.crm.inquire.reach')} *</legend>
                  {!emailNeeded && (
                    <p id="inquire-reach-hint" className="text-xs text-muted-foreground">
                      {t(phoneSetting.required ? 'pages.crm.inquire.reach_hint_phone' : 'pages.crm.inquire.reach_hint')}
                    </p>
                  )}
                  <div className="grid gap-3 sm:grid-cols-2">{pair.map((f) => (f === 'phone' ? phoneBox : emailBox))}</div>
                </fieldset>
              );
            }
            if (key === 'message') {
              const bad = invalid.includes('message');
              return (
                <div key={key}>
                  <label htmlFor="inquire-message" className="block text-sm font-medium mb-1" dir="auto">
                    {words('message', t('pages.crm.inquire.message'))}
                    {messageSetting.required && ' *'}
                  </label>
                  <textarea
                    id="inquire-message"
                    rows={4}
                    required={messageSetting.required}
                    aria-invalid={bad || undefined}
                    aria-describedby={bad ? 'inquire-message-error' : undefined}
                    className="w-full border rounded px-3 py-2"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder={words(
                      'message_placeholder',
                      t(teachesClasses ? 'pages.crm.inquire.message_placeholder_classes' : 'pages.crm.inquire.message_placeholder'),
                    )}
                  />
                  {bad && (
                    <p id="inquire-message-error" className="text-xs text-destructive mt-1">
                      {t('pages.crm.inquire.answer_required')}
                    </p>
                  )}
                </div>
              );
            }
            const question = questions.find((q) => q.key === key);
            if (!question) return null;
            return (
              <LeadQuestionFields
                key={key}
                questions={[question]}
                values={answers}
                invalid={invalid}
                lang={lang}
                onChange={(k, value) => setAnswers((prev) => ({ ...prev, [k]: value }))}
                requiredHint={t('pages.crm.inquire.answer_required')}
                invalidHint={t('pages.crm.inquire.answer_invalid')}
              />
            );
          },
        )}
        {/* Honeypot — off-screen for humans, irresistible to bots. */}
        <div className="sr-only" aria-hidden="true">
          <label htmlFor="inquire-website">Website</label>
          <input
            id="inquire-website"
            tabIndex={-1}
            autoComplete="off"
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
          />
        </div>

        {status === 'error' && (
          <div className="alert-error" role="alert">
            {t('pages.crm.inquire.error')}
          </div>
        )}
        {(emailWrong || phoneWrong) && (
          <div id="inquire-contact-error" className="alert-error" role="alert">
            {t(CONTACT_ERRORS[status as LeadContactProblem])}
          </div>
        )}
        {status === 'spam' && (
          <div className="alert-error" role="alert">
            {t('pages.crm.inquire.spam_error')}
          </div>
        )}
        {status === 'own_email' && (
          <div className="alert-error" role="alert">
            {t('pages.crm.inquire.own_email_error')}
          </div>
        )}
        {status === 'answers' && invalid.length > 0 && (
          <div className="alert-error" role="alert">
            {t('pages.crm.inquire.answers_error')}
          </div>
        )}
        {status === 'captcha' && !captcha.ready && (
          <div className="alert-error" role="alert">
            {t('common.captcha_needed')}
          </div>
        )}

        <ConsentCheckboxes
          legend={t('legal.consents.marketing_legend')}
          kinds={MARKETING_KINDS}
          value={marketing}
          onChange={setMarketing}
          lang={lang}
          vars={{ studio: tenant?.name }}
        />

        <PrivacyNotice purpose="enquiry" />

        {captcha.widget}
        {captcha.unavailable && <CheckUnavailableNotice />}

        <Button type="submit" variant="primary" disabled={status === 'sending'}>
          {status === 'sending' ? t('common.loading') : words('submit', t('pages.crm.inquire.submit'))}
        </Button>
      </form>

      {/* On the studio's own pages the page footer carries it; an embedded form has no footer. */}
      {embedded && <PoweredByOpalSwift className="text-center text-muted-foreground" />}
    </div>
  );
}

/** Only the answers to questions on this form (a pre-chosen class the form doesn't ask about is the server's to apply). */
function pickAnswers(answers: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(answers).filter(([k]) => keys.includes(k)));
}

/** The server's JSON answer when it refused the enquiry (read once: the body is a stream). */
export async function errorBodyFrom(error: unknown, data: unknown): Promise<unknown> {
  if (data && typeof data === 'object' && 'error' in data) return data;
  const context = (error as { context?: { json?: () => Promise<unknown> } } | null)?.context;
  if (context && typeof context.json === 'function') {
    try {
      return await context.json();
    } catch {
      return null;
    }
  }
  return null;
}

/** Question keys the server refused (400 invalid_answers), if that is why it failed. */
function invalidFieldsFrom(body: unknown): string[] {
  return body && typeof body === 'object' && (body as { error?: unknown }).error === 'invalid_answers'
    ? ((body as { fields?: unknown }).fields as string[] | undefined)?.filter((f) => typeof f === 'string') ?? []
    : [];
}

/** The server's spam check refused it (422 looks_like_spam). */
export function refusedAsSpam(body: unknown): boolean {
  return !!body && typeof body === 'object' && (body as { error?: unknown }).error === 'looks_like_spam';
}

/** What each missing or wrong contact detail says. */
const CONTACT_ERRORS: Record<LeadContactProblem, string> = {
  contact_required: 'pages.crm.inquire.contact_required_error',
  email_required: 'pages.crm.inquire.email_required_error',
  email_invalid: 'pages.crm.inquire.email_required_error',
  phone_invalid: 'pages.crm.inquire.phone_invalid_error',
};

/** The server refused the contact details (400): which problem, or null for another reason. */
export function contactRefusal(body: unknown): LeadContactProblem | null {
  const code = body && typeof body === 'object' ? (body as { error?: unknown }).error : null;
  return typeof code === 'string' && code in CONTACT_ERRORS ? (code as LeadContactProblem) : null;
}

/** Sent with the studio's own email (422 own_studio_email): someone at the studio trying the form. */
export function refusedAsOwnEmail(body: unknown): boolean {
  return !!body && typeof body === 'object' && (body as { error?: unknown }).error === 'own_studio_email';
}

function marketingPayload(state: ConsentState, lang: Language, studio?: string) {
  const items = MARKETING_KINDS.filter((kind) => state[kind] === true).map((kind) => ({
    kind,
    wording: consentWording(kind, lang, { studio }),
  }));
  return items.length > 0 ? { version: CONSENT_WORDING_VERSION, items } : null;
}

/** The free trial part of crm-lead-capture's answer, if any. */
function readTrial(data: unknown): { token: string | null; booked: boolean } | null {
  if (!data || typeof data !== 'object') return null;
  const trial = (data as { trial?: unknown }).trial;
  if (!trial || typeof trial !== 'object') return null;
  const tr = trial as { token?: unknown; booked?: unknown };
  return { token: typeof tr.token === 'string' && tr.token ? tr.token : null, booked: tr.booked === true };
}

/**
 * Choice answers named in the link (?c_cls=2, or ?c_cls=1,2 for several classes): only questions
 * on this form, only real answers. A question that takes several answers gets a list.
 */
export function answersFromLink(
  questions: Array<{ key: string; type: string; options: Array<{ value: string }> }>,
  params: URLSearchParams,
): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const q of questions) {
    const raw = params.get(q.key)?.trim();
    if (!raw) continue;
    if (q.type === 'select') {
      if (q.options.some((o) => o.value === raw)) out[q.key] = raw;
    } else if (q.type === 'multi_select') {
      const values = [...new Set(raw.split(',').map((v) => v.trim()))].filter((v) => q.options.some((o) => o.value === v));
      if (values.length > 0) out[q.key] = values;
    }
  }
  return out;
}
