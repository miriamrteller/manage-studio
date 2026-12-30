import { useEffect, useId, useState } from 'react';
import { useWorkModes } from '@/hooks/useWorkModes';
import { useTranslation } from 'react-i18next';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useTenant } from '@/hooks/useTenant';
import {
  blastBodyHasMessage,
  blastBodyTemplate,
} from '@/features/notifications-admin/components/NotificationBlastForm';
import type { BlastRecipientPreview } from '@/features/notifications-admin/lib/notificationBlastSchema';
import {
  previewLeadRecipients,
  previewPeopleRecipients,
  sendEmail,
  type EmailTarget,
} from './clientActionsService';
import { friendlyError } from '@/lib/userError';

/**
 * Email the clients (or leads) the admin ticked, or one client from their page. Shows who it goes
 * to first (a child's email goes to the parent; people who opted out are left out), then the
 * message, which starts with a greeting and the studio's name.
 */
export function EmailClientsDialog({
  target,
  onClose,
}: {
  target: EmailTarget;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  // Wording for studios without classes (owner, 24 Dec 2026: no class words where there are none).
  const { classes } = useWorkModes();
  const tenant = useTenant();
  const id = useId();
  const template = blastBodyTemplate(tenant?.name, t('pages.notifications.body_greeting'));
  const [recipients, setRecipients] = useState<BlastRecipientPreview[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState(template);
  const [purpose, setPurpose] = useState<'service' | 'marketing'>('service');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const asked = target.kind === 'people' ? target.personIds.length : target.emails.length;
  // One person's message is only theirs. One to several is kept under one name: after a reload the
  // same people are rarely ticked again exactly.
  const only = asked === 1 ? (target.kind === 'people' ? target.personIds[0] : target.emails[0]) : 'several';
  const kept = useKeptTyping({
    key: `email-${target.kind}:${only}`,
    // The greeting and sign-off the message starts with are not typing.
    values: { subject, body: body === template ? '' : body, purpose },
    restore: (v) => {
      setSubject(v.subject);
      setBody(v.body || template);
      setPurpose(v.purpose);
    },
  });

  // Clients' own opt-ins are checked as it sends; for leads the list shows only who agreed.
  const leadPurpose = target.kind === 'leads' ? purpose : null;
  useEffect(() => {
    let cancelled = false;
    setRecipients(null);
    const load = target.kind === 'people' ? previewPeopleRecipients(target.personIds) : previewLeadRecipients(target.emails, purpose);
    load.then(
      (rows) => !cancelled && setRecipients(rows),
      (error: Error) => !cancelled && setLoadError(friendlyError(error, t)),
    );
    return () => {
      cancelled = true;
    };
    // The target is fixed for the dialog's life; an advertisement goes to fewer leads.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the target is fixed for the dialog's life
  }, [leadPurpose]);

  const canSend =
    !!tenant &&
    !!recipients &&
    recipients.length > 0 &&
    subject.trim().length > 0 &&
    subject.trim().length <= 200 &&
    body.trim().length <= 5000 &&
    blastBodyHasMessage(body, template) &&
    !sending &&
    !result?.ok;

  const send = async () => {
    if (!tenant || !recipients) return;
    setSending(true);
    setResult(null);
    try {
      const outcome = await sendEmail(
        tenant.id,
        target.kind === 'people'
          ? target
          : { kind: 'leads', emails: recipients.map((r) => r.recipient_email) },
        { subject: subject.trim(), body: body.trim(), purpose },
      );
      if (outcome.failed === 0) kept.done();
      setResult({
        ok: outcome.failed === 0,
        text:
          outcome.failed > 0
            ? `${t('pages.notifications.send_success', { sent: outcome.sent, total: outcome.total })} — ${t('pages.notifications.send_partial', { failed: outcome.failed })}`
            : t('pages.notifications.send_success', { sent: outcome.sent, total: outcome.total }),
      });
    } catch (error) {
      setResult({ ok: false, text: friendlyError(error, t, 'pages.notifications.error_generic') });
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal isOpen title={t('client_actions.email.title')} onClose={onClose} size="lg">
      <div className="space-y-4">
        <KeptTyping kept={kept} />
        <section aria-labelledby={`${id}-to`} className="space-y-1">
          <h3 id={`${id}-to`} className="text-sm font-medium">
            {t('client_actions.email.to')}
          </h3>
          {loadError && (
            <p role="alert" className="text-sm text-destructive">
              {loadError}
            </p>
          )}
          {!recipients && !loadError && <p className="text-sm text-muted-foreground">{t('common.loading')}</p>}
          {recipients && recipients.length === 0 && (
            <p role="status" className="text-sm">
              {t(leadPurpose === 'marketing' ? 'client_actions.email.nobody_agreed' : 'client_actions.email.nobody')}
            </p>
          )}
          {recipients && recipients.length > 0 && (
            <ul className="max-h-40 overflow-y-auto text-sm" data-testid="email-recipients">
              {recipients.map((r) => (
                <li key={r.recipient_email}>
                  {r.recipient_name ?? r.recipient_email} <span dir="ltr" className="text-muted-foreground">{r.recipient_email}</span>
                </li>
              ))}
            </ul>
          )}
          {recipients && target.kind === 'leads' && recipients.length < asked && (
            <p className="text-xs text-muted-foreground">
              {t(
                leadPurpose === 'marketing'
                  ? 'client_actions.email.leads_left_out_news'
                  : classes
                    ? 'client_actions.email.leads_left_out'
                    : 'client_actions.email.leads_left_out_general',
                { count: asked - recipients.length },
              )}
            </p>
          )}
          {recipients && target.kind === 'people' && recipients.length > 0 && (
            <p className="text-xs text-muted-foreground">{t('client_actions.email.people_hint')}</p>
          )}
        </section>

        <div className="space-y-1">
          <label htmlFor={`${id}-subject`} className="block text-sm font-medium">
            {t('pages.notifications.subject_label')}
          </label>
          <input
            id={`${id}-subject`}
            className="w-full border rounded px-3 py-2"
            maxLength={200}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-body`} className="block text-sm font-medium">
            {t('pages.notifications.body_label')}
          </label>
          <textarea
            id={`${id}-body`}
            dir="auto"
            rows={8}
            className="w-full border rounded px-3 py-2"
            maxLength={5000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium">{t('client_actions.email.purpose_legend')}</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name={`${id}-purpose`} checked={purpose === 'service'} onChange={() => setPurpose('service')} />
            {t(
              target.kind === 'leads'
                ? 'client_actions.email.purpose_service_leads'
                : classes
                  ? 'client_actions.email.purpose_service'
                  : 'client_actions.email.purpose_service_general',
            )}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name={`${id}-purpose`} checked={purpose === 'marketing'} onChange={() => setPurpose('marketing')} />
            {t('client_actions.email.purpose_marketing')}
          </label>
        </fieldset>

        {result && (
          <p role={result.ok ? 'status' : 'alert'} className={result.ok ? 'text-sm text-green-800' : 'text-sm text-destructive'}>
            {result.text}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            {result?.ok ? t('common.close') : t('common.cancel')}
          </Button>
          {!result?.ok && (
            <Button variant="primary" disabled={!canSend} isLoading={sending} onClick={send}>
              {t('client_actions.email.send', { count: recipients?.length ?? 0 })}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
