import { useEffect, useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { WaiverStep } from '@/features/enrolment/components/WaiverStep';
import { WaiverSigningConsentTemplateSchema, type WaiverSigningConsentTemplate } from '@shared/schemas';
import { languageOf } from '@shared/i18n/languages';

/**
 * The signing step of a free trial class asked for on the enquiry form
 * (owner, 28 Nov 2026). Shown straight after the form is sent, and on /trial
 * from the emailed link. Who comes and their date of birth (prefilled from
 * what the form already knows), then the studio's own form; signing it books
 * the trial. Nothing to pay. Talks to lead-trial-waiver and accept-waiver with
 * the lead trial WaiverToken.
 */

type Who = 'child' | 'self';

type State =
  | { kind: 'loading' }
  | { kind: 'details' }
  | { kind: 'starting' }
  | { kind: 'sign' }
  | { kind: 'booked' }
  | { kind: 'expired' }
  | { kind: 'error' };

interface Signing {
  personId: string;
  isMinor: boolean;
  template: WaiverSigningConsentTemplate;
  signerPrefill?: { fullName: string | null; phone: string | null; address: string | null };
}

async function callTrialFunction(token: string, body: Record<string, unknown>) {
  const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/lead-trial-waiver`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `WaiverToken ${token}`,
      apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string,
    },
    body: JSON.stringify(body),
  });
  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: resp.ok, status: resp.status, data };
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** The free trial can't go on here: why, under the page's own title. */
export function TrialStopped({ message }: { message: string }) {
  const { t } = useTranslation();
  return (
    <>
      <h1 className="sr-only">{t('pages.crm.trial.title')}</h1>
      <p className="alert-error" role="alert">{message}</p>
    </>
  );
}

export function TrialWaiver({ token }: { token: string }) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [who, setWho] = useState<Who>('child');
  const [name, setName] = useState('');
  const [dob, setDob] = useState('');
  const [senderName, setSenderName] = useState('');
  const [invalid, setInvalid] = useState<string[]>([]);
  /** The signing form stays, out of sight, when they go back a step: what they typed is still there. */
  const [signing, setSigning] = useState<Signing | null>(null);
  const [startFailed, setStartFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { ok, status, data } = await callTrialFunction(token, { action: 'load' });
        if (cancelled) return;
        if (!ok) {
          setState({ kind: status === 401 ? 'expired' : 'error' });
          return;
        }
        if (data.booked === true) {
          setState({ kind: 'booked' });
          return;
        }
        const prefill = (data.prefill ?? {}) as Record<string, unknown>;
        const prefillWho: Who = prefill.who === 'self' ? 'self' : 'child';
        setWho(prefillWho);
        setSenderName(str(prefill.sender_name));
        setName(str(prefill.name) || (prefillWho === 'self' ? str(prefill.sender_name) : ''));
        setDob(str(prefill.date_of_birth));
        setState({ kind: 'details' });
      } catch {
        if (!cancelled) setState({ kind: 'error' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const chooseWho = (next: Who) => {
    setWho(next);
    // Coming themselves: their own name from the form. Swapping back clears it.
    if (next === 'self' && !name.trim()) setName(senderName);
    if (next === 'child' && name === senderName) setName('');
  };

  const start = async (event: FormEvent) => {
    event.preventDefault();
    setState({ kind: 'starting' });
    setStartFailed(false);
    // Nothing typed is taken away because the connection or the server failed: they press again.
    const failed = () => {
      setStartFailed(true);
      setState({ kind: 'details' });
    };
    try {
      const { ok, status, data } = await callTrialFunction(token, {
        action: 'start',
        who,
        name: name.trim(),
        date_of_birth: dob,
        // The reader's language picks the form's language version when the studio has both.
        language: languageOf(i18n.language),
      });
      if (!ok) {
        if (status === 400 && Array.isArray(data.fields)) {
          setInvalid(data.fields.filter((f): f is string => typeof f === 'string'));
          setState({ kind: 'details' });
          return;
        }
        if (status === 401) setState({ kind: 'expired' });
        else failed();
        return;
      }
      const template = WaiverSigningConsentTemplateSchema.safeParse(data.template);
      if (!template.success || typeof data.personId !== 'string') {
        failed();
        return;
      }
      const prefill = (data.signerPrefill ?? null) as Record<string, unknown> | null;
      setInvalid([]);
      setSigning({
        personId: data.personId,
        isMinor: data.isMinor === true,
        template: template.data,
        signerPrefill: prefill
          ? {
            fullName: str(prefill.full_name) || null,
            phone: str(prefill.phone) || null,
            // The studio's town (e.g. "Jerusalem"), editable (owner, 2 Dec 2026).
            address: str(prefill.address) || null,
          }
          : undefined,
      });
      setState({ kind: 'sign' });
    } catch {
      failed();
    }
  };

  if (state.kind === 'loading') return <p role="status">{t('common.loading')}</p>;

  if (state.kind === 'booked') {
    return (
      <div className="space-y-2" role="status" data-testid="trial-booked">
        <h1 className="text-xl font-semibold">{t('pages.crm.trial.booked_title')}</h1>
        <p>{t('pages.crm.trial.booked_body')}</p>
      </div>
    );
  }

  if (state.kind === 'expired') {
    return <TrialStopped message={t('pages.crm.trial.link_expired')} />;
  }

  if (state.kind === 'error') {
    return <TrialStopped message={t('pages.crm.trial.error')} />;
  }

  const sign = signing && (
    <div className="space-y-3" hidden={state.kind !== 'sign'}>
      <h1 className="text-xl font-semibold">{t('pages.crm.trial.sign_title')}</h1>
      <WaiverStep
        key={`${signing.personId}-${signing.isMinor}`}
        personId={signing.personId}
        template={signing.template}
        offeringId=""
        waiverToken={token}
        isMinorStudent={signing.isMinor}
        studentName={name.trim()}
        studentDateOfBirth={dob}
        guestSignerPrefill={signing.signerPrefill}
        onComplete={() => setState({ kind: 'booked' })}
        onPrevious={() => setState({ kind: 'details' })}
        canGoBack
      />
    </div>
  );

  const nameInvalid = invalid.includes('name');
  const dobInvalid = invalid.includes('date_of_birth');
  return (
    <>
    {sign}
    <form onSubmit={start} className="space-y-4 text-start" aria-labelledby={`${id}-title`} hidden={state.kind === 'sign'}>
      <div className="space-y-1">
        <h1 id={`${id}-title`} className="text-xl font-semibold">
          {t('pages.crm.trial.title')}
        </h1>
        <p className="text-sm text-muted-foreground">{t('pages.crm.trial.intro')}</p>
      </div>
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">{t('pages.crm.trial.who')}</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name={`${id}-who`} checked={who === 'child'} onChange={() => chooseWho('child')} />
          {t('pages.crm.trial.who_child')}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name={`${id}-who`} checked={who === 'self'} onChange={() => chooseWho('self')} />
          {t('pages.crm.trial.who_self')}
        </label>
      </fieldset>
      <div>
        <label htmlFor={`${id}-name`} className="block text-sm font-medium mb-1">
          {who === 'child' ? t('pages.crm.trial.child_name') : t('pages.crm.trial.your_name')}
        </label>
        <input
          id={`${id}-name`}
          required
          minLength={2}
          maxLength={120}
          dir="auto"
          className="w-full border rounded px-3 py-2"
          value={name}
          aria-invalid={nameInvalid}
          aria-describedby={nameInvalid ? `${id}-name-error` : undefined}
          onChange={(e) => setName(e.target.value)}
        />
        {nameInvalid && (
          <p id={`${id}-name-error`} className="text-sm text-destructive">
            {t('pages.crm.trial.name_invalid')}
          </p>
        )}
      </div>
      <div>
        <label htmlFor={`${id}-dob`} className="block text-sm font-medium mb-1">
          {who === 'child' ? t('pages.crm.trial.child_dob') : t('pages.crm.trial.your_dob')}
        </label>
        <input
          id={`${id}-dob`}
          type="date"
          required
          className="w-full border rounded px-3 py-2"
          value={dob}
          aria-invalid={dobInvalid}
          aria-describedby={dobInvalid ? `${id}-dob-error` : undefined}
          onChange={(e) => setDob(e.target.value)}
        />
        {dobInvalid && (
          <p id={`${id}-dob-error`} className="text-sm text-destructive">
            {t('pages.crm.trial.dob_invalid')}
          </p>
        )}
      </div>
      {startFailed && <p className="alert-error" role="alert">{t('pages.crm.trial.start_failed')}</p>}
      <Button type="submit" variant="primary" disabled={state.kind === 'starting'}>
        {state.kind === 'starting' ? t('common.loading') : t('pages.crm.trial.continue')}
      </Button>
    </form>
    </>
  );
}
