import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { checkEmailWords, cleanEmailText, EMAIL_TEXT_SLOTS, emailSlotMax, emptyEmailTextSet, isCriticalEmailTextWarning, parseEmailTexts, standardEmailWords, type EmailTextKey, type EmailTextSet, type EmailTextSlot, type EmailTextWarning } from '@shared/index';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useTenant } from '@/hooks/useTenant';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { saveEmailTexts, translateWords, useEmailTexts } from './emailTextService';
import { useStudioWords } from '@/hooks/useStudioWords';
import { languageOf, otherLanguage, type Language } from '@shared/i18n/languages';

type PerSlot<T> = Record<EmailTextSlot, T>;

interface Draft {
  set: EmailTextSet;
  /** The other language still has to be written from the studio's words. */
  stale: PerSlot<boolean>;
  /** The studio changed the other language itself: it is no longer written for them. */
  ownOther: PerSlot<boolean>;
}

const falses = (): PerSlot<boolean> => ({ message: false, signoff: false });

/** What the boxes start with: the saved words, else our standard message (and no sign-off). */
export function emailTextsForEditing(saved: EmailTextSet, standard: EmailTextSet): EmailTextSet {
  return {
    message: { en: saved.message.en || standard.message.en, he: saved.message.he || standard.message.he },
    signoff: { ...saved.signoff },
  };
}

/**
 * Pure: what the email uses and what is saved. Our standard message left as it is saves as ''
 * (= ours). An emptied message keeps the last saved words (the only "critical" check).
 */
export function emailTextsToSave(shown: EmailTextSet, saved: EmailTextSet, standard: EmailTextSet): EmailTextSet {
  const out = emptyEmailTextSet();
  for (const slot of EMAIL_TEXT_SLOTS) {
    for (const lng of ['en', 'he'] as const) {
      const v = cleanEmailText(shown[slot][lng], emailSlotMax(slot));
      if (slot === 'message') out.message[lng] = !v ? saved.message[lng] : v === standard.message[lng] ? '' : v;
      else out.signoff[lng] = v;
    }
  }
  return out;
}

function sameSet(a: EmailTextSet, b: EmailTextSet): boolean {
  return EMAIL_TEXT_SLOTS.every((s) => a[s].en === b[s].en && a[s].he === b[s].he);
}

/**
 * The editable parts of one email in a send window (owner, 17 Dec 2026): the studio writes in the
 * language it uses the app in, the other language is written for it (and can be changed), and the
 * words are saved when it presses Send and used every time that email goes out.
 */
export function useEditableEmail(key: EmailTextKey | null, enabled = true) {
  const { i18n } = useTranslation();
  const tenant = useTenant();
  const studio = tenant?.name || tenant?.subdomain || '';
  const lang: Language = languageOf(i18n.language);
  const other: Language = otherLanguage(lang);
  const query = useEmailTexts(enabled && key !== null);
  const saved = useMemo(() => (key ? parseEmailTexts(query.data, key) : emptyEmailTextSet()), [query.data, key]);
  const studioWords = useStudioWords();
  const standard = useMemo(() => (key ? standardEmailWords(key, studio, studioWords) : emptyEmailTextSet()), [key, studio, studioWords]);
  const [drafts, setDrafts] = useState<Partial<Record<EmailTextKey, Draft>>>({});
  const draft = key ? drafts[key] ?? null : null;
  /** The newest drafts, for what comes back from the translation later. */
  const latest = useRef(drafts);
  latest.current = drafts;
  const [translating, setTranslating] = useState<PerSlot<boolean>>(falses);
  const [translateFailed, setTranslateFailed] = useState<PerSlot<boolean>>(falses);
  const [saveError, setSaveError] = useState(false);
  const [editing, setEditing] = useState(false);

  const shown = useMemo(() => draft?.set ?? emailTextsForEditing(saved, standard), [draft, saved, standard]);
  /**
   * Words typed and never saved come back when the boxes are opened again, not before: an email
   * must never go out with words the studio doesn't see.
   */
  const [opened, setOpened] = useState(false);
  if (editing && !opened) setOpened(true);
  const boxOf = (slot: EmailTextSlot) => ({
    ...shown[slot],
    stale: draft?.stale[slot] ?? false,
    own: draft?.ownOther[slot] ?? false,
  });
  const kept = useKeptTyping({
    key: key && opened ? `email-words:${key}` : null,
    values: { message: boxOf('message'), signoff: boxOf('signoff') },
    restore: ({ message, signoff }) => {
      if (!key) return;
      const wordsOf = ({ en, he }: typeof message) => ({ en, he });
      const set: EmailTextSet = { message: wordsOf(message), signoff: wordsOf(signoff) };
      const asSaved = sameSet(set, emailTextsForEditing(saved, standard)) && ![message, signoff].some((b) => b.stale || b.own);
      setDrafts((all) => ({
        ...all,
        [key]: asSaved
          ? undefined
          : {
              set,
              stale: { message: message.stale, signoff: signoff.stale },
              ownOther: { message: message.own, signoff: signoff.own },
            },
      }));
    },
    ready: query.data !== undefined || query.isError,
  });
  const words = useMemo(() => emailTextsToSave(shown, saved, standard), [shown, saved, standard]);

  const setDraft = useCallback(
    (update: (d: Draft) => Draft) => {
      if (!key) return;
      setDrafts((all) => {
        const base: Draft = all[key] ?? { set: emailTextsForEditing(saved, standard), stale: falses(), ownOther: falses() };
        return { ...all, [key]: update(base) };
      });
    },
    [key, saved, standard],
  );

  /** The studio typed in its own language: the other language will be written again. */
  const setOwn = (slot: EmailTextSlot, value: string) => {
    setSaveError(false);
    setDraft((d) => ({
      ...d,
      set: { ...d.set, [slot]: { ...d.set[slot], [lang]: value } },
      stale: { ...d.stale, [slot]: !d.ownOther[slot] },
    }));
  };

  /** The studio changed the other language itself. */
  const setOther = (slot: EmailTextSlot, value: string) => {
    setSaveError(false);
    setDraft((d) => ({
      ...d,
      set: { ...d.set, [slot]: { ...d.set[slot], [other]: value } },
      stale: { ...d.stale, [slot]: false },
      ownOther: { ...d.ownOther, [slot]: true },
    }));
  };

  /** Back to our standard words, both languages. */
  const resetToStandard = () => {
    setSaveError(false);
    setTranslateFailed(falses());
    setDraft(() => ({ set: { message: { ...standard.message }, signoff: { ...standard.signoff } }, stale: falses(), ownOther: falses() }));
  };

  /**
   * Puts what was written for one box into the newest draft. Writing takes a moment, and the studio
   * goes on typing: only this box's other language is touched, and only while its words are still
   * the ones it was written from. (Bug, 29 Dec 2026: the whole draft from before was put back, so a
   * sign-off typed meanwhile disappeared.)
   */
  const putWritten = (draftKey: EmailTextKey, slot: EmailTextSlot, from: Draft, written: Draft) =>
    setDrafts((all) => {
      const now = all[draftKey];
      if (!now || now.set[slot][lang] !== from.set[slot][lang] || now.ownOther[slot]) return all;
      const words = { ...now.set[slot], [other]: written.set[slot][other] };
      return {
        ...all,
        [draftKey]: { ...now, set: { ...now.set, [slot]: words }, stale: { ...now.stale, [slot]: written.stale[slot] } },
      };
    });

  /** Writes the other language from the studio's words. Returns the words to use. */
  const writeOther = async (slot: EmailTextSlot, current: Draft): Promise<Draft> => {
    const source = cleanEmailText(current.set[slot][lang], emailSlotMax(slot));
    if (!source) {
      // Nothing to translate: an empty sign-off is empty in both languages.
      return slot === 'signoff'
        ? { ...current, set: { ...current.set, signoff: { en: '', he: '' } }, stale: { ...current.stale, signoff: false } }
        : { ...current, stale: { ...current.stale, [slot]: false } };
    }
    if (source === standard[slot][lang]) {
      return { ...current, set: { ...current.set, [slot]: { ...standard[slot] } }, stale: { ...current.stale, [slot]: false } };
    }
    setTranslating((t) => ({ ...t, [slot]: true }));
    const text = await translateWords(source, lang);
    setTranslating((t) => ({ ...t, [slot]: false }));
    setTranslateFailed((f) => ({ ...f, [slot]: text === null }));
    if (text === null) return current;
    return { ...current, set: { ...current.set, [slot]: { ...current.set[slot], [other]: text } }, stale: { ...current.stale, [slot]: false } };
  };

  /** When the studio leaves a box: write the other language now, so it can see it before sending. */
  const refreshOther = async (slot: EmailTextSlot) => {
    if (!key || !draft?.stale[slot]) return;
    putWritten(key, slot, draft, await writeOther(slot, draft));
  };

  /**
   * Before sending: writes any other language still to do, then saves the words if they changed.
   * Returns false only when saving failed (the email must not go out with old words).
   */
  const save = async (): Promise<boolean> => {
    const pressed = key ? latest.current[key] : undefined;
    if (!key || !pressed || !tenant?.id) return true;
    let next = pressed;
    for (const slot of EMAIL_TEXT_SLOTS) {
      if (!next.stale[slot]) continue;
      next = await writeOther(slot, next);
      putWritten(key, slot, pressed, next);
    }
    const toSave = emailTextsToSave(next.set, saved, standard);
    if (sameSet(toSave, saved)) {
      kept.done();
      return true;
    }
    try {
      await saveEmailTexts(tenant.id, key, toSave);
      kept.done();
      return true;
    } catch {
      setSaveError(true);
      return false;
    }
  };

  /** Notes per box (own language, and the other one when the studio wrote it). Never block. */
  const warnings = useMemo(() => {
    const out: PerSlot<EmailTextWarning[]> = { message: [], signoff: [] };
    if (!draft) return out;
    for (const slot of EMAIL_TEXT_SLOTS) {
      const own = checkEmailWords(draft.set[slot][lang], lang, slot);
      const theirs = draft.ownOther[slot] ? checkEmailWords(draft.set[slot][other], other, slot) : [];
      out[slot] = [...new Set([...own, ...theirs])];
    }
    return out;
  }, [draft, lang, other]);

  const critical = EMAIL_TEXT_SLOTS.some((s) => warnings[s].some(isCriticalEmailTextWarning));
  const isStandard = sameSet(shown, { message: standard.message, signoff: { en: '', he: '' } });

  return {
    key,
    kept,
    lang,
    other,
    /** What the boxes show. */
    shown,
    /** What the email uses (and what Send saves): pass it to the email builder for the preview. */
    words,
    edited: draft !== null,
    ownOther: draft?.ownOther ?? falses(),
    translating,
    translateFailed,
    warnings,
    critical,
    isStandard,
    saveError,
    editing,
    setEditing,
    setOwn,
    setOther,
    resetToStandard,
    refreshOther,
    save,
  };
}

export type EditableEmail = ReturnType<typeof useEditableEmail>;

/**
 * The same, for a send window that gets "Edit email text" with the What's new entry edit_emails
 * (17 Dec 2026): studios with "Get new features early" off get it on the 1st of the month.
 */
export function useReleasedEditableEmail(key: EmailTextKey | null, enabled = true) {
  const released = useIsReleased()('edit_emails');
  return useEditableEmail(released ? key : null, enabled);
}
