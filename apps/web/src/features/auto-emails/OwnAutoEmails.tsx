import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AUTO_EMAIL_MAX_PER_STUDIO,
  readyMadeAutoEmailsFor,
  type AutoEmailModes,
  type AutoEmailRule,
  type AutoEmailStarter,
} from '@shared/index';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useTenant } from '@/hooks/useTenant';
import { useWorkModes } from '@/hooks/useWorkModes';
import { friendlyError } from '@/lib/userError';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { AutoEmailDialog } from './AutoEmailDialog';
import { eventKey, useAutoEmailMutations, useAutoEmails } from './autoEmailService';

/** Ready-made welcome and one-year emails (owner, 29 Dec 2026). */
export const READY_MADE_RELEASE = 'ready_made_auto_emails';

function isRule(x: AutoEmailRule | AutoEmailStarter): x is AutoEmailRule {
  return 'enabled' in x;
}

/** "1 day after someone enrols", "On each pupil's birthday" … in the app's language. */
export function useWhenText() {
  const { t } = useTranslation();
  return (rule: Pick<AutoEmailRule, 'event' | 'direction' | 'days'>, modes: AutoEmailModes) => {
    const event = t(eventKey(rule.event, modes));
    if (rule.direction === 'on' || rule.days === 0) return t('auto_emails.summary_on', { event });
    return t(`auto_emails.summary_${rule.direction}`, { count: rule.days, event });
  };
}

/**
 * Notifications › Automatic emails, at the top: the studio's own automatic emails (owner, 22 Dec
 * 2026). Each with an on/off switch, Edit and Delete, and "Add an automatic email".
 */
export function OwnAutoEmails() {
  const { t } = useTranslation();
  const id = useId();
  const tenant = useTenant();
  const modes = useWorkModes();
  const list = useAutoEmails();
  const { setEnabled, remove, save } = useAutoEmailMutations();
  const whenText = useWhenText();
  const readyMadeShown = useIsReleased()(READY_MADE_RELEASE);
  const [editing, setEditing] = useState<AutoEmailRule | AutoEmailStarter | 'new' | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  if (!tenant) return null;
  const studio = tenant.name || tenant.subdomain || '';
  const rules = list.data ?? [];
  const full = rules.length >= AUTO_EMAIL_MAX_PER_STUDIO;
  const failure = setEnabled.error ?? remove.error ?? save.error ?? list.error;
  // Ready-made emails the studio hasn't saved yet: listed switched off, to edit or switch on.
  const readyMade = readyMadeShown && !list.isLoading && !full ? readyMadeAutoEmailsFor(studio, modes, rules) : [];
  const switchOn = (s: AutoEmailStarter) =>
    save.mutate({
      id: null,
      draft: { name: t(`auto_emails.starter.${s.id}`), event: s.event, direction: s.direction, days: s.days, offering_id: null, kind: s.kind, words: structuredClone(s.words) },
      starter: s.id,
      enabled: true,
    });
  const kindChip = (kind: AutoEmailRule['kind']) => (
    <span className={`rounded-full px-2 py-0.5 text-xs ${kind === 'marketing' ? 'bg-orange-100 text-orange-900' : 'bg-primary/10 text-foreground'}`}>
      {t(kind === 'marketing' ? 'auto_emails.kind_marketing_short' : modes.classes ? 'auto_emails.kind_service_short' : 'auto_emails.kind_service_short_general')}
    </span>
  );

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-3 rounded-md border-2 border-primary/60 p-4">
      <div className="space-y-1">
        <h2 id={`${id}-title`} className="text-lg font-semibold text-foreground">
          {t('auto_emails.title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('auto_emails.description')}</p>
      </div>

      {list.isLoading && <p role="status">{t('common.loading')}</p>}
      {failure instanceof Error && (
        <div className="alert-error" role="alert">
          {friendlyError(failure, t)}
        </div>
      )}
      {!list.isLoading && rules.length === 0 && readyMade.length === 0 && <p className="text-sm text-muted-foreground">{t('auto_emails.empty')}</p>}

      {rules.length > 0 && (
        <ul className="divide-y">
          {rules.map((rule) => (
            <li key={rule.id} className="flex flex-wrap items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{rule.name || rule.words.subject.en || rule.words.subject.he}</p>
                <p className="text-xs text-muted-foreground">{whenText(rule, modes)}</p>
                {rule.event === 'last_visit' && <p className="text-xs text-muted-foreground">{t('auto_emails.left_note')}</p>}
              </div>
              {kindChip(rule.kind)}
              <Switch
                checked={rule.enabled}
                disabled={setEnabled.isPending}
                aria-label={t('auto_emails.switch_label', { name: rule.name })}
                onCheckedChange={(enabled) => setEnabled.mutate({ id: rule.id, enabled })}
              />
              {deleting === rule.id ? (
                <span className="flex flex-wrap items-center gap-2 text-sm" role="group">
                  <span>{t('auto_emails.delete_confirm', { name: rule.name })}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    isLoading={remove.isPending}
                    onClick={() => remove.mutate(rule.id, { onSettled: () => setDeleting(null) })}
                  >
                    {t('auto_emails.delete_yes')}
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setDeleting(null)}>
                    {t('auto_emails.keep')}
                  </Button>
                </span>
              ) : (
                <span className="flex gap-1">
                  <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(rule)}>
                    {t('auto_emails.edit')}
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setDeleting(rule.id)}>
                    {t('auto_emails.delete')}
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {readyMade.length > 0 && (
        <ul className="divide-y" aria-label={t('auto_emails.ready_made_label')}>
          {readyMade.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{t(`auto_emails.starter.${s.id}`)}</p>
                <p className="text-xs text-muted-foreground">{whenText(s, modes)}</p>
                <p className="text-xs text-muted-foreground">{t('auto_emails.ready_made_note')}</p>
              </div>
              {kindChip(s.kind)}
              <Switch
                checked={false}
                disabled={save.isPending}
                aria-label={t('auto_emails.switch_label', { name: t(`auto_emails.starter.${s.id}`) })}
                onCheckedChange={(on) => on && switchOn(s)}
              />
              <span className="flex gap-1">
                <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(s)}>
                  {t('auto_emails.edit')}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {full ? (
        <p className="text-sm text-muted-foreground">{t('auto_emails.limit', { max: AUTO_EMAIL_MAX_PER_STUDIO })}</p>
      ) : (
        <Button type="button" variant="primary" onClick={() => setEditing('new')} disabled={list.isLoading}>
          {`+ ${t('auto_emails.add')}`}
        </Button>
      )}

      {editing !== null && (
        <AutoEmailDialog
          open
          onClose={() => setEditing(null)}
          rule={editing === 'new' || !isRule(editing) ? null : editing}
          readyMade={editing !== 'new' && !isRule(editing) ? editing : null}
          studio={studio}
          modes={modes}
        />
      )}
    </section>
  );
}
