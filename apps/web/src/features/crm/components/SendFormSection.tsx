import { useId, useState, type FormEvent } from 'react';
import { InfoTip } from '@/components/ui/InfoTip';
import { useTranslation } from 'react-i18next';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { EditEmailSection } from '@/features/email-texts/EditEmailSection';
import { useReleasedEditableEmail } from '@/features/email-texts/useEditableEmail';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { supabase } from '@/lib/supabase';
import { languageOf, type Language } from '@shared/i18n/languages';

export type Kind = 'form' | 'web_instructions' | 'class_link' | 'booking_link' | 'enrol_reminder';

/** wa.me wants an international number in digits only; a local Israeli 0… number gets 972. */
export function whatsappNumber(raw: string, country?: string | null): string | null {
  const digits = raw.replace(/[^\d+]/g, '');
  if (!digits) return null;
  if (digits.startsWith('+')) return digits.slice(1).replace(/\D/g, '') || null;
  if (digits.startsWith('00')) return digits.slice(2) || null;
  if (digits.startsWith('0') && (country ?? 'IL') === 'IL') return `972${digits.slice(1)}`;
  return digits;
}

export async function sendLink(
  kind: Kind,
  email: string,
  name: string | null,
  lang: Language,
  formSlug?: string | null,
  /** kind 'class_link': the classes chosen; the link shows just those. */
  offeringIds?: string[] | null,
): Promise<'ok' | string> {
  const body: Record<string, unknown> = formSlug ? { kind, email, name, lang, formSlug } : { kind, email, name, lang };
  if ((kind === 'class_link' || kind === 'enrol_reminder') && offeringIds?.length) body.offeringIds = offeringIds;
  const { data, error } = await supabase.functions.invoke('send-lead-form-link', { body });
  if (!error && data && (data as { ok?: boolean }).ok) return 'ok';
  let code = (data as { error?: string } | null)?.error;
  const context = (error as { context?: { json?: () => Promise<unknown> } } | null)?.context;
  if (!code && context?.json) {
    try {
      code = ((await context.json()) as { error?: string }).error;
    } catch {
      // keep generic
    }
  }
  return code ?? 'failed';
}

export function errorKey(code: string): string {
  switch (code) {
    case 'invalid_email':
    case 'tenant_limit':
    case 'recipient_cooldown':
    case 'form_closed':
      return `pages.crm.get_leads.send_error_${code}`;
    case 'unknown_class':
      return 'client_actions.link.unknown_class';
    default:
      return 'pages.crm.get_leads.send_error_failed';
  }
}

/**
 * "Send the form to someone": the studio types a name and email (and a phone
 * for WhatsApp); the server emails the form link from the studio, tagged
 * src=direct. Nothing is stored about the person until they fill in the form.
 */
export function SendFormSection({
  headingLevel,
  formLinkForWhatsApp,
  shareMessage,
  country,
  formSlug = null,
}: {
  /** A named form to send instead of the general form. */
  formSlug?: string | null;
  headingLevel: 3 | 4;
  formLinkForWhatsApp: string;
  shareMessage: string;
  country?: string | null;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const lang: Language = languageOf(i18n.language);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const H = `h${headingLevel}` as 'h3' | 'h4';
  const wa = whatsappNumber(phone, country);
  const kept = useKeptTyping({
    key: `send-form:${formSlug ?? ''}`,
    values: { name, email, phone },
    restore: (v) => {
      setName(v.name);
      setEmail(v.email);
      setPhone(v.phone);
    },
  });
  // The studio's own words in the form email (owner, 17 Dec 2026).
  const words = useReleasedEditableEmail('form_link');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || sending) return;
    setSending(true);
    setResult(null);
    if (!(await words.save())) {
      setSending(false);
      return;
    }
    const outcome = await sendLink('form', email.trim(), name.trim() || null, lang, formSlug);
    setSending(false);
    if (outcome === 'ok') {
      kept.done();
      setResult({ ok: true, text: t('pages.crm.get_leads.send_done', { email: email.trim() }) });
      setName('');
      setEmail('');
    } else {
      setResult({ ok: false, text: t(errorKey(outcome)) });
    }
  };

  const openWhatsApp = () => {
    if (!wa) return;
    const greeting = name.trim() ? `${t('pages.crm.get_leads.hello', { name: name.trim() })} ` : '';
    const text = `${greeting}${shareMessage} ${formLinkForWhatsApp}`;
    window.open(`https://wa.me/${wa}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    kept.done();
  };

  return (
    <form onSubmit={submit} className="card p-4 space-y-3" aria-labelledby={`${id}-title`}>
      <KeptTyping kept={kept} />
      <div className="flex flex-wrap items-center gap-1">
        <H id={`${id}-title`} className="font-semibold">
          {t('pages.crm.get_leads.send_title')}
        </H>
        <InfoTip label={t('pages.crm.help.tip_label', { topic: t('pages.crm.get_leads.send_title') })}>
          {t('pages.crm.help.tip_send')}
        </InfoTip>
      </div>
      <p className="text-sm text-muted-foreground">{t('pages.crm.get_leads.send_hint')}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor={`${id}-name`} className="block text-sm font-medium mb-1">
            {t('pages.crm.get_leads.send_name')}
          </label>
          <input id={`${id}-name`} maxLength={80} autoComplete="off" className="w-full border rounded px-3 py-2" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label htmlFor={`${id}-email`} className="block text-sm font-medium mb-1">
            {t('pages.crm.get_leads.send_email')}
          </label>
          <input
            id={`${id}-email`}
            type="email"
            dir="ltr"
            autoComplete="off"
            className="w-full border rounded px-3 py-2"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor={`${id}-phone`} className="block text-sm font-medium mb-1">
            {t('pages.crm.get_leads.send_phone')}
          </label>
          <input
            id={`${id}-phone`}
            type="tel"
            dir="ltr"
            autoComplete="off"
            className="w-full border rounded px-3 py-2"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>
      </div>
      <EditEmailSection ed={words} disabled={sending} hint={t('email_texts.hint_form_link')} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={!email.trim() || sending}>
          {sending ? t('common.loading') : t('pages.crm.get_leads.send_by_email')}
        </Button>
        <Button type="button" variant="outline" disabled={!wa} onClick={openWhatsApp}>
          {t('pages.crm.get_leads.send_by_whatsapp')}
        </Button>
      </div>
      <p aria-live="polite" role={result && !result.ok ? 'alert' : undefined} className={result?.ok ? 'text-sm' : 'text-sm text-destructive'}>
        {result?.text}
      </p>
    </form>
  );
}

/** "Email these instructions to my web person": the server sends the code + steps for each builder. */
export function EmailInstructionsForm() {
  const { t, i18n } = useTranslation();
  const id = useId();
  const lang: Language = languageOf(i18n.language);
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const kept = useKeptTyping({ key: 'email-instructions', values: { email }, restore: (v) => setEmail(v.email) });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || sending) return;
    setSending(true);
    setResult(null);
    const outcome = await sendLink('web_instructions', email.trim(), null, lang);
    setSending(false);
    setResult(
      outcome === 'ok'
        ? { ok: true, text: t('pages.crm.get_leads.send_done', { email: email.trim() }) }
        : { ok: false, text: t(errorKey(outcome)) },
    );
    if (outcome === 'ok') {
      kept.done();
      setEmail('');
    }
  };

  return (
    <form onSubmit={submit} className="space-y-2">
      <KeptTyping kept={kept} />
      <label htmlFor={`${id}-email`} className="block text-sm font-medium">
        {t('pages.crm.get_leads.instructions_title')}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={`${id}-email`}
          type="email"
          dir="ltr"
          autoComplete="off"
          placeholder={t('pages.crm.get_leads.instructions_placeholder')}
          className="flex-1 min-w-48 border rounded px-3 py-2"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Button type="submit" variant="outline" disabled={!email.trim() || sending}>
          {sending ? t('common.loading') : t('pages.crm.get_leads.instructions_send')}
        </Button>
      </div>
      <p aria-live="polite" role={result && !result.ok ? 'alert' : undefined} className={result?.ok ? 'text-sm' : 'text-sm text-destructive'}>
        {result?.text}
      </p>
    </form>
  );
}
