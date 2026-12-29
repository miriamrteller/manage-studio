import { wordIdFor } from '@shared/config/studio-words';
import { realLoginEmail } from '@shared/studioLogin';
import { forgetPrivateCode, rememberedPrivateCode } from '@/features/self-serve/privateOfferCode';
import { StudioWordField } from '@/features/settings/components/StudioWordField';
import { TrialPriceNote } from '@/features/platform/components/TrialPriceNote';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { COLOUR_PRESETS, ColourPresets } from '@/components/colour/ColourPresets';
import { LOGO_ACCEPT, MAX_LOGO_BYTES, prepareLogoFile, uploadTenantLogo } from '@/lib/tenantLogoUpload';
import { Alert } from '@/components/ui/alert';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { supabase } from '@/lib/supabase';
import { tenantOrigin } from '@/lib/tenantUrl';
import {
  createStudio,
  resendOwnerInvite,
  STUDIO_INVOICING_OPTIONS,
  type OwnerInviteStatus,
  type StudioInvoicingProvider,
  type StudioPaymentProvider,
  type StudioSetupResult,
} from '../services/studioSetupService';
import {
  defaultStudioLanguage,
  INITIAL_FORM,
  suggestSubdomain,
  monthlyFeesForFlow,
  healthDeclarationFor,
  profileDefaultsFor,
  toSetupRequest,
  type StudioSetupForm,
} from '../lib/studioSetupForm';
import { useLiveSkins } from '@/features/skins/useSkins';
import { clearSignupFrom, fieldFromSearch, signupFieldSearch, signupFromTag, skinColours, usePageSearch, wizardFieldOptions } from '@/features/skins/wizardFields';
import { invoicingOptionsFor, invoicingPairsWithPayment, isHiddenInvoicingProvider } from '@shared/providerPairing';
import {
  PaymentProviderChoice,
  providerForMonthlyAnswer,
  type ChoosablePaymentProvider,
} from '@/features/settings/components/PaymentProviderChoice';
import {
  CHOICE_GROUP,
  CHOICE_LEGEND,
  CHOICE_NESTED,
  CHOICE_NOTE,
  CHOICE_RADIO,
  CHOICE_ROW,
} from '@/features/settings/components/choiceStyles';

import { platformTermsVersion } from '@/legal/acceptance';
import { LegalPackPanel } from '@/components/legal/LegalPackPanel';
import { TurnstileWidget } from '@/components/captcha/TurnstileWidget';
import { CheckUnavailableNotice } from '@/components/captcha/CheckUnavailableNotice';
import { ProviderLimits } from '@/components/providers/ProviderLimits';
import { providerLimitKeys } from '@/lib/providerLimits';
import { useTakbullLaunched } from '@/lib/takbullLaunch';
import { cardOnboardingShown } from '@shared/cardOnboarding';
import { isDevSite } from '@/lib/devStudioPicker';
import { CardPaymentsWayChoice } from '@/features/card-payments/CardPaymentsWayChoice';
import { rememberCardPaymentsWanted } from '@/features/card-payments/useCardPayments';
import {
  createSelfServeStudio,
  turnstileSiteKey,
  type SelfServeStudioResult,
} from '@/features/self-serve/selfServeSignup';
import { friendlyError } from '@/lib/userError';
import { LIVE_LANGUAGES, languageInfo, languageOf, type Language } from '@shared/i18n/languages';

const SUBDOMAIN_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;
const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const OPERATOR_STEPS = ['studio', 'type', 'payments', 'look', 'owner', 'review'] as const;
/** Self-serve: the owner is the signed-in account, and the address comes after the look. */
const SELF_SERVE_STEPS = ['studio', 'type', 'payments', 'look', 'address', 'review'] as const;
type Step = (typeof OPERATOR_STEPS)[number] | (typeof SELF_SERVE_STEPS)[number];

export type WizardMode = 'operator' | 'self_serve';

interface WizardProps {
  /**
   * operator (default): the platform owner creates a studio and invites its owner.
   * self_serve: a signed-in account creates its own studio (free beta) and accepts the terms.
   */
  mode?: WizardMode;
  /** self_serve: called with the new studio. */
  onSelfServeCreated?: (result: SelfServeStudioResult, name: string) => void;
}

const SELF_SERVE_ERRORS: Record<string, string> = {
  account_has_studio: 'self_serve.error_account_has_studio',
  email_not_confirmed: 'self_serve.error_email_not_confirmed',
  captcha_failed: 'self_serve.error_captcha',
  self_serve_disabled: 'self_serve.error_disabled',
  subdomain_unavailable: 'studio_setup.address_taken',
};

/** Operator wizard: create a studio, invite its owner, then show what's left to set up. */
/** The invoicing service named like the payment choice, when the two work together. */
function matchingInvoicingFor(payment: StudioPaymentProvider): StudioInvoicingProvider | null {
  return (STUDIO_INVOICING_OPTIONS as readonly string[]).includes(payment) && invoicingPairsWithPayment(payment, payment)
    ? (payment as StudioInvoicingProvider)
    : null;
}

/** Invoicing services, other than the matching one and "none", that work with this payment choice. */
function otherInvoicingFor(payment: StudioPaymentProvider): StudioInvoicingProvider[] {
  const matching = matchingInvoicingFor(payment);
  return invoicingOptionsFor(payment).filter(
    (slug): slug is StudioInvoicingProvider =>
      slug !== 'none' &&
      slug !== matching &&
      !isHiddenInvoicingProvider(slug) &&
      (STUDIO_INVOICING_OPTIONS as readonly string[]).includes(slug),
  );
}

export function OperatorOnboardingWizard({ mode = 'operator', onSelfServeCreated }: WizardProps = {}) {
  const { t, i18n } = useTranslation();
  const selfServe = mode === 'self_serve';
  const STEPS: readonly Step[] = selfServe ? SELF_SERVE_STEPS : OPERATOR_STEPS;
  const [stepIndex, setStepIndex] = useState(0);
  /** The person has changed something themselves (what the page fills in doesn't count). */
  const [started, setStarted] = useState(false);
  /** Goes up with "Start again": the page then fills in its own choices once more. */
  const [round, setRound] = useState(0);
  // The studio's language starts as the one the person is using; the web
  // address follows the name until they type their own (both editable).
  const [blank] = useState<StudioSetupForm>(() => ({
    ...INITIAL_FORM,
    languageDefault: defaultStudioLanguage(i18n.language),
  }));
  const [form, setForm] = useState<StudioSetupForm>(blank);
  const [subdomainTouched, setSubdomainTouched] = useState(false);
  // Optional logo (self-serve): uploaded right after the studio is created.
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  // Starts open only if the colours aren't one of the swatches (decided once, so typing never closes it).
  const [customColours] = useState(
    () =>
      !COLOUR_PRESETS.some(
        (p) =>
          p.primary.toLowerCase() === INITIAL_FORM.primaryColor.toLowerCase() &&
          p.accent.toLowerCase() === INITIAL_FORM.accentColor.toLowerCase(),
      ),
  );
  const [subdomainStatus, setSubdomainStatus] = useState<'idle' | 'ok' | 'taken' | 'invalid'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<StudioSetupResult | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);
  // Self-serve: the signed-in account's email prefills "Business email" (the owner can change it).
  const [accountEmail, setAccountEmail] = useState('');
  useEffect(() => {
    if (!selfServe) return;
    let alive = true;
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (alive) setAccountEmail(realLoginEmail(data.session?.user));
      } catch {
        /* no session available: the field starts empty and stays optional */
      }
    })();
    return () => {
      alive = false;
    };
  }, [selfServe]);
  const ownerEmailDefault = selfServe ? accountEmail : form.ownerEmail.trim();
  const businessEmail = form.businessEmail ?? ownerEmailDefault;
  // A typed business email must be an address; untouched, it simply follows the owner's email.
  const businessEmailOk = form.businessEmail === null || EMAIL_RE.test(form.businessEmail.trim());
  const [invoicingOther, setInvoicingOther] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  // The check can't load on this network (filters): the studio is still made (the inbox is proved).
  const [checkUnavailable, setCheckUnavailable] = useState(false);
  const siteKey = selfServe ? turnstileSiteKey() : null;

  const step: Step = STEPS[stepIndex];

  // "Your field": the live skins (drafts hidden); the built-in list if they cannot load.
  const { data: liveSkins } = useLiveSkins();
  const fieldOptions = wizardFieldOptions(liveSkins, i18n.language);

  function chooseField(vertical: string) {
    // The studio type pre-fills how clients pay, the three switches and
    // "Will you charge monthly fees?"; the owner can change every answer.
    const skin = liveSkins?.find((s) => s.id === vertical) ?? null;
    const defaults = profileDefaultsFor(vertical, skin);
    const monthlyFees = monthlyFeesForFlow(defaults.paymentFlow);
    const healthDeclaration = healthDeclarationFor(vertical, skin);
    setForm((prev) => ({ ...prev, vertical, ...defaults, healthDeclaration, monthlyFees, ...skinColours(prev, liveSkins, skin) }));
    const kept = providerForMonthlyAnswer(monthlyFees, form.paymentProvider as ChoosablePaymentProvider);
    if (kept !== form.paymentProvider) choosePayment(kept);
  }

  // A marketing industry page link (?field=<skin> or ?from=<page>) preselects the field once.
  const search = usePageSearch();
  const fieldPrefilled = useRef(false);
  useEffect(() => {
    if (fieldPrefilled.current || !liveSkins) return;
    fieldPrefilled.current = true;
    const preset = fieldFromSearch(signupFieldSearch(search), liveSkins);
    if (preset && form.vertical === INITIAL_FORM.vertical) chooseField(preset);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, when the skins arrive
  }, [liveSkins, round]);

  const checkSubdomain = useMutation({
    mutationFn: async (subdomain: string) => {
      const { data, error: rpcError } = await supabase.rpc('check_subdomain_available', {
        p_subdomain: subdomain,
      });
      if (rpcError) throw rpcError;
      return Boolean(data);
    },
  });

  // Self-serve: check the address as the owner types (operator checks on Next).
  const liveSubdomain = form.subdomain.trim().toLowerCase();
  const checkLive = selfServe && step === 'address';
  useEffect(() => {
    if (!checkLive) return;
    if (!liveSubdomain) {
      setSubdomainStatus('idle');
      return;
    }
    if (!SUBDOMAIN_RE.test(liveSubdomain)) {
      setSubdomainStatus('invalid');
      return;
    }
    const timer = window.setTimeout(() => {
      checkSubdomain.mutate(liveSubdomain, {
        onSuccess: (available) => setSubdomainStatus(available ? 'ok' : 'taken'),
      });
    }, 400);
    return () => window.clearTimeout(timer);
    // checkSubdomain is a stable mutation object; re-run only for a new address.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- checkSubdomain is a stable mutation object
  }, [checkLive, liveSubdomain]);

  const selfServeCreate = useMutation({
    mutationFn: async () => {
      // The owner is the signed-in account: no owner email is sent.
      const request: Partial<ReturnType<typeof toSetupRequest>> = toSetupRequest(form);
      delete request.ownerEmail;
      const offerCode = rememberedPrivateCode();
      return createSelfServeStudio({
        ...(request as Omit<ReturnType<typeof toSetupRequest>, 'ownerEmail'>),
        termsVersion: await platformTermsVersion(),
        termsLanguage: languageOf(i18n.language),
        signupFrom: signupFromTag(search),
        ...(offerCode ? { offerCode } : {}),
        ...(captchaToken ? { captchaToken } : checkUnavailable ? { checkUnavailable: true } : {}),
      });
    },
    onSuccess: async (result) => {
      clearSignupFrom();
      forgetPrivateCode();
      kept.done();
      // Never blocks: if the logo can't be saved now, it can be added in Settings → Branding.
      if (logoFile) {
        try {
          await uploadTenantLogo(result.tenantId, logoFile);
        } catch (err) {
          console.error('Setup logo upload failed', err);
        }
      }
      // Never blocks either: the studio can still ask for cards in Settings → Payments.
      if (cardOnboarding && wantsCards) {
        try {
          await rememberCardPaymentsWanted(result.tenantId);
        } catch (err) {
          console.error('Card payments wish not saved', err);
        }
      }
      onSelfServeCreated?.(result, form.name.trim());
    },
    onError: (err: Error) => {
      const key = SELF_SERVE_ERRORS[err.message];
      if (err.message === 'subdomain_unavailable') setSubdomainStatus('taken');
      setError(key ? t(key) : t('studio_setup.error_create'));
    },
  });

  const provision = useMutation({
    mutationFn: () => createStudio(toSetupRequest(form)),
    onSuccess: (result) => {
      kept.done();
      setCreated(result);
    },
    onError: (err: Error) => {
      setError(
        err.message === 'email_in_other_studio'
          ? t('studio_setup.owner_in_other_studio')
          : err.message === 'email_is_platform_owner'
            ? t('studio_setup.owner_is_platform_owner')
            : friendlyError(err, t, 'studio_setup.error_create'),
      );
    },
  });

  function update<K extends keyof StudioSetupForm>(key: K, value: StudioSetupForm[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  /** The invoicing service that goes with this payment choice (Grow -> Grow documents). */
  const matchingInvoicing = matchingInvoicingFor(form.paymentProvider);
  /** Other invoicing services that can issue documents for this payment choice. */
  const otherInvoicing = otherInvoicingFor(form.paymentProvider);

  /**
   * Documents follow the payment choice, unless the owner said they use another invoicing
   * service and that service still works with the new payment choice.
   */
  // Takbull PR 8 (owner, 7 Dec 2026): once Takbull is launched, a new studio starts with it
  // chosen, and the owner keeps it or picks another on the payments step. Until then, nothing
  // changes. Only the untouched starting choice is replaced, never one the owner made.
  const takbullLaunched = useTakbullLaunched();
  const paymentTouched = useRef(false);
  /**
   * Card onboarding (owner, 23 Dec 2026), self-serve sign-up only: every new studio starts with
   * cash, cheque, Bit and bank transfer (pay at the studio, no documents yet), and one tick asks
   * for card payments. Receipts and cards come with the studio's own receipts account, opened
   * from Settings → Payments → Card payments once the studio exists.
   */
  const cardOnboarding = selfServe && cardOnboardingShown(isDevSite()) && (takbullLaunched || isDevSite());
  const [wantsCards, setWantsCards] = useState(false);
  useEffect(() => {
    if (!cardOnboarding) return;
    setForm((prev) => ({ ...prev, paymentProvider: 'offline', invoicingProvider: 'none' }));
  }, [cardOnboarding, round]);
  useEffect(() => {
    if (cardOnboarding || !takbullLaunched || paymentTouched.current) return;
    if (form.paymentProvider === INITIAL_FORM.paymentProvider) choosePayment('takbull');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the launch answer arrives
  }, [takbullLaunched, round]);

  // Kept until the studio is created: the answers and the step. Never the logo file, the terms
  // tick or the security check: those are given again.
  const atStart = !started && stepIndex === 0;
  const notStarted = {
    ...blank,
    step: 0,
    subdomainTouched: false,
    invoicingOther: false,
    wantsCards: false,
    paymentTouched: false,
    fieldPrefilled: false,
  };
  const kept = useKeptTyping({
    key: selfServe ? 'create-studio' : 'operator-new-studio',
    values: atStart
      ? notStarted
      : {
          ...form,
          step: stepIndex,
          subdomainTouched,
          invoicingOther,
          wantsCards,
          paymentTouched: paymentTouched.current,
          fieldPrefilled: fieldPrefilled.current,
        },
    restore: (v) => {
      const again = JSON.stringify(v) === JSON.stringify(notStarted);
      const { step: at, subdomainTouched: own, invoicingOther: other, wantsCards: cards, ...rest } = v;
      const { paymentTouched: paid, fieldPrefilled: prefilled, ...answers } = rest;
      paymentTouched.current = paid;
      fieldPrefilled.current = prefilled;
      setForm(answers);
      setSubdomainTouched(own);
      setSubdomainStatus('idle');
      setInvoicingOther(other);
      setWantsCards(cards);
      setStepIndex(Math.min(at, STEPS.length - 1));
      setStarted(!again);
      if (again) setRound((n) => n + 1);
    },
    thisVisitOnly: selfServe,
  });

  function choosePayment(slug: StudioPaymentProvider) {
    const keepOther = invoicingOther && otherInvoicingFor(slug).includes(form.invoicingProvider);
    if (invoicingOther && !keepOther) setInvoicingOther(false);
    setForm((prev) => ({
      ...prev,
      paymentProvider: slug,
      invoicingProvider: keepOther ? prev.invoicingProvider : matchingInvoicingFor(slug) ?? 'none',
    }));
  }

  function canAdvance(): boolean {
    switch (step) {
      case 'studio':
        if (selfServe) return form.name.trim().length > 0 && businessEmailOk;
        return form.name.trim().length > 0 && SUBDOMAIN_RE.test(form.subdomain.trim().toLowerCase());
      case 'address':
        return SUBDOMAIN_RE.test(form.subdomain.trim().toLowerCase()) && subdomainStatus !== 'taken';
      case 'look':
        return HEX_COLOR.test(form.primaryColor) && HEX_COLOR.test(form.accentColor);
      case 'owner':
        return EMAIL_RE.test(form.ownerEmail.trim()) && businessEmailOk;
      case 'payments':
        return invoicingPairsWithPayment(form.paymentProvider, form.invoicingProvider);
      case 'review':
        return !selfServe || (termsAccepted && (!siteKey || Boolean(captchaToken) || checkUnavailable));
      default:
        return true;
    }
  }

  /** Why Next is greyed out, in plain words (empty when it is not). */
  function missingHintKey(): string | null {
    if (canAdvance()) return null;
    switch (step) {
      case 'studio':
        if (form.name.trim().length === 0) return 'studio_setup.need_name';
        return selfServe && !businessEmailOk ? 'studio_setup.need_business_email' : 'studio_setup.need_address';
      case 'address':
        return subdomainStatus === 'taken' ? null : 'studio_setup.need_address';
      case 'look':
        return 'studio_setup.need_colours';
      case 'owner':
        return EMAIL_RE.test(form.ownerEmail.trim()) ? 'studio_setup.need_business_email' : 'studio_setup.need_owner_email';
      case 'payments':
        return 'studio_setup.need_invoicing_pairing';
      case 'review':
        return !termsAccepted ? 'studio_setup.need_terms' : 'self_serve.captcha_needed';
      default:
        return null;
    }
  }
  const missingHint = missingHintKey();

  async function handleNext() {
    setError(null);
    if ((step === 'studio' && !selfServe) || step === 'address') {
      const subdomain = form.subdomain.trim().toLowerCase();
      if (!SUBDOMAIN_RE.test(subdomain)) {
        setSubdomainStatus('invalid');
        return;
      }
      try {
        const available = await checkSubdomain.mutateAsync(subdomain);
        setSubdomainStatus(available ? 'ok' : 'taken');
        if (!available) return;
      } catch {
        setError(t('studio_setup.error_check_address'));
        return;
      }
    }
    if (step === 'review') {
      if (selfServe) selfServeCreate.mutate();
      else provision.mutate();
      return;
    }
    if (!canAdvance()) return;
    setStepIndex((i) => Math.min(i + 1, STEPS.length - 1));
  }

  if (created) {
    return <StudioCreated result={created} ownerEmail={form.ownerEmail.trim().toLowerCase()} name={form.name.trim()} />;
  }

  const paymentLabel = (slug: StudioPaymentProvider) => t(`studio_setup.payment_${slug}`);
  const isPending = provision.isPending || selfServeCreate.isPending;

  const subdomainField = (
    <div className="space-y-2">
      <label className="block text-sm font-medium" htmlFor="ss-subdomain">{t('studio_setup.address')}</label>
      <div className="flex items-center gap-2" dir="ltr">
        <input
          id="ss-subdomain"
          className="form-input w-full font-mono"
          value={form.subdomain}
          aria-describedby="ss-subdomain-help"
          onChange={(e) => {
            setSubdomainTouched(true);
            update('subdomain', e.target.value.toLowerCase());
            setSubdomainStatus('idle');
          }}
        />
        <span className="shrink-0 text-sm text-gray-700">.{tenantOrigin('x').replace(/^https?:\/\/x\./, '')}</span>
      </div>
      <p id="ss-subdomain-help" className="text-xs text-gray-700">
        {t('studio_setup.address_help')}{' '}
        {t('studio_setup.address_example', {
          example: `my-studio → my-studio.${tenantOrigin('x').replace(/^https?:\/\/x\./, '')}`,
        })}
      </p>
      {subdomainStatus === 'taken' && <p className="text-xs text-red-700" role="alert">{t('studio_setup.address_taken')}</p>}
      {selfServe && subdomainStatus === 'ok' && (
        <p className="text-xs text-green-800" role="status">{t('self_serve.address_available')}</p>
      )}
      {subdomainStatus === 'invalid' && <p className="text-xs text-red-700" role="alert">{t('studio_setup.address_invalid')}</p>}
    </div>
  );
  const invoicingLabel = (slug: StudioInvoicingProvider) => t(`studio_setup.invoicing_${slug}`);

  const businessEmailField = (
    <div className="space-y-2">
      <label className="block text-sm font-medium" htmlFor="ss-business-email">{t('studio_setup.business_email')}</label>
      <input
        id="ss-business-email"
        type="email"
        dir="ltr"
        autoComplete="email"
        className="form-input w-full"
        value={businessEmail}
        onChange={(e) => update('businessEmail', e.target.value)}
        aria-describedby="ss-business-email-hint"
        aria-invalid={!businessEmailOk}
      />
      <p id="ss-business-email-hint" className="text-xs text-muted-foreground">
        {ownerEmailDefault
          ? t('studio_setup.business_email_hint', { login: ownerEmailDefault })
          : t('studio_setup.business_email_hint_no_login')}
      </p>
    </div>
  );

  return (
    <div className="max-w-2xl space-y-6" onChange={() => setStarted(true)}>
      <KeptTyping kept={kept} />
      <header className="space-y-2">
        <h1 className="text-3xl font-bold">{t(selfServe ? 'self_serve.wizard_title' : 'studio_setup.title')}</h1>
        <p className="text-gray-700">{t(selfServe ? 'self_serve.wizard_description' : 'studio_setup.description')}</p>
        <p className="text-sm text-gray-700">
          {t('studio_setup.step_counter', { current: stepIndex + 1, total: STEPS.length })}
          {' · '}
          {t(`studio_setup.step_${step}`)}
        </p>
      </header>

      {step === 'studio' && (
        <section className="space-y-4">
          <div className="space-y-2">
            <label className="block text-sm font-medium" htmlFor="ss-name">{t('studio_setup.name')}</label>
            <input id="ss-name" className="form-input w-full" value={form.name} onChange={(e) => {
                const name = e.target.value;
                update('name', name);
                if (!subdomainTouched) {
                  update('subdomain', suggestSubdomain(name));
                  setSubdomainStatus('idle');
                }
              }}
            />
          </div>
          {!selfServe && subdomainField}
          {/* The studio's country is Israel (sent as IL); only the main language is a choice. */}
          <div className="space-y-2">
            <label className="block text-sm font-medium" htmlFor="ss-language">{t('studio_setup.language')}</label>
            <select id="ss-language" className="form-input w-full" value={form.languageDefault} onChange={(e) => update('languageDefault', e.target.value as Language)}>
              {LIVE_LANGUAGES.map((code) => (
                <option key={code} value={code}>{languageInfo(code).nativeName}</option>
              ))}
            </select>
          </div>
          {/* Optional: the legal documents (privacy, terms, accessibility) pre-fill from these. */}
          <div className="space-y-2">
            <label className="block text-sm font-medium" htmlFor="ss-business-address">{t('studio_setup.business_address')}</label>
            <input
              id="ss-business-address"
              className="form-input w-full"
              autoComplete="street-address"
              value={form.businessAddress}
              onChange={(e) => update('businessAddress', e.target.value)}
              aria-describedby="ss-business-contact-hint"
            />
          </div>
          <div className="space-y-2">
            <label className="block text-sm font-medium" htmlFor="ss-business-phone">{t('studio_setup.business_phone')}</label>
            <input
              id="ss-business-phone"
              type="tel"
              className="form-input w-full"
              dir="ltr"
              autoComplete="tel"
              value={form.businessPhone}
              onChange={(e) => update('businessPhone', e.target.value)}
              aria-describedby="ss-business-contact-hint"
            />
            <p id="ss-business-contact-hint" className="text-xs text-muted-foreground">{t('studio_setup.business_contact_hint')}</p>
          </div>
          {selfServe && businessEmailField}
        </section>
      )}

      {step === 'type' && (
        <fieldset className="space-y-3">
          <legend className="mb-2 text-sm font-medium">{t('studio_setup.type_question')}</legend>
          {/* The field is fixed after sign-up (owner, 23 Dec 2026); going back a step here still changes it. */}
          <p className="text-sm text-gray-700">{t('studio_setup.type_fixed')}</p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {fieldOptions.map(({ id: vertical, name, hint }) => (
              <label
                key={vertical}
                className={`cursor-pointer rounded-xl p-4 ${form.vertical === vertical ? 'border-2 border-primary bg-primary/5' : 'border border-border'}`}
              >
                <input
                  type="radio"
                  name="ss-vertical"
                  className="sr-only"
                  checked={form.vertical === vertical}
                  onChange={() => chooseField(vertical)}
                />
                <span className="block font-semibold">{name ?? t(`studio_setup.vertical_${vertical}`)}</span>
                {(hint ?? t(`studio_setup.vertical_${vertical}_hint`)) && (
                  <span className="mt-1 block text-sm text-gray-700">{hint ?? t(`studio_setup.vertical_${vertical}_hint`)}</span>
                )}
              </label>
            ))}
          </div>
          <div className="space-y-4 pt-4">
            <p className="text-sm text-gray-700">{t('studio_setup.profile_hint')}</p>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{t('settings.business.flow_legend')}</legend>
              <div className="flex flex-wrap gap-4">
                {(['recurring', 'project', 'both'] as const).map((flow) => (
                  <label key={flow} className="flex items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name="ss-flow"
                      checked={form.paymentFlow === flow}
                      onChange={() => {
                        setForm((prev) => ({ ...prev, paymentFlow: flow, monthlyFees: monthlyFeesForFlow(flow) }));
                        // Invoice4U cannot charge monthly fees.
                        const kept = providerForMonthlyAnswer(monthlyFeesForFlow(flow), form.paymentProvider as ChoosablePaymentProvider);
                        if (kept !== form.paymentProvider) choosePayment(kept);
                      }}
                    />
                    <span>{t(`settings.business.flow_${flow}`)}</span>
                  </label>
                ))}
              </div>
              {form.paymentFlow !== 'recurring' && (
                <StudioWordField key={`p-${form.vertical}`} kind="project" value={form.words.project} skin={form.vertical} taken={form.clientBooking ? wordIdFor(form.words, 'appointment', form.vertical) : null} onChange={(project) => update('words', { ...form.words, project })} />
              )}
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{t('settings.business.switches_legend')}</legend>
              {(
                [
                  ['teachesClasses', 'classes'],
                  ['familyAccounts', 'families'],
                  ['clientBooking', 'booking'],
                ] as const
              ).map(([field, key]) => (
                <div key={key} className="text-sm">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={form[field]}
                      onChange={(e) => update(field, e.target.checked)}
                      aria-describedby={`ss-${key}-hint`}
                    />
                    <span>{t(`settings.business.${key}_label`)}</span>
                  </label>
                  <p id={`ss-${key}-hint`} className="ms-6 text-xs text-muted-foreground">
                    {t(`settings.business.${key}_hint`)}
                  </p>
                  {field === 'clientBooking' && form.clientBooking && (
                    <StudioWordField key={`a-${form.vertical}`} kind="appointment" value={form.words.appointment} skin={form.vertical} taken={form.paymentFlow !== 'recurring' ? wordIdFor(form.words, 'project', form.vertical) : null} onChange={(appointment) => update('words', { ...form.words, appointment })} />
                  )}
                </div>
              ))}
            </fieldset>
            {/* Fully inferable from the field: shown filled in, and editable. */}
            <details className="rounded-md border border-border p-3 text-sm">
              <summary className="cursor-pointer font-medium">{t('studio_setup.filled_for_you')}</summary>
              <div className="mt-2">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={form.healthDeclaration}
                    onChange={(e) => update('healthDeclaration', e.target.checked)}
                    aria-describedby="ss-health-hint"
                  />
                  <span>{t('settings.business.health_label')}</span>
                </label>
                <p id="ss-health-hint" className="ms-6 text-xs text-muted-foreground">
                  {t('settings.business.health_hint')}
                </p>
              </div>
            </details>
          </div>
        </fieldset>
      )}

      {step === 'payments' && cardOnboarding && (
        <section className="space-y-6">
          <CardPaymentsWayChoice wantsCards={wantsCards} onChange={setWantsCards} />
        </section>
      )}

      {step === 'payments' && !cardOnboarding && (
        <section className="space-y-6">
          <PaymentProviderChoice
            idPrefix="ss"
            monthlyFees={form.monthlyFees}
            provider={form.paymentProvider as ChoosablePaymentProvider}
            takbullOffered={takbullLaunched}
            onProviderChange={(slug) => {
              paymentTouched.current = true;
              choosePayment(slug);
            }}
          />
          {takbullLaunched && form.paymentProvider === 'takbull' && !paymentTouched.current && (
            <p className="text-sm text-gray-700" role="note">{t('payment_choice.takbull_chosen_for_you')}</p>
          )}
          <fieldset>
            <legend className={CHOICE_LEGEND}>{t('studio_setup.invoicing_question')}</legend>
            <div className={CHOICE_GROUP}>
              {matchingInvoicing && (
                <label className={CHOICE_ROW}>
                  <input type="radio" className={CHOICE_RADIO} name="ss-invoicing-mode" value="match" checked={!invoicingOther && form.invoicingProvider === matchingInvoicing} onChange={() => { setInvoicingOther(false); update('invoicingProvider', matchingInvoicing); }} />
                  <span>{invoicingLabel(matchingInvoicing)}</span>
                </label>
              )}
              <label className={CHOICE_ROW}>
                <input type="radio" className={CHOICE_RADIO} name="ss-invoicing-mode" value="none" checked={!invoicingOther && form.invoicingProvider === 'none'} onChange={() => { setInvoicingOther(false); update('invoicingProvider', 'none'); }} />
                <span>{invoicingLabel('none')}</span>
              </label>
              {otherInvoicing.length > 0 && (
                <label className={CHOICE_ROW}>
                  <input type="radio" className={CHOICE_RADIO} name="ss-invoicing-mode" value="other" checked={invoicingOther} onChange={() => { setInvoicingOther(true); if (!otherInvoicing.includes(form.invoicingProvider)) update('invoicingProvider', otherInvoicing[0]); }} />
                  <span>{t('studio_setup.invoicing_existing')}</span>
                </label>
              )}
              {invoicingOther && otherInvoicing.length > 0 && (
                <div className="py-1">
                  <div className={CHOICE_NESTED} role="group" aria-label={t('studio_setup.invoicing_existing_which')}>
                    {otherInvoicing.map((slug) => (
                      <label key={slug} className={CHOICE_ROW}>
                        <input type="radio" className={CHOICE_RADIO} name="ss-invoicing" value={slug} checked={form.invoicingProvider === slug} onChange={() => update('invoicingProvider', slug)} />
                        <span>{invoicingLabel(slug)}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
            {providerLimitKeys('invoicing', form.invoicingProvider).length > 0 && (
              <div className={CHOICE_NOTE}>
                <ProviderLimits kind="invoicing" slug={form.invoicingProvider} id="ss-invoicing-limits" />
              </div>
            )}
          </fieldset>
          <p className="text-sm text-gray-700">{t('studio_setup.payments_later')}</p>
        </section>
      )}

      {step === 'look' && (
        <section className="space-y-4">
          <p className="text-sm text-gray-700">{t('studio_setup.look_hint')}</p>
          <ColourPresets
            primary={form.primaryColor}
            accent={form.accentColor}
            onPick={(primary, accent) => setForm((f) => ({ ...f, primaryColor: primary, accentColor: accent }))}
          />
          {/* Own colours (hex) only for those who want them: the swatches cover most studios. */}
          <details className="space-y-2" open={customColours || undefined}>
            <summary className="cursor-pointer text-sm font-medium underline underline-offset-2">
              {t('studio_setup.choose_own_colour')}
            </summary>
            <div className="mt-2 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {(['primaryColor', 'accentColor'] as const).map((key) => (
                <div key={key} className="space-y-2">
                  <label className="block text-sm font-medium" htmlFor={`ss-${key}`}>
                    {t(key === 'primaryColor' ? 'studio_setup.primary_color' : 'studio_setup.accent_color')}
                  </label>
                  <div className="flex items-center gap-2" dir="ltr">
                    <input type="color" aria-hidden="true" tabIndex={-1} className="h-10 w-14" value={form[key]} onChange={(e) => update(key, e.target.value)} />
                    <input id={`ss-${key}`} className="form-input font-mono" value={form[key]} onChange={(e) => update(key, e.target.value)} />
                  </div>
                </div>
              ))}
            </div>
          </details>
          {selfServe ? (
            <div className="space-y-1">
              <label className="block text-sm font-medium" htmlFor="ss-logo">
                {t('studio_setup.logo_label')}
              </label>
              <input
                id="ss-logo"
                type="file"
                accept={LOGO_ACCEPT}
                aria-describedby="ss-logo-help"
                onChange={async (e) => {
                  const picked = e.target.files?.[0] ?? null;
                  const file = picked ? await prepareLogoFile(picked) : null;
                  setLogoError(file && file.size > MAX_LOGO_BYTES ? t('studio_setup.logo_too_large') : null);
                  setLogoFile(file && file.size <= MAX_LOGO_BYTES ? file : null);
                }}
              />
              <p id="ss-logo-help" className="text-xs text-gray-700">
                {logoFile ? t('studio_setup.logo_chosen', { name: logoFile.name }) : t('studio_setup.logo_optional')}
              </p>
              {logoError && (
                <p role="alert" className="text-xs text-red-700">
                  {logoError}
                </p>
              )}
            </div>
          ) : (
            <p className="text-xs text-gray-700">{t('studio_setup.logo_owner_later')}</p>
          )}
        </section>
      )}

      {step === 'address' && <section className="space-y-4">{subdomainField}</section>}

      {step === 'owner' && (
        <section className="space-y-2">
          <label className="block text-sm font-medium" htmlFor="ss-owner">{t('studio_setup.owner_email')}</label>
          <input
            id="ss-owner"
            type="email"
            dir="ltr"
            className="form-input w-full"
            value={form.ownerEmail}
            aria-describedby="ss-owner-help"
            onChange={(e) => update('ownerEmail', e.target.value)}
          />
          <p id="ss-owner-help" className="text-sm text-gray-700">
            {t('studio_setup.owner_help')} {t('studio_setup.owner_not_platform')}
          </p>
          <div className="pt-2">{businessEmailField}</div>
        </section>
      )}

      {step === 'review' && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold">{t('studio_setup.review_title')}</h2>
          <dl className="space-y-1 text-sm">
            <ReviewRow label={t('studio_setup.name')} value={form.name} />
            <ReviewRow label={t('studio_setup.address')} value={tenantOrigin(form.subdomain.trim().toLowerCase()).replace(/^https?:\/\//, '')} ltr />
            <ReviewRow label={t('studio_setup.language')} value={languageInfo(form.languageDefault).nativeName} />
            <ReviewRow label={t('studio_setup.step_type')} value={fieldOptions.find((o) => o.id === form.vertical)?.name ?? t(`studio_setup.vertical_${form.vertical}`)} />
            <ReviewRow label={t('settings.business.flow_legend')} value={t(`settings.business.flow_${form.paymentFlow}`)} />
            {cardOnboarding ? (
              <ReviewRow
                label={t('card_payments.wizard_question')}
                value={t(wantsCards ? 'card_payments.review_with_cards' : 'card_payments.ways_title')}
              />
            ) : (
              <>
                <ReviewRow label={t('studio_setup.payment_question')} value={paymentLabel(form.paymentProvider)} />
                <ReviewRow label={t('studio_setup.invoicing_question')} value={invoicingLabel(form.invoicingProvider)} />
              </>
            )}
            {!selfServe && <ReviewRow label={t('studio_setup.owner_email')} value={form.ownerEmail.trim()} ltr />}
            {businessEmail.trim() && <ReviewRow label={t('studio_setup.business_email')} value={businessEmail.trim()} ltr />}
          </dl>
          {selfServe && (
            <div className="space-y-4">
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                />
                <span>
                  {t('self_serve.terms_prefix')}{' '}
                  <Link to="/legal/platform-terms" target="_blank" rel="noopener noreferrer" className="underline">
                    {t('legal.docs.platform_terms')}
                  </Link>
                  {', '}
                  <Link to="/legal/dpa" target="_blank" rel="noopener noreferrer" className="underline">
                    {t('legal.docs.dpa')}
                  </Link>
                  {` ${t('self_serve.terms_and')} `}
                  <Link to="/legal/opalswift-privacy" target="_blank" rel="noopener noreferrer" className="underline">
                    {t('legal.docs.opalswift_privacy')}
                  </Link>
                  .
                </span>
              </label>
              <p className="text-sm text-gray-700"><TrialPriceNote /></p>
              {siteKey && (
                <TurnstileWidget
                  siteKey={siteKey}
                  language={languageOf(i18n.language)}
                  onToken={setCaptchaToken}
                  onUnavailable={() => setCheckUnavailable(true)}
                />
              )}
              {checkUnavailable && !captchaToken && <CheckUnavailableNotice />}
            </div>
          )}
        </section>
      )}

      {error && <Alert variant="destructive">{error}</Alert>}

      {missingHint && (
        <p id="ss-next-hint" className="text-sm text-gray-700" role="status">{t(missingHint)}</p>
      )}

      <div className="flex gap-3">
        {stepIndex > 0 && (
          <Button variant="outline" onClick={() => { setError(null); setStepIndex((i) => Math.max(i - 1, 0)); }}>
            {t('studio_setup.back')}
          </Button>
        )}
        <Button
          variant="primary"
          disabled={isPending || checkSubdomain.isPending || !canAdvance()}
          aria-describedby={missingHint ? 'ss-next-hint' : undefined}
          onClick={() => void handleNext()}
        >
          {step === 'review'
            ? isPending ? t('studio_setup.creating') : t('studio_setup.create')
            : t('studio_setup.next')}
        </Button>
      </div>
    </div>
  );
}

function ReviewRow({ label, value, ltr }: { label: string; value: string; ltr?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-gray-700">{label}</dt>
      <dd dir={ltr ? 'ltr' : undefined} className={ltr ? 'font-mono' : undefined}>{value}</dd>
    </div>
  );
}

const CHECKLIST = ['branding', 'classes', 'legal', 'sender', 'test_enrolment', 'lawyer'] as const;

function StudioCreated({ result, ownerEmail, name }: { result: StudioSetupResult; ownerEmail: string; name: string }) {
  const { t } = useTranslation();
  const [owner, setOwner] = useState<OwnerInviteStatus>(result.owner);
  const resend = useMutation({
    mutationFn: () => resendOwnerInvite(result.tenantId, ownerEmail),
    onSuccess: setOwner,
  });
  const origin = tenantOrigin(result.subdomain);

  return (
    <section className="max-w-2xl space-y-6">
      <h1 className="text-3xl font-bold">{t('studio_setup.created_title', { name })}</h1>
      <ul className="space-y-2">
        <li>
          {t('studio_setup.created_address')}{' '}
          <a className="underline" dir="ltr" href={origin} target="_blank" rel="noreferrer noopener">{origin.replace(/^https?:\/\//, '')}</a>
        </li>
        <li>
          <a className="underline" href={`${origin}/admin`} target="_blank" rel="noreferrer noopener">{t('studio_setup.created_admin_link')}</a>
        </li>
      </ul>

      <div role="status" className="rounded-md border border-border p-4 text-sm">
        {owner.status === 'invited' && t('studio_setup.owner_invited', { email: ownerEmail })}
        {owner.status === 'already_owner' && t('studio_setup.owner_already', { email: ownerEmail })}
        {owner.status === 'failed' && (
          <div className="space-y-2">
            <p className="text-red-700">
              {owner.reason === 'email_in_other_studio'
                ? t('studio_setup.owner_in_other_studio')
                : owner.reason === 'email_is_platform_owner'
                  ? t('studio_setup.owner_is_platform_owner')
                  : t('studio_setup.owner_invite_failed', { email: ownerEmail })}
            </p>
            {owner.reason === 'invite_failed' && (
              <Button variant="outline" onClick={() => resend.mutate()} disabled={resend.isPending}>
                {t('studio_setup.owner_resend')}
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Drafts notice and the PDF; the studio's own admin confirms when they sign in. */}
      <LegalPackPanel tenantId={result.tenantId} mode="notice" />

      <div className="space-y-2">
        <h2 className="text-lg font-semibold">{t('studio_setup.next_title')}</h2>
        <ol className="list-decimal space-y-1 ps-5">
          {CHECKLIST.map((item) => (
            <li key={item}>{t(`studio_setup.next_${item}`)}</li>
          ))}
        </ol>
      </div>
    </section>
  );
}
