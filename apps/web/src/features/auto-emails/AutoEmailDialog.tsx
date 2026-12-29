import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AUTO_EMAIL_EVENT_RULES,
  AUTO_EMAIL_KINDS,
  AUTO_EMAIL_MAX_DAYS,
  AUTO_EMAIL_SLOTS,
  autoEmailEventsFor,
  autoEmailGiftAllowed,
  autoEmailSlotMax,
  autoEmailStartersFor,
  autoEmailWordsReady,
  checkEmailWords,
  cleanEmailText,
  type AutoEmailDirection,
  type AutoEmailEvent,
  type AutoEmailModes,
  type AutoEmailRule,
  type AutoEmailSlot,
  type AutoEmailStarter,
  type AutoEmailWords,
} from '@shared/index';
import { directionOf, languageOf, otherLanguage, type Language } from '@shared/i18n/languages';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { FormInput, FormSelect, FormTextarea } from '@/components/ui/form';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { GiftSection } from './GiftSection';
import { giftFormOf, giftFromForm, type GiftForm, type GiftProblem } from './giftForm';
import { translateWords } from '@/features/email-texts/emailTextService';
import {
  BIRTHDAY_EVERY_STUDIO_RELEASE,
  EMAIL_GIFTS_RELEASE,
  eventKey,
  offeringsForEvent,
  sendAutoEmailTest,
  useAutoEmailMutations,
  useHasBirthdays,
  useOfferingChoices,
  type AutoEmailDraft,
} from './autoEmailService';

type PerSlot<T> = Record<AutoEmailSlot, T>;
const falses = (): PerSlot<boolean> => ({ subject: false, message: false, signoff: false });

function draftFromStarter(s: AutoEmailStarter, name: string): AutoEmailDraft {
  return {
    name,
    event: s.event,
    direction: s.direction,
    days: s.days,
    offering_id: null,
    kind: s.kind,
    words: structuredClone(s.words),
  };
}

function draftFromRule(r: AutoEmailRule): AutoEmailDraft {
  return {
    name: r.name,
    event: r.event,
    direction: r.direction,
    days: r.days,
    offering_id: r.offering_id,
    kind: r.kind,
    words: structuredClone(r.words),
  };
}

function cleanSlot(slot: AutoEmailSlot, value: string): string {
  const v = cleanEmailText(value, autoEmailSlotMax(slot));
  return slot === 'subject' ? v.replace(/\s*\n\s*/g, ' ') : v;
}

/**
 * Add or edit one of the studio's own automatic emails (owner, 22 Dec 2026, as shown on the plan):
 * start from a filled-in starting point, check when it goes, who for and what kind, check the
 * words, then Save (it is on). The studio writes in the language it uses the app in; the other
 * language is written for it and can be changed, as in every editable email.
 */
export function AutoEmailDialog({
  open,
  onClose,
  rule,
  studio,
  modes,
  readyMade = null,
}: {
  open: boolean;
  onClose: () => void;
  /** Editing this one; null to add. */
  rule: AutoEmailRule | null;
  /** Editing a ready-made email the studio hasn't saved yet: saved switched off, with its starter. */
  readyMade?: AutoEmailStarter | null;
  studio: string;
  modes: AutoEmailModes;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const lang: Language = languageOf(i18n.language);
  const other: Language = otherLanguage(lang);
  // Birthday emails for studios without classes come with the birthday_every_studio release.
  const birthdayShown = useIsReleased()(BIRTHDAY_EVERY_STUDIO_RELEASE) || modes.classes;
  const giftsShown = useIsReleased()(EMAIL_GIFTS_RELEASE);
  const starters = useMemo(
    () => autoEmailStartersFor(studio, modes).filter((s) => birthdayShown || s.event !== 'birthday'),
    [studio, modes, birthdayShown],
  );
  const events = useMemo(
    () => autoEmailEventsFor(modes).filter((e) => birthdayShown || e !== 'birthday'),
    [modes, birthdayShown],
  );
  const offerings = useOfferingChoices();
  const { save } = useAutoEmailMutations();

  const editing = rule !== null || readyMade !== null;
  const [starterId, setStarterId] = useState<string | null>(editing ? null : (starters[0]?.id ?? null));
  const [draft, setDraft] = useState<AutoEmailDraft>(() =>
    rule
      ? draftFromRule(rule)
      : readyMade
        ? draftFromStarter(readyMade, t(`auto_emails.starter.${readyMade.id}`))
        : draftFromStarter(starters[0], t(`auto_emails.starter.${starters[0].id}`)),
  );
  const [giftForm, setGiftForm] = useState<GiftForm>(() => giftFormOf(rule?.gift ?? null));
  const [giftProblem, setGiftProblem] = useState<GiftProblem | null>(null);
  const [stale, setStale] = useState<PerSlot<boolean>>(falses);
  const [ownOther, setOwnOther] = useState<PerSlot<boolean>>(falses);
  const [changingOther, setChangingOther] = useState<PerSlot<boolean>>(falses);
  const [translating, setTranslating] = useState<PerSlot<boolean>>(falses);
  const [translateFailed, setTranslateFailed] = useState<PerSlot<boolean>>(falses);
  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);

  // Each box keeps, with its words, whether its other language is still to be written.
  const { words, ...choices } = draft;
  const boxOf = (slot: AutoEmailSlot) => ({ ...words[slot], stale: stale[slot], own: ownOther[slot] });
  const kept = useKeptTyping({
    key: open ? `auto-email:${rule?.id ?? (readyMade ? `ready-${readyMade.id}` : 'new')}` : null,
    values: { starterId, giftForm, ...choices, subject: boxOf('subject'), message: boxOf('message'), signoff: boxOf('signoff') },
    restore: ({ starterId: starter, giftForm: keptGift, subject, message, signoff, ...typed }) => {
      setGiftForm(keptGift);
      const wordsOf = ({ en, he }: typeof subject) => ({ en, he });
      setStarterId(starter);
      setStale({ subject: subject.stale, message: message.stale, signoff: signoff.stale });
      setOwnOther({ subject: subject.own, message: message.own, signoff: signoff.own });
      setDraft({ ...typed, words: { subject: wordsOf(subject), message: wordsOf(message), signoff: wordsOf(signoff) } });
    },
  });

  const langName = (l: Language) => t(`email_texts.lang_${l}`);
  const update = (patch: Partial<AutoEmailDraft>) => {
    setStatus(null);
    setDraft((d) => ({ ...d, ...patch }));
  };

  const pickStarter = (s: AutoEmailStarter) => {
    setStarterId(s.id);
    setStale(falses());
    setOwnOther(falses());
    setChangingOther(falses());
    setTranslateFailed(falses());
    setStatus(null);
    setDraft(draftFromStarter(s, s.id === 'blank' ? '' : t(`auto_emails.starter.${s.id}`)));
  };

  const setEvent = (event: AutoEmailEvent) => {
    const allowed = AUTO_EMAIL_EVENT_RULES[event].directions;
    const direction = allowed.includes(draft.direction) ? draft.direction : allowed[0];
    const fits = offeringsForEvent(event, offerings.data ?? [], draft.offering_id).some((o) => o.id === draft.offering_id);
    update({ event, direction, days: direction === 'on' ? 0 : Math.max(1, draft.days), offering_id: fits ? draft.offering_id : null });
  };

  const setOwn = (slot: AutoEmailSlot, value: string) => {
    setStale((s) => ({ ...s, [slot]: !ownOther[slot] }));
    update({ words: { ...draft.words, [slot]: { ...draft.words[slot], [lang]: value } } });
  };
  const setOther = (slot: AutoEmailSlot, value: string) => {
    setStale((s) => ({ ...s, [slot]: false }));
    setOwnOther((o) => ({ ...o, [slot]: true }));
    update({ words: { ...draft.words, [slot]: { ...draft.words[slot], [other]: value } } });
  };

  /** Writes the other language from the studio's words; returns the words to use. */
  const writeOther = async (slot: AutoEmailSlot, words: AutoEmailWords): Promise<AutoEmailWords> => {
    const source = cleanSlot(slot, words[slot][lang]);
    if (!source) return { ...words, [slot]: { en: '', he: '' } };
    setTranslating((x) => ({ ...x, [slot]: true }));
    const text = await translateWords(source, lang);
    setTranslating((x) => ({ ...x, [slot]: false }));
    setTranslateFailed((f) => ({ ...f, [slot]: text === null }));
    if (text === null) return words;
    return { ...words, [slot]: { ...words[slot], [other]: cleanSlot(slot, text) } };
  };

  const refreshOther = async (slot: AutoEmailSlot) => {
    if (!stale[slot]) return;
    const next = await writeOther(slot, draft.words);
    setStale((s) => ({ ...s, [slot]: false }));
    setDraft((d) => ({ ...d, words: { ...d.words, [slot]: next[slot] } }));
  };

  /** Every language written and cleaned, ready to save or test. */
  const finalWords = async (): Promise<AutoEmailWords> => {
    let words = draft.words;
    for (const slot of AUTO_EMAIL_SLOTS) if (stale[slot]) words = await writeOther(slot, words);
    setStale(falses());
    const clean = (slot: AutoEmailSlot) => ({ en: cleanSlot(slot, words[slot].en), he: cleanSlot(slot, words[slot].he) });
    const out = { subject: clean('subject'), message: clean('message'), signoff: clean('signoff') };
    setDraft((d) => ({ ...d, words: out }));
    return out;
  };

  const onTest = async () => {
    setTesting(true);
    setStatus(null);
    const words = await finalWords();
    if (!autoEmailWordsReady(words)) {
      setTesting(false);
      setStatus({ tone: 'error', text: t('auto_emails.words_needed') });
      return;
    }
    const giftResult = giftAllowed ? giftFromForm(giftForm) : { gift: null };
    if ('problem' in giftResult) {
      setTesting(false);
      setGiftProblem(giftResult.problem);
      return;
    }
    const result = await sendAutoEmailTest({
      words,
      kind: draft.kind,
      offering_id: draft.offering_id,
      gift: giftResult.gift,
      event: draft.event,
    });
    setTesting(false);
    setStatus(
      result.ok
        ? { tone: 'ok', text: t('auto_emails.test_sent', { email: result.to }) }
        : { tone: 'error', text: t(result.reason === 'daily_limit' ? 'auto_emails.test_limit' : 'auto_emails.test_failed') },
    );
  };

  const onSave = async () => {
    setSaving(true);
    setStatus(null);
    const words = await finalWords();
    if (!autoEmailWordsReady(words)) {
      setSaving(false);
      setStatus({ tone: 'error', text: t('auto_emails.words_needed') });
      return;
    }
    const giftResult = giftAllowed ? giftFromForm(giftForm) : { gift: null };
    if ('problem' in giftResult) {
      setSaving(false);
      setGiftProblem(giftResult.problem);
      return;
    }
    const gift = giftResult.gift;
    const name = draft.name.trim() || words.subject[lang] || words.subject[other];
    try {
      await save.mutateAsync(
        readyMade && !rule
          ? { id: null, draft: { ...draft, name, words, gift }, starter: readyMade.id, enabled: false }
          : { id: rule?.id ?? null, draft: { ...draft, name, words, gift } },
      );
      setSaving(false);
      kept.done();
      onClose();
    } catch {
      setSaving(false);
      setStatus({ tone: 'error', text: t('auto_emails.save_failed') });
    }
  };

  const rules = AUTO_EMAIL_EVENT_RULES[draft.event];
  const forChoices = offeringsForEvent(draft.event, offerings.data ?? [], draft.offering_id);
  const eventHint =
    draft.event === 'birthday' ? t(modes.classes ? 'auto_emails.birthday_hint' : 'auto_emails.birthday_hint_general') : draft.event === 'last_visit' ? t('auto_emails.last_visit_hint') : t('auto_emails.event_hint');
  const busy = saving || testing;
  // A gift goes only in news and offers (owner, 29 Dec 2026).
  const giftAllowed = giftsShown && autoEmailGiftAllowed(draft.kind);
  // A friendly note when no client has a birthday yet; "Got it" puts it away (never blocks Save).
  const hasBirthdays = useHasBirthdays(open && draft.event === 'birthday');
  const [birthdayNoteSeen, setBirthdayNoteSeen] = useState(false);
  const showBirthdayNote = draft.event === 'birthday' && hasBirthdays.data === false && !birthdayNoteSeen;

  return (
    <Modal isOpen={open} onClose={onClose} title={t(editing ? 'auto_emails.edit_title' : 'auto_emails.add_title')} size="xl">
      <div className="space-y-5">
        <KeptTyping kept={kept} />
        {!editing && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t('auto_emails.start_from')}</legend>
            <div className="flex flex-wrap gap-2">
              {starters.map((s) => (
                <Button
                  key={s.id}
                  type="button"
                  size="sm"
                  variant={starterId === s.id ? 'primary' : 'secondary'}
                  aria-pressed={starterId === s.id}
                  onClick={() => pickStarter(s)}
                >
                  {t(`auto_emails.starter.${s.id}`)}
                </Button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{t('auto_emails.start_hint')}</p>
          </fieldset>
        )}

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t('auto_emails.when')}</legend>
          <div className="flex flex-wrap items-end gap-2">
            {draft.direction !== 'on' && (
              <div className="w-24">
                <FormInput
                  htmlFor={`${id}-days`}
                  label={t('auto_emails.days_label')}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={AUTO_EMAIL_MAX_DAYS}
                  value={draft.days}
                  onChange={(e) => {
                    const n = Math.round(Number(e.target.value));
                    update({ days: Number.isFinite(n) ? Math.min(AUTO_EMAIL_MAX_DAYS, Math.max(1, n)) : 1 });
                  }}
                />
              </div>
            )}
            {draft.direction !== 'on' && (
              <span className="pb-2 text-sm">{t('auto_emails.days_unit', { count: draft.days })}</span>
            )}
            <div className="w-36">
              <FormSelect
                htmlFor={`${id}-direction`}
                label={t('auto_emails.direction_label')}
                value={draft.direction}
                onChange={(e) => {
                  const direction = e.target.value as AutoEmailDirection;
                  update({ direction, days: direction === 'on' ? 0 : Math.max(1, draft.days) });
                }}
                options={rules.directions.map((d) => ({ value: d, label: t(`auto_emails.direction.${d}`) }))}
              />
            </div>
            <div className="min-w-48 flex-1">
              <FormSelect
                htmlFor={`${id}-event`}
                label={t('auto_emails.event_label')}
                value={draft.event}
                onChange={(e) => setEvent(e.target.value as AutoEmailEvent)}
                options={events.map((ev) => ({ value: ev, label: t(eventKey(ev, modes)) }))}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{eventHint}</p>
          {showBirthdayNote && (
            <div role="status" className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950">
              <p className="min-w-0 flex-1">{t('auto_emails.no_birthdays')}</p>
              <Button type="button" size="sm" variant="outline" onClick={() => setBirthdayNoteSeen(true)}>
                {t('auto_emails.no_birthdays_ok')}
              </Button>
            </div>
          )}
        </fieldset>

        {rules.narrows && forChoices.length > 0 && (
          <div className="space-y-1">
            <FormSelect
              htmlFor={`${id}-for`}
              label={t('auto_emails.for')}
              value={draft.offering_id ?? ''}
              onChange={(e) => update({ offering_id: e.target.value || null })}
              options={[{ value: '', label: t('auto_emails.for_all') }, ...forChoices.map((o) => ({ value: o.id, label: o.cancelled ? t('auto_emails.for_cancelled', { name: o.name }) : o.name }))]}
            />
            <p className="text-xs text-muted-foreground">{t('auto_emails.for_hint')}</p>
          </div>
        )}

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t('auto_emails.kind_legend')}</legend>
          {AUTO_EMAIL_KINDS.map((k) => (
            <div key={k} className="flex items-start gap-2 text-sm">
              <input
                id={`${id}-kind-${k}-input`}
                type="radio"
                name={`${id}-kind`}
                className="mt-1"
                value={k}
                checked={draft.kind === k}
                onChange={() => update({ kind: k })}
                aria-describedby={`${id}-kind-${k}`}
              />
              <div>
                <label htmlFor={`${id}-kind-${k}-input`} className="font-medium">
                  {t(`auto_emails.kind.${k}`)}
                </label>
                <p id={`${id}-kind-${k}`} className="text-xs text-muted-foreground">
                  {t(`auto_emails.kind.${k}_hint`)}
                </p>
              </div>
            </div>
          ))}
        </fieldset>

        <div className="space-y-4">
          {AUTO_EMAIL_SLOTS.map((slot) => {
            const label =
              slot === 'subject'
                ? t('auto_emails.subject_label', { lang: langName(lang) })
                : t(`email_texts.label_${slot}`, { lang: langName(lang) });
            const otherLabel =
              slot === 'subject'
                ? t('auto_emails.subject_label', { lang: langName(other) })
                : t(`email_texts.label_${slot}`, { lang: langName(other) });
            const notes = slot === 'subject' ? [] : checkEmailWords(draft.words[slot][lang], lang, slot).filter((w) => w !== 'empty');
            const box = (l: Language, value: string, onChange: (v: string) => void, lbl: string, suffix: string) => (
              <div dir={directionOf(l)} lang={l}>
                {slot === 'subject' ? (
                  <FormInput
                    htmlFor={`${id}-${slot}-${suffix}`}
                    label={lbl}
                    value={value}
                    maxLength={autoEmailSlotMax(slot)}
                    disabled={busy}
                    onChange={(e) => onChange(e.target.value)}
                    onBlur={() => suffix === 'own' && void refreshOther(slot)}
                  />
                ) : (
                  <FormTextarea
                    htmlFor={`${id}-${slot}-${suffix}`}
                    label={lbl}
                    value={value}
                    rows={slot === 'message' ? 4 : 2}
                    maxLength={autoEmailSlotMax(slot)}
                    disabled={busy}
                    placeholder={slot === 'signoff' ? t('email_texts.signoff_placeholder') : undefined}
                    onChange={(e) => onChange(e.target.value)}
                    onBlur={() => suffix === 'own' && void refreshOther(slot)}
                  />
                )}
              </div>
            );
            return (
              <div key={slot} className="space-y-1">
                {slot === 'message' && (
                  <div className="rounded-md border border-dashed bg-muted/40 p-2 text-xs text-muted-foreground">
                    <p className="font-medium">{t('auto_emails.locked_hint')}</p>
                    <ul className="list-disc ps-4">
                      <li>{t('auto_emails.locked_greeting')}</li>
                      <li>{t('auto_emails.locked_about')}</li>
                      <li>{t('auto_emails.locked_footer')}</li>
                    </ul>
                  </div>
                )}
                {box(lang, draft.words[slot][lang], (v) => setOwn(slot, v), label, 'own')}
                <p className="text-xs font-medium text-muted-foreground">
                  {t(ownOther[slot] ? 'email_texts.other_yours' : 'email_texts.other_written', { lang: langName(other) })}
                </p>
                {changingOther[slot] ? (
                  box(other, draft.words[slot][other], (v) => setOther(slot, v), otherLabel, 'other')
                ) : (
                  <p
                    dir={directionOf(other)}
                    lang={other}
                    className="whitespace-pre-line rounded border border-dashed bg-muted/40 px-3 py-2 text-sm text-muted-foreground"
                  >
                    {translating[slot]
                      ? t('email_texts.writing', { lang: langName(other) })
                      : draft.words[slot][other] || t('email_texts.none')}
                  </p>
                )}
                {!changingOther[slot] && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy || translating[slot]}
                    onClick={() => setChangingOther((c) => ({ ...c, [slot]: true }))}
                  >
                    {t('email_texts.change_other', { lang: langName(other) })}
                  </Button>
                )}
                {translateFailed[slot] && (
                  <p role="status" className="text-xs text-amber-800">
                    {t('email_texts.write_failed', { lang: langName(other) })}
                  </p>
                )}
                {notes.length > 0 && (
                  <ul role="status" className="list-disc rounded border border-amber-300 bg-amber-50 p-2 ps-6 text-xs text-amber-900">
                    {notes.map((w) => (
                      <li key={w}>{t(`email_texts.warn.${w}`)}</li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>

        {giftAllowed && (
          <GiftSection
            id={id}
            form={giftForm}
            onChange={(f) => {
              setGiftProblem(null);
              setGiftForm(f);
            }}
            birthday={draft.event === 'birthday'}
            problem={giftProblem}
            disabled={busy}
          />
        )}

        <FormInput
          htmlFor={`${id}-name`}
          label={t('auto_emails.name_label')}
          value={draft.name}
          maxLength={80}
          disabled={busy}
          onChange={(e) => update({ name: e.target.value })}
        />

        {status && (
          <p role={status.tone === 'error' ? 'alert' : 'status'} className={status.tone === 'error' ? 'text-sm text-destructive' : 'text-sm'}>
            {status.text}
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            {t('auto_emails.cancel')}
          </Button>
          <Button type="button" variant="secondary" onClick={() => void onTest()} isLoading={testing} disabled={busy}>
            {t('auto_emails.send_test')}
          </Button>
          <Button type="button" variant="primary" onClick={() => void onSave()} isLoading={saving} disabled={busy}>
            {t(editing ? 'auto_emails.save_changes' : 'auto_emails.save')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
