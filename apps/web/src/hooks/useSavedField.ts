import { useCallback, useEffect, useRef, useState } from 'react';
import { localStore } from '@/lib/browserStorage';

/**
 * A field that saves itself (owner, 29 Dec 2026: "I would in fact put a check on the input itself
 * to save it"; "Do not ever want [a studio] to spend time putting in info into the system and then
 * it disappearing").
 *
 * What is typed is never lost:
 *  - it saves a moment after typing stops, on leaving the field, and on Enter or the tick;
 *  - leaving the page saves what is ready at once;
 *  - what can't be saved yet (half an email, one another client has, no connection) stays in the
 *    field and in this browser, and is there again when the page is opened next.
 *
 * Saving never sends anything.
 */

/** How long after the last key the field saves by itself. */
export const SAVE_AFTER_MS = 1500;

const DRAFT_PREFIX = 'draft:';

/** Where a draft waits. An ID number is never written to the browser's storage: it waits in this open page only. */
type DraftStore = Pick<typeof localStore, 'getItem' | 'setItem' | 'removeItem'>;
const inThisPage = new Map<string, string>();
const pageStore: DraftStore = {
  getItem: (key) => inThisPage.get(key) ?? null,
  setItem: (key, value) => void inThisPage.set(key, value),
  removeItem: (key) => void inThisPage.delete(key),
};

export type SavedFieldStatus =
  /** Nothing typed that differs from what is saved, and nothing saved. */
  | 'empty'
  /** What the field shows is what is saved. */
  | 'saved'
  /** Ready to save: saves by itself in a moment, or now with the tick. */
  | 'typing'
  /** Not a whole value yet. Kept in this browser. */
  | 'incomplete'
  | 'saving'
  /** The answer was no (another client has it). Kept in this browser; `reason` says why. */
  | 'refused'
  /** The save didn't get through. Kept in this browser; tried again on the next change or press. */
  | 'failed';

export type SaveAnswer = { ok: true } | { ok: false; reason: string };

export interface SavedField {
  text: string;
  status: SavedFieldStatus;
  /** Why the last value wasn't saved, when status is 'refused'. */
  reason: string | null;
  onChange: (text: string) => void;
  /** Leaving the field, Enter or the tick: save now. True when what is shown is saved. */
  save: () => Promise<boolean>;
}

/**
 * A kept draft, with the saved value it was typed over. When something else has been saved there
 * since (another client was chosen, or it was changed on another screen), the draft no longer
 * belongs: it must never overwrite the newer value by itself.
 */
function keepDraft(store: DraftStore, key: string, over: string, text: string): void {
  store.setItem(key, JSON.stringify({ over, text }));
}
function keptDraft(store: DraftStore, key: string, saved: string, same: Same): string | null {
  const raw = store.getItem(key);
  if (raw === null) return null;
  try {
    const { over, text } = JSON.parse(raw) as { over?: unknown; text?: unknown };
    if (typeof text === 'string' && typeof over === 'string' && !same(text, saved) && (saved.trim() === '' || same(over, saved))) {
      return text;
    }
  } catch {
    /* not ours: dropped below */
  }
  store.removeItem(key);
  return null;
}

type Same = (a: string, b: string) => boolean;
const sameIgnoringCase: Same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const sameExactly: Same = (a, b) => a.trim() === b.trim();

export function useSavedField({
  saved,
  draftKey,
  isComplete,
  onSave,
  exact = false,
  secret = false,
}: {
  /** What is saved now ('' when nothing is). */
  saved: string;
  /** Names this field in this browser, so a half-typed value is there on the next visit. */
  draftKey: string;
  /** Whether a (non-empty) value is whole enough to save. */
  isComplete: (value: string) => boolean;
  onSave: (value: string) => Promise<SaveAnswer>;
  /** Words people read (a comment), where a changed capital letter is a change. An email's isn't. */
  exact?: boolean;
  /** An ID number: a half-typed one waits while the page is open, never in the browser's storage. */
  secret?: boolean;
}): SavedField {
  const store = secret ? pageStore : localStore;
  const same = exact ? sameExactly : sameIgnoringCase;
  const key = `${DRAFT_PREFIX}${draftKey}`;
  const [draft, setDraft] = useState<string | null>(() => keptDraft(store, key, saved, same));
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{ for: string; reason: string | null } | null>(null);
  /** The value the last successful save stored, until `saved` catches up with it. */
  const [stored, setStored] = useState<string | null>(null);

  const current = stored ?? saved;
  const text = draft ?? current;

  // The newest values for the timer and for leaving the page.
  const live = useRef({ draft, current, isComplete, onSave, key, busy });
  live.current = { draft, current, isComplete, onSave, key, busy };
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(true);
  const running = useRef<Promise<boolean> | null>(null);

  useEffect(() => {
    // `saved` moved on (this save came back, or it changed elsewhere): it is the truth again.
    setStored(null);
    setDraft((d) => {
      if (d === null || !same(d, saved)) return d;
      store.removeItem(key);
      return null;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `same` and `store` never change for a field
  }, [saved, key]);

  const run = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    if (running.current) await running.current;
    const { draft: value, current: before, isComplete: whole, onSave: put, key: k } = live.current;
    if (value === null) return true;
    if (same(value, before)) {
      store.removeItem(k);
      if (mounted.current) setDraft(null);
      return true;
    }
    const clean = value.trim();
    if (clean !== '' && !whole(clean)) return false;

    const attempt = (async () => {
      if (mounted.current) setBusy(true);
      try {
        const result = await put(clean);
        if (!result.ok) {
          if (mounted.current) setAnswer({ for: value, reason: result.reason });
          return false;
        }
        // Typed on while it was saving: what was typed since stays, and saves next.
        if (keptDraft(store, k, before, same) === value) store.removeItem(k);
        // Said here too, not only on the next draw: a field that goes away once its value is
        // saved would otherwise save it a second time on its way out.
        live.current.current = clean;
        if (mounted.current) {
          setStored(clean);
          setAnswer(null);
          setDraft((d) => (d === value ? null : d));
        }
        return true;
      } catch {
        if (mounted.current) setAnswer({ for: value, reason: null });
        return false;
      } finally {
        if (mounted.current) setBusy(false);
      }
    })();
    running.current = attempt;
    try {
      return await attempt;
    } finally {
      running.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `same` never changes for a field
  }, []);

  // Saves by itself once typing stops (also what was left from the last visit). A value that was
  // just refused, or that is being cleared, waits for the person: leaving the field saves it.
  useEffect(() => {
    if (draft === null || busy || draft.trim() === '' || answer?.for === draft || !isComplete(draft.trim())) return;
    timer.current = setTimeout(() => void run(), SAVE_AFTER_MS);
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- isComplete is a rule, not a value that changes
  }, [draft, busy, answer, run]);

  // Leaving the page (or the row going away) saves what is ready.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const { draft: value, current: before, isComplete: whole } = live.current;
      if (value !== null && value.trim() !== '' && !same(value, before) && whole(value.trim())) void run();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `same` never changes for a field
  }, [run]);

  const onChange = useCallback((next: string) => {
    keepDraft(store, live.current.key, live.current.current, next);
    setDraft(next);
  }, [store]);

  let status: SavedFieldStatus;
  if (busy) status = 'saving';
  else if (draft === null || same(draft, current)) status = current.trim() ? 'saved' : 'empty';
  else if (answer?.for === draft) status = answer.reason === null ? 'failed' : 'refused';
  else if (draft.trim() !== '' && !isComplete(draft.trim())) status = 'incomplete';
  else status = 'typing';

  return { text, status, reason: status === 'refused' ? (answer?.reason ?? null) : null, onChange, save: run };
}
