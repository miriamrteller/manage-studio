import { ScrollBox } from '@/components/ui/scroll-box';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { ClassLinkPicker, type PickableClass } from './ClassLinkPicker';
import { EditEmailSection } from '@/features/email-texts/EditEmailSection';
import { useReleasedEditableEmail } from '@/features/email-texts/useEditableEmail';
import {
  TrialService,
  trialPickable,
  trialSuggestions,
  type TrialClass,
} from './trialService';
import type { ClassTrialStatus, LeadTrialSummary } from '@shared/trials';
import { localeFor } from '@shared/format';
import { languageOf } from '@shared/i18n/languages';

/** Pure: "Wed 9 Dec" in the admin's language. */
export function trialDay(date: string, locale: string): string {
  return new Intl.DateTimeFormat(localeFor(locale), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`));
}

/** Pure: the line under a class card, saying what sending would do. */
export function trialNote(s: ClassTrialStatus, t: TFunction, locale: string): string {
  const day = s.date ? trialDay(s.date, locale) : '';
  switch (s.state) {
    case 'available':
      return s.placesLeft === null
        ? t('client_actions.trial.note_available', { day })
        : t('client_actions.trial.note_places', { day, count: s.placesLeft });
    case 'full':
      return t('client_actions.trial.note_full', { day });
    case 'waitlisted':
      return t('client_actions.trial.note_waitlisted');
    case 'sent':
      return t('client_actions.trial.note_sent', { day });
    case 'booked':
      return t('client_actions.trial.note_booked', { day });
    case 'enrolled':
      return t('client_actions.trial.note_enrolled');
    case 'tried':
      return t('client_actions.trial.note_tried');
    default:
      return t('client_actions.trial.note_no_date');
  }
}

export interface TrialRecipient {
  id: string;
  name: string;
  email: string | null;
}

/**
 * Send trial link (owner, 2 Dec 2026): from a lead (or every ticked lead), choose the class or
 * classes as cards (the ones they asked about ticked first), see the email, then send. Each class
 * is its next meeting with a place; a full class puts them on its waiting list instead.
 */
export function SendTrialDialog({
  recipients,
  classes,
  summaries,
  onClose,
  onSent,
}: {
  recipients: TrialRecipient[];
  classes: TrialClass[];
  summaries: Record<string, LeadTrialSummary>;
  onClose: () => void;
  onSent?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = languageOf(i18n.language);
  const targets = recipients.filter((r) => r.email && summaries[r.id]?.canSend);
  const skipped = recipients.filter((r) => !targets.includes(r));
  const single = targets.length === 1 ? summaries[targets[0].id] : null;

  const suggested = useMemo(() => {
    const ids = new Set<string>();
    for (const r of targets) for (const id of trialSuggestions(summaries[r.id])) ids.add(id);
    return [...ids];
  }, [targets, summaries]);
  const [picked, setPicked] = useState<string[] | null>(null);
  const chosen = picked ?? suggested;

  const pickable: PickableClass[] = classes.map((c) => ({ id: c.id, name: (lang === 'he' ? c.he : c.en) || c.en }));
  const disabledIds = single ? single.classes.filter((s) => !trialPickable(s.state)).map((s) => s.offeringId) : [];
  const notes = single
    ? Object.fromEntries(single.classes.map((s) => [s.offeringId, trialNote(s, t, lang)]))
    : undefined;

  // The email as the first lead would get it, for each class chosen.
  const [previews, setPreviews] = useState<Array<{ offeringId: string; subject: string; body: string }>>([]);
  const previewLead = targets[0]?.id ?? null;
  const previewKey = chosen.join(',');
  useEffect(() => {
    let live = true;
    if (!previewLead || chosen.length === 0) {
      setPreviews([]);
      return;
    }
    TrialService.preview(previewLead, chosen)
      .then((r) => live && setPreviews(r.previews))
      .catch(() => live && setPreviews([]));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- previewKey stands for chosen
  }, [previewLead, previewKey]);

  const [sending, setSending] = useState(false);
  const [results, setResults] = useState<Array<{ key: string; ok: boolean; text: string }> | null>(null);
  const className = (id: string) => pickable.find((c) => c.id === id)?.name ?? '';

  // The studio's own words in the trial link email (owner, 17 Dec 2026).
  const words = useReleasedEditableEmail('trial_offer');

  const send = async () => {
    setSending(true);
    if (!(await words.save())) {
      setSending(false);
      return;
    }
    const out: Array<{ key: string; ok: boolean; text: string }> = [];
    for (const r of targets) {
      const mine = chosen.filter((id) => {
        const s = summaries[r.id]?.classes.find((c) => c.offeringId === id);
        return s && trialPickable(s.state);
      });
      if (mine.length === 0) {
        out.push({ key: r.id, ok: false, text: `${r.name}: ${t('client_actions.trial.nothing_to_send')}` });
        setResults([...out]);
        continue;
      }
      try {
        const res = await TrialService.send(r.id, mine);
        for (const x of res.results) {
          const ok = x.outcome === 'sent' || x.outcome === 'waitlisted';
          const what = ok ? t(`client_actions.trial.result_${x.outcome}`) : t('client_actions.trial.result_failed');
          out.push({ key: `${r.id}:${x.offeringId}`, ok, text: `${r.name}, ${className(x.offeringId)}: ${what}` });
        }
      } catch {
        out.push({ key: r.id, ok: false, text: `${r.name}: ${t('client_actions.trial.result_failed')}` });
      }
      setResults([...out]);
    }
    setSending(false);
    if (out.some((x) => x.ok)) onSent?.();
  };

  const finished = results !== null && !sending;

  return (
    <Modal isOpen title={t('client_actions.trial.title')} onClose={onClose} size="lg">
      <div className="space-y-4">
        <p className="text-sm">
          <span className="font-medium">{t('client_actions.link.to')}</span>{' '}
          {targets.length === 0
            ? t('client_actions.link.nobody')
            : targets.length === 1
              ? `${targets[0].name} (${targets[0].email})`
              : t('client_actions.link.count', { count: targets.length })}
        </p>
        {skipped.length > 0 && (
          <p role="status" className="text-sm text-amber-800">
            {t('client_actions.trial.skipped', { names: skipped.map((r) => r.name).join(', ') })}
          </p>
        )}
        {!finished && targets.length > 0 && (
          <ClassLinkPicker
            classes={pickable}
            selected={chosen}
            onChange={setPicked}
            legend={t('client_actions.trial.which_classes')}
            hint={t('client_actions.trial.which_classes_hint')}
            notes={notes}
            disabledIds={disabledIds}
          />
        )}
        {!finished && targets.length > 0 && (
          <EditEmailSection ed={words} disabled={sending} hint={t('email_texts.hint_trial_offer')} />
        )}
        {!finished && previews.length > 0 && (
          <details className="rounded border p-2" open>
            <summary className="cursor-pointer text-sm font-medium">
              {t('client_actions.trial.preview', { count: previews.length })}
            </summary>
            {previews.map((p) => (
              <div key={p.offeringId} className="mt-2 rounded border bg-white p-2">
                <p className="text-sm font-medium">{p.subject}</p>
                <ScrollBox label={p.subject} className="mt-1 max-h-64 overflow-y-auto whitespace-pre-wrap font-sans text-xs" dir="auto">
                  {p.body}
                </ScrollBox>
              </div>
            ))}
          </details>
        )}
        {results && results.length > 0 && (
          <ul className="max-h-40 overflow-y-auto text-sm" aria-live="polite">
            {results.map((r) => (
              <li key={r.key} className={r.ok ? 'text-green-800' : 'text-destructive'}>
                {r.text}
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={sending}>
            {finished ? t('common.close') : t('common.cancel')}
          </Button>
          {!finished && targets.length > 0 && (
            <Button variant="primary" isLoading={sending} disabled={sending || chosen.length === 0} onClick={send}>
              {t('client_actions.trial.send', { count: targets.length })}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
