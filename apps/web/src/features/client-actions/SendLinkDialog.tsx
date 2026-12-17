import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { useWorkModes } from '@/hooks/useWorkModes';
import { useNamedForms } from '@/features/crm/hooks/useNamedForms';
import { errorKey, sendLink } from '@/features/crm/components/SendFormSection';
import { classLinkUrl, enrolLinkUrl, enrolReminderEmail, studioLinkEmail, todayIn, FORM_TIME_ZONE } from '@shared/index';
import { useTenant } from '@/hooks/useTenant';
import { useClasses } from '@/features/classes/hooks/useClasses';
import { tenantOrigin } from '@/lib/tenantUrl';
import { uniqueEmails, type ClientTarget } from './clientActionsService';
import { ClassLinkPicker, type PickableClass } from './ClassLinkPicker';
import { commonSuggestions, suggestClasses } from './classSuggestions';
import { EnrolTextEditor } from '@/features/enrol-text/EnrolTextEditor';
import { enrolTextForEditing, enrolTextToSave, saveEnrolText, useEnrolText } from '@/features/enrol-text/enrolTextService';
import type { EnrolText, StudioTextKey } from '@shared/index';

type Choice =
  | { kind: 'class_link' }
  | { kind: 'enrol_reminder' }
  | { kind: 'booking_link' }
  | { kind: 'form'; slug: string | null };

/**
 * Pure: the links the studio can send: its class list, a reminder to enrol (with the enrol link),
 * its booking page, the general form, each open form.
 */
export function linkChoices(
  modes: { classes: boolean; appointments: boolean },
  forms: ReadonlyArray<{ slug: string; name: string; active: boolean; ends_on: string | null }>,
  today: string,
): Array<{ value: string; choice: Choice; label: { key: string; name?: string } }> {
  const out: Array<{ value: string; choice: Choice; label: { key: string; name?: string } }> = [];
  if (modes.classes) {
    out.push({ value: 'class_link', choice: { kind: 'class_link' }, label: { key: 'client_actions.link.class_link' } });
    out.push({ value: 'enrol_reminder', choice: { kind: 'enrol_reminder' }, label: { key: 'client_actions.link.enrol_reminder' } });
  }
  if (modes.appointments) out.push({ value: 'booking_link', choice: { kind: 'booking_link' }, label: { key: 'client_actions.link.booking_link' } });
  for (const form of forms) {
    if (!form.active || (form.ends_on && form.ends_on < today)) continue;
    out.push({ value: `form:${form.slug}`, choice: { kind: 'form', slug: form.slug }, label: { key: 'client_actions.link.form', name: form.name } });
  }
  out.push({ value: 'form:', choice: { kind: 'form', slug: null }, label: { key: 'client_actions.link.general_form' } });
  return out;
}

/**
 * Email a link (the class list, the booking page, or one of the studio's forms such as the trial
 * form) to one client or every ticked client or lead. Each gets their own email, greeted by name.
 */
export function SendLinkDialog({
  recipients,
  onClose,
  onSent,
  initialChoice,
  title,
}: {
  recipients: ClientTarget[];
  onClose: () => void;
  /** Start on this link, e.g. 'class_link' from a lead's own Send class list button. */
  initialChoice?: string;
  /** The dialog's title (default "Send a form or link"). */
  title?: string;
  /** Called with the emails it reached (the Leads table moves New leads to Contacted). */
  onSent?: (emails: string[]) => void;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const modes = useWorkModes();
  const { forms } = useNamedForms();
  const choices = linkChoices(modes, forms, todayIn(FORM_TIME_ZONE));
  const [value, setValue] = useState<string | null>(initialChoice ?? null);
  const chosen = choices.find((c) => c.value === (value ?? choices[0]?.value)) ?? null;
  const tenant = useTenant();

  // Class link: choose the classes (prefilled from what we know about them), and see the email.
  const { classes: rawClasses } = useClasses({ enabled: modes.classes });
  const classes = useMemo(() => ((rawClasses ?? []) as PickableClass[]), [rawClasses]);
  const suggested = useMemo(
    () => commonSuggestions(recipients.map((r) => suggestClasses(classes, r.classHints))),
    [classes, recipients],
  );
  const [pickedIds, setPickedIds] = useState<string[] | null>(null);
  const classIds = pickedIds ?? suggested;
  const isClassLink = chosen?.choice.kind === 'class_link';
  const isEnrolReminder = chosen?.choice.kind === 'enrol_reminder';
  const picksClasses = isClassLink || isEnrolReminder;
  // The studio's own words, saved once and used every time: enrol reminder (owner, 16 Dec 2026)
  // and class list email (owner, 17 Dec 2026).
  const studioName = tenant?.name || tenant?.subdomain || '';
  const textKey: StudioTextKey | null = isEnrolReminder ? 'enrol_text' : isClassLink ? 'class_link_text' : null;
  const savedEnrol = useEnrolText(modes.classes, 'enrol_text');
  const savedClassLink = useEnrolText(modes.classes, 'class_link_text');
  const savedText = textKey === 'class_link_text' ? savedClassLink : savedEnrol;
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<Partial<Record<StudioTextKey, EnrolText>>>({});
  const textDraft = textKey ? drafts[textKey] ?? null : null;
  const ownText = useMemo(
    () => (textKey ? textDraft ?? enrolTextForEditing(savedText.data, studioName, textKey) : null),
    [textKey, textDraft, savedText.data, studioName],
  );
  // What the email will use: our words left as they are count as "our words", exactly as the server sends it.
  const emailText = useMemo(
    () => (textKey && ownText ? enrolTextToSave(ownText, studioName, textKey) : null),
    [textKey, ownText, studioName],
  );
  const [saveError, setSaveError] = useState(false);
  const preview = useMemo(() => {
    if (!picksClasses || !tenant?.subdomain) return null;
    const first = uniqueEmails(recipients)[0];
    const r = recipients.find((x) => x.email?.trim().toLowerCase() === first?.toLowerCase());
    const greet = ((r?.greetName ?? r?.name ?? '').trim().split(/\s+/)[0] || null);
    const picked = classIds
      .map((cid) => classes.find((c) => c.id === cid))
      .filter((c): c is PickableClass => !!c);
    if (isEnrolReminder) {
      return enrolReminderEmail({
        studio: tenant.name || tenant.subdomain,
        recipientName: greet,
        url: enrolLinkUrl(tenantOrigin(tenant.subdomain), picked),
        colour: (tenant as { primary_color?: string | null }).primary_color ?? null,
        classNames: picked.map((c) => c.name),
        text: emailText,
      });
    }
    return studioLinkEmail({
      studio: tenant.name || tenant.subdomain,
      recipientName: greet,
      url: classLinkUrl(tenantOrigin(tenant.subdomain), classIds),
      kind: 'class_link',
      lang: 'en',
      colour: (tenant as { primary_color?: string | null }).primary_color ?? null,
      classNames: classIds.map((cid) => classes.find((c) => c.id === cid)?.name ?? '').filter(Boolean),
      text: emailText,
    });
  }, [picksClasses, isEnrolReminder, tenant, recipients, classIds, classes, emailText]);
  const [sending, setSending] = useState(false);
  const [results, setResults] = useState<Array<{ email: string; ok: boolean; text: string }> | null>(null);

  const emails = uniqueEmails(recipients);
  const withoutEmail = recipients.filter((r) => !r.email?.trim());
  const greetFor = (email: string) => {
    const r = recipients.find((x) => x.email?.trim().toLowerCase() === email.toLowerCase());
    const name = (r?.greetName ?? r?.name ?? '').trim();
    return name.split(/\s+/)[0] || null;
  };

  const send = async () => {
    if (!chosen) return;
    setSending(true);
    setSaveError(false);
    if (textKey && textDraft && tenant?.id) {
      // Save her words first: the email is built on the server from the saved words.
      const next = enrolTextToSave(textDraft, studioName, textKey);
      const before = savedText.data ?? { en: '', he: '' };
      if (next.en !== before.en || next.he !== before.he) {
        try {
          await saveEnrolText(tenant.id, next, textKey);
        } catch {
          setSaveError(true);
          setSending(false);
          return;
        }
      }
    }
    const lang = i18n.language?.startsWith('he') ? 'he' : 'en';
    const out: Array<{ email: string; ok: boolean; text: string }> = [];
    for (const email of emails) {
      const outcome = await sendLink(
        chosen.choice.kind,
        email,
        greetFor(email),
        lang,
        chosen.choice.kind === 'form' ? chosen.choice.slug : null,
        chosen.choice.kind === 'class_link' || chosen.choice.kind === 'enrol_reminder' ? classIds : null,
      );
      out.push({ email, ok: outcome === 'ok', text: outcome === 'ok' ? t('client_actions.link.sent') : t(errorKey(outcome)) });
      setResults([...out]);
    }
    setSending(false);
    const reached = out.filter((r) => r.ok).map((r) => r.email);
    if (reached.length > 0) onSent?.(reached);
  };

  const finished = results !== null && !sending;

  return (
    <Modal isOpen title={title ?? t('client_actions.link.title')} onClose={onClose} size="lg">
      <div className="space-y-4">
        <p className="text-sm">
          <span className="font-medium">{t('client_actions.link.to')}</span>{' '}
          {emails.length === 0 ? t('client_actions.link.nobody') : emails.length === 1 ? emails[0] : t('client_actions.link.count', { count: emails.length })}
        </p>
        {withoutEmail.length > 0 && (
          <p role="status" className="text-sm text-amber-800">
            {t('client_actions.link.no_email', { names: withoutEmail.map((r) => r.name).join(', ') })}
          </p>
        )}
        {!finished && emails.length > 0 && (
          <div className="space-y-1">
            <label htmlFor={`${id}-what`} className="block text-sm font-medium">
              {t('client_actions.link.what')}
            </label>
            <select
              id={`${id}-what`}
              className="w-full border rounded px-3 py-2"
              value={chosen?.value ?? ''}
              disabled={sending}
              onChange={(e) => setValue(e.target.value)}
            >
              {choices.map((c) => (
                <option key={c.value} value={c.value}>
                  {t(c.label.key, { name: c.label.name })}
                </option>
              ))}
            </select>
          </div>
        )}
        {!finished && emails.length > 0 && picksClasses && classes.length > 0 && (
          <ClassLinkPicker
            classes={classes}
            selected={classIds}
            onChange={setPickedIds}
            hint={isEnrolReminder ? t('client_actions.link.enrol_which_classes_hint') : undefined}
          />
        )}
        {!finished && emails.length > 0 && preview && (
          <details className="rounded border p-2" open>
            <summary className="cursor-pointer text-sm font-medium">
              {t('client_actions.link.preview', { subject: preview.subject })}
            </summary>
            <iframe
              title={t('client_actions.link.preview_frame')}
              sandbox=""
              srcDoc={preview.html}
              className="mt-2 h-72 w-full rounded border bg-white"
            />
          </details>
        )}
        {!finished && emails.length > 0 && textKey && ownText && (
          <div className="space-y-2">
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={editing}
              disabled={sending}
              onClick={() => setEditing((v) => !v)}
            >
              {t('enrol_text.edit')}
            </Button>
            {editing && (
              <>
                <EnrolTextEditor
                  value={ownText}
                  studio={studioName}
                  textKey={textKey}
                  disabled={sending}
                  onChange={(next) => {
                    setSaveError(false);
                    setDrafts((d) => ({ ...d, [textKey]: next }));
                  }}
                />
                <p className="text-xs text-muted-foreground">
                  {t(textKey === 'class_link_text' ? 'enrol_text.send_note_class_link' : 'enrol_text.send_note')}
                </p>
              </>
            )}
            {saveError && (
              <p role="alert" className="text-sm text-destructive">
                {t('enrol_text.save_error')}
              </p>
            )}
          </div>
        )}
        {results && results.length > 0 && (
          <ul className="max-h-40 overflow-y-auto text-sm" aria-live="polite">
            {results.map((r) => (
              <li key={r.email} className={r.ok ? 'text-green-800' : 'text-destructive'}>
                <span dir="ltr">{r.email}</span>: {r.text}
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={sending}>
            {finished ? t('common.close') : t('common.cancel')}
          </Button>
          {!finished && emails.length > 0 && (
            <Button variant="primary" isLoading={sending} disabled={sending || !chosen} onClick={send}>
              {t('client_actions.link.send', { count: emails.length })}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
