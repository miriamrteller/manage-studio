import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { Button } from '@/components/ui/button';
import { SavedMark } from '@/components/ui/saved-mark';
import { Switch } from '@/components/ui/switch';
import { saveStudioEmail, type StudioEmailsData } from '@/features/platform/services/studioEmailService';
import { useSavedField } from '@/hooks/useSavedField';
import { queryKeys } from '@/lib/queryKeys';
import { formatTime } from '@shared/format';
import { STUDIO_EMAIL_LIMITS, type StudioEmailSetting, type StudioTip } from '@shared/studioTips';
import { StudioEmailPreview } from './StudioEmailPreview';

const HOURS = Array.from(
  { length: STUDIO_EMAIL_LIMITS.maxHour - STUDIO_EMAIL_LIMITS.minHour + 1 },
  (_, i) => STUDIO_EMAIL_LIMITS.minHour + i,
);

const isDays = (value: string) => /^\d{1,2}$/.test(value) && Number(value) <= STUDIO_EMAIL_LIMITS.maxDays;

/** One email in Platform → Emails to studios. Each change saves by itself. */
export function StudioEmailRow({ tip, setting }: { tip: StudioTip; setting: StudioEmailSetting }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const [preview, setPreview] = useState(false);
  const save = useMutation({
    // One change at a time, each on top of the last one saved: the days field saves itself a moment
    // after typing, and must not bring back an email just switched off.
    scope: { id: `studio-email-${tip}` },
    mutationFn: async (change: Partial<StudioEmailSetting>) => {
      const saved = qc.getQueryData<StudioEmailsData>(queryKeys.platformStudioEmails())?.settings[tip] ?? setting;
      const next = { ...saved, ...change };
      await saveStudioEmail(tip, next);
      return next;
    },
    onSuccess: (next) => {
      qc.setQueryData<StudioEmailsData>(queryKeys.platformStudioEmails(), (old) => old && { ...old, settings: { ...old.settings, [tip]: next } });
      return qc.invalidateQueries({ queryKey: queryKeys.platformStudioEmails() });
    },
  });
  const days = useSavedField({
    saved: String(setting.days),
    draftKey: `studio-email-days:${tip}`,
    isComplete: isDays,
    onSave: async (value) => {
      if (!isDays(value)) return { ok: false, reason: 'days' };
      await save.mutateAsync({ days: Number(value) });
      return { ok: true };
    },
  });
  const shown = save.isPending ? { ...setting, ...save.variables } : setting;
  const name = t(`platform_emails.tip.${tip}`);
  // Card payments counts from the studio's first plan payment, the others from the day it joined.
  const paying = tip === 'card_payments' ? '_paying' : '';
  const daysWrong = days.status === 'incomplete' || days.status === 'refused';

  return (
    <tr className="border-b align-top">
      <th scope="row" className="px-2 py-3 text-start font-semibold">{name}</th>
      <td className="px-2 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            inputMode="numeric"
            dir="ltr"
            className="w-14 rounded border border-border bg-background px-2 py-1 text-center"
            aria-label={t(`platform_emails.days_label${paying}`, { email: name })}
            aria-invalid={daysWrong || undefined}
            aria-describedby={daysWrong ? `studio-email-days-error-${tip}` : undefined}
            value={days.text}
            onChange={(e) => days.onChange(e.target.value)}
            onBlur={() => void days.save()}
            onKeyDown={(e) => e.key === 'Enter' && void days.save()}
          />
          <span>{t(`platform_emails.days_after${paying}`)}</span>
          <select
            className="rounded border border-border bg-background px-2 py-1"
            aria-label={t('platform_emails.hour_label', { email: name })}
            value={shown.hour}
            disabled={save.isPending}
            onChange={(e) => save.mutate({ hour: Number(e.target.value) })}
          >
            {HOURS.map((h) => (
              <option key={h} value={h}>{formatTime(`${String(h).padStart(2, '0')}:00`, i18n.language)}</option>
            ))}
          </select>
          <SavedMark show={save.isSuccess} />
        </div>
        {daysWrong && (
          <p id={`studio-email-days-error-${tip}`} role="alert" className="mt-1 text-sm text-destructive">
            {t('platform_emails.days_error', { max: STUDIO_EMAIL_LIMITS.maxDays })}
          </p>
        )}
        {save.isError && <p role="alert" className="mt-1 text-sm text-destructive">{t('settings.features.save_failed')}</p>}
      </td>
      <td className="px-2 py-3 text-muted-foreground">{t(`platform_emails.skipped.${tip}`)}</td>
      <td className="px-2 py-3">
        <Button type="button" size="sm" variant="outline" onClick={() => setPreview(true)}>{t('platform_emails.see')}</Button>
        {preview && <StudioEmailPreview tip={tip} onClose={() => setPreview(false)} />}
      </td>
      <td className="px-2 py-3">
        <Switch
          checked={shown.enabled}
          disabled={save.isPending}
          aria-label={t('platform_emails.on_label', { email: name })}
          onCheckedChange={(enabled) => save.mutate({ enabled })}
        />
      </td>
    </tr>
  );
}
