import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { FormTextarea } from '@/components/ui/form';
import { readTenantSetting, saveTenantSettings } from '@/services/tenantSettings';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useTenant } from '@/hooks/useTenant';
import queryClient from '@/lib/query-client';
import { EditEmailSection } from '@/features/email-texts/EditEmailSection';
import { useEditableEmail } from '@/features/email-texts/useEditableEmail';
import { AutomaticEmailWords } from '@/features/email-texts/AutomaticEmailWords';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { localeFor } from '@shared/format';

import { queryKeys } from '@/lib/queryKeys';
import { directionOf } from '@shared/i18n/languages';

export interface ClassReminders {
  morning: boolean;
  no_class: boolean;
  /** Automatic reminders to enrol, to people who enquired or came to a trial (owner, 13 Dec 2026). */
  enrol: boolean;
  wear_en: string;
  wear_he: string;
  closed_dates: string[];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseClassRemindersSetting(raw: unknown): ClassReminders {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const dates = Array.isArray(obj.closed_dates)
    ? [...new Set(obj.closed_dates.filter((d): d is string => typeof d === 'string' && ISO_DATE.test(d)))].sort()
    : [];
  return {
    morning: obj.morning === true,
    no_class: obj.no_class === true,
    // On unless switched off (owner, 15 Dec 2026).
    enrol: obj.enrol !== false,
    wear_en: typeof obj.wear_en === 'string' ? obj.wear_en : '',
    wear_he: typeof obj.wear_he === 'string' ? obj.wear_he : '',
    closed_dates: dates,
  };
}

/** The saved setting with this page's fields replaced; other keys (e.g. `trial`) kept. */
export function mergeClassReminders(raw: unknown, next: ClassReminders): Record<string, unknown> {
  const base = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return { ...base, ...next };
}

/**
 * Notifications -> Automatic emails -> Classes (only for studios with Classes): the morning-of class reminder and the
 * "no class" notice 6 days ahead (the day after the previous class), to enrolled families. Saved to
 * tenants.class_reminders; run-class-reminders sends them every morning.
 * Holidays are skipped automatically; closed dates add the studio's own days off.
 */
export function ClassRemindersSetting() {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const id = useId();
  const [draft, setDraft] = useState<ClassReminders | null>(null);
  const [newDate, setNewDate] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  // The enrol reminder's words (owner, 16 and 17 Dec 2026): saved in tenants.email_texts with Save.
  const enrolEd = useEditableEmail('enrol_reminder');
  // Edit words for the class emails, once saved as on (owner, 23 Dec 2026).
  const editWords = useIsReleased()('edit_automatic_emails');

  const saved = useQuery({
    queryKey: queryKeys.classReminders(tenant?.id),
    enabled: Boolean(tenant?.id),
    queryFn: async () => {
      return parseClassRemindersSetting(await readTenantSetting(tenant!.id, 'class_reminders'));
    },
  });

  useEffect(() => {
    if (saved.data) setDraft(saved.data);
  }, [saved.data]);

  const kept = useKeptTyping({
    key: 'class-reminders',
    values: { ...draft, newDate },
    restore: ({ newDate: date, ...typed }) => {
      setDraft((d) => d && { ...d, ...typed });
      setNewDate(date);
    },
    ready: draft !== null,
  });

  const save = useMutation({
    mutationFn: async (next: ClassReminders) => {
      // Keep settings this page does not show (e.g. the free trial dates, class_reminders.trial).
      const merged = mergeClassReminders(await readTenantSetting(tenant!.id, 'class_reminders'), next);
      await saveTenantSettings(tenant!.id, { class_reminders: merged });
      if (!(await enrolEd.save())) throw new Error('enrol words not saved');
    },
    onSuccess: async () => {
      kept.done();
      setMessage(t('pages.notifications.reminders.saved'));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.classReminders() }),
      ]);
    },
    onError: () => setMessage(t('pages.notifications.reminders.error')),
  });

  if (!tenant) return null;
  if (saved.isLoading || !draft) return <p role="status">{t('common.loading')}</p>;

  const update = (patch: Partial<ClassReminders>) => {
    setMessage(null);
    setDraft({ ...draft, ...patch });
  };
  const withNewDate = (): ClassReminders =>
    ISO_DATE.test(newDate)
      ? { ...draft, closed_dates: [...new Set([...draft.closed_dates, newDate])].sort() }
      : draft;
  const addDate = () => {
    update(withNewDate());
    setNewDate('');
  };
  /** A date picked but not added yet counts too: Save never says "Saved" with it left out. */
  const saveAll = () => {
    save.mutate(withNewDate());
    addDate();
  };
  const dayLabel = (iso: string) =>
    new Intl.DateTimeFormat(localeFor(i18n.language), {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${iso}T12:00:00Z`));

  return (
    <section className="space-y-4" aria-labelledby={`${id}-title`}>
      <KeptTyping kept={kept} />
      <div className="space-y-1">
        <h4 id={`${id}-title`} className="text-sm font-medium text-foreground">
          {t('pages.notifications.reminders.title')}
        </h4>
        <p className="text-sm text-muted-foreground">{t('pages.notifications.reminders.description')}</p>
      </div>

      <div className="flex items-start gap-2 text-sm">
        <input
          id={`${id}-morning`}
          type="checkbox"
          className="mt-1"
          checked={draft.morning}
          onChange={(e) => update({ morning: e.target.checked })}
          aria-describedby={`${id}-morning-hint`}
        />
        <div>
          <label htmlFor={`${id}-morning`} className="font-medium">
            {t('pages.notifications.reminders.morning_label')}
          </label>
          <p id={`${id}-morning-hint`} className="text-xs text-muted-foreground">
            {t('pages.notifications.reminders.morning_hint')}
          </p>
          {editWords && saved.data?.morning && (
            <AutomaticEmailWords emailKey="class_morning" hint={t('email_texts.hint_class_morning')} />
          )}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {(['en', 'he'] as const).map((lng) => (
          <div key={lng} dir={directionOf(lng)} lang={lng}>
            <FormTextarea
              htmlFor={`${id}-wear-${lng}`}
              label={t(`pages.notifications.reminders.wear_${lng}`)}
              value={draft[`wear_${lng}`]}
              rows={3}
              maxLength={1000}
              onChange={(e) => update({ [`wear_${lng}`]: e.target.value } as Partial<ClassReminders>)}
            />
          </div>
        ))}
      </div>

      <div className="flex items-start gap-2 text-sm">
        <input
          id={`${id}-no_class`}
          type="checkbox"
          className="mt-1"
          checked={draft.no_class}
          onChange={(e) => update({ no_class: e.target.checked })}
          aria-describedby={`${id}-no_class-hint`}
        />
        <div>
          <label htmlFor={`${id}-no_class`} className="font-medium">
            {t('pages.notifications.reminders.no_class_label')}
          </label>
          <p id={`${id}-no_class-hint`} className="text-xs text-muted-foreground">
            {t('pages.notifications.reminders.no_class_hint')}
          </p>
          {editWords && saved.data?.no_class && (
            <AutomaticEmailWords emailKey="no_class" hint={t('email_texts.hint_no_class')} />
          )}
        </div>
      </div>

      <div className="flex items-start gap-2 text-sm">
        <input
          id={`${id}-enrol`}
          type="checkbox"
          className="mt-1"
          checked={draft.enrol}
          onChange={(e) => update({ enrol: e.target.checked })}
          aria-describedby={`${id}-enrol-hint`}
        />
        <div>
          <label htmlFor={`${id}-enrol`} className="font-medium">
            {t('pages.notifications.reminders.enrol_label')}
          </label>
          <p id={`${id}-enrol-hint`} className="text-xs text-muted-foreground">
            {t('pages.notifications.reminders.enrol_hint')}
          </p>
          <EditEmailSection
            ed={enrolEd}
            hint={t('email_texts.hint_enrol_reminder')}
            note={t('email_texts.settings_note_enrol_reminder')}
          />
        </div>
      </div>

      <fieldset className="space-y-2 rounded-md border p-3">
        <legend className="text-sm font-medium px-1">{t('pages.notifications.reminders.closed_legend')}</legend>
        <p className="text-xs text-muted-foreground">{t('pages.notifications.reminders.closed_hint')}</p>
        {draft.closed_dates.length > 0 && (
          <ul className="space-y-1 text-sm">
            {draft.closed_dates.map((d) => (
              <li key={d} className="flex items-center gap-2">
                <span>{dayLabel(d)}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => update({ closed_dates: draft.closed_dates.filter((x) => x !== d) })}
                  aria-label={t('pages.notifications.reminders.remove_date', { date: dayLabel(d) })}
                >
                  {t('common.remove')}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-sm" htmlFor={`${id}-date`}>
            {t('pages.notifications.reminders.add_date')}
          </label>
          <input
            id={`${id}-date`}
            type="date"
            className="rounded border border-gray-300 px-2 py-1"
            value={newDate}
            onChange={(e) => setNewDate(e.target.value)}
          />
          <Button variant="secondary" size="sm" onClick={addDate} disabled={!ISO_DATE.test(newDate)}>
            {t('common.add')}
          </Button>
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" onClick={saveAll} disabled={save.isPending}>
          {t('common.save')}
        </Button>
        {message && (
          <p role="status" aria-live="polite" className="text-sm">
            {message}
          </p>
        )}
      </div>
    </section>
  );
}
