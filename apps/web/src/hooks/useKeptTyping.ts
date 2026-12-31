import { useEffect, useMemo, useRef, useState } from 'react';
import { localStore, sessionStore } from '@/lib/browserStorage';

/**
 * Keeps what is typed in a form until it is saved (owner, 29 Dec 2026: "Do not ever want [a studio]
 * to spend time putting in info into the system and then it disappearing"). Closing the form,
 * leaving the page or a reload loses nothing: opened again on the same device, the form has the
 * text, and <KeptTyping> says it isn't saved yet, with "Start again".
 *
 *   const kept = useKeptTyping({ key: 'new-client', values: { name, phone }, restore: (v) => {…} });
 *   <KeptTyping kept={kept} />
 *   …once saved: kept.done();
 *
 * - Only what a person typed or chose is kept: values a page fills in by itself are not.
 * - It never covers newer saved values: a field whose saved value has changed since shows that one, and
 *   the other fields keep what was typed (a date that starts at today doesn't lose the rest tomorrow).
 * - The browser keeps each studio's address apart, so one studio never sees another's.
 * - Never put a password, a card or bank number, an ID number or health answers in `values`.
 */

const PREFIX = 'draft:form:';
/** Old ones are of no use, and are cleared away. */
export const KEEP_DAYS = 30;

/**
 * A person typed or chose something a moment ago. It ends by a timer, not by comparing clock times: a
 * timer waits its turn, so when a slow device freezes after a key press the letter still counts as typed.
 */
let justTyped = false;
let endsSoon: ReturnType<typeof setTimeout> | undefined;
const JUST_NOW_MS = 1000;
function setJustTyped(typed: boolean): void {
  clearTimeout(endsSoon);
  justTyped = typed;
  if (typed) endsSoon = setTimeout(() => (justTyped = false), JUST_NOW_MS);
}
if (typeof document !== 'undefined') {
  // Capture: heard even where a component stops the event.
  for (const type of ['input', 'change', 'click', 'keydown']) document.addEventListener(type, () => setJustTyped(true), true);
}

interface Stored {
  over: string;
  values: unknown;
  at: number;
}

function read(store: typeof localStore, key: string): Stored | null {
  try {
    const raw = store.getItem(key);
    const kept = raw === null ? null : (JSON.parse(raw) as Partial<Stored>);
    if (kept && typeof kept.over === 'string') JSON.parse(kept.over);
    if (kept && typeof kept.over === 'string' && typeof kept.at === 'number' && Date.now() - kept.at < KEEP_DAYS * 86_400_000) {
      return kept as Stored;
    }
  } catch {
    /* not ours */
  }
  store.removeItem(key);
  return null;
}

const isFields = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What was typed, put over what the form starts with now. Null: nothing of it is left to put back. */
export function typedOver(now: unknown, before: unknown, typed: unknown): unknown {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if (same(now, before)) return same(typed, now) ? null : typed;
  if (!isFields(now) || !isFields(before) || !isFields(typed)) return null;
  const merged = { ...now };
  for (const field of Object.keys(typed)) {
    if (same(now[field], before[field]) && !same(typed[field], before[field])) merged[field] = typed[field];
  }
  return same(merged, now) ? null : merged;
}

export interface Kept {
  /** The form has text from an earlier visit that was never saved. */
  shown: boolean;
  /** "Start again": back to what the form starts with. */
  startAgain: () => void;
  /** It is saved: nothing is kept any more. */
  done: () => void;
}

export function useKeptTyping<T>({
  key,
  values,
  restore,
  ready = true,
  thisVisitOnly = false,
}: {
  /** Names the form, with the id of what it edits ("client:<id>"). null: keep nothing now. */
  key: string | null;
  /** Everything typed in the form (plain values that survive JSON). */
  values: T;
  /** Puts kept values back in the form. */
  restore: (values: T) => void;
  /** False while the form's saved values are still loading. */
  ready?: boolean;
  /** For pages without a sign-in, which can be open on a shared device: kept for this tab only. */
  thisVisitOnly?: boolean;
}): Kept {
  const store = thisVisitOnly ? sessionStore : localStore;
  const name = key === null ? null : PREFIX + key;
  const text = JSON.stringify(values);
  const [shown, setShown] = useState(false);
  /** What the form started with, for the name it started under. */
  const start = useRef<{ name: string; text: string } | null>(null);
  const touched = useRef(false);
  /** Kept text was just put back, and the form doesn't show it yet. */
  const restoring = useRef(false);
  const live = useRef({ name, store, restore, text });
  live.current = { name, store, restore, text };

  useEffect(() => {
    if (name === null) {
      // Closed: opened again, it is looked up again.
      start.current = null;
      return;
    }
    if (!ready) return;
    if (start.current?.name !== name) {
      const kept = read(store, name);
      if (kept && text === JSON.stringify(kept.values)) {
        // The form still has what was typed in it (it was only closed for a moment).
        start.current = { name, text: kept.over };
        touched.current = true;
        setShown(true);
        return;
      }
      start.current = { name, text };
      touched.current = false;
      restoring.current = false;
      const typed = kept && typedOver(JSON.parse(text), JSON.parse(kept.over), kept.values);
      if (typed != null) {
        touched.current = true;
        restoring.current = true;
        live.current.restore(typed as T);
        setShown(true);
      } else {
        if (kept) store.removeItem(name);
        setShown(false);
      }
      return;
    }
    if (text === start.current.text) {
      if (restoring.current) return;
      store.removeItem(name);
      setShown(false);
      return;
    }
    restoring.current = false;
    if (!touched.current && !justTyped) {
      // Filled in by the page (a price, a default), not by the person: that is where it starts.
      start.current = { name, text };
      return;
    }
    touched.current = true;
    store.setItem(name, JSON.stringify({ over: start.current.text, values: JSON.parse(text), at: Date.now() } satisfies Stored));
  }, [name, ready, store, text]);

  return useMemo(
    () => ({
      shown,
      startAgain: () => {
        const { name: n, store: s, restore: put } = live.current;
        if (n === null || !start.current) return;
        s.removeItem(n);
        touched.current = false;
        put(JSON.parse(start.current.text) as T);
        setShown(false);
      },
      done: () => {
        const { name: n, store: s } = live.current;
        if (n !== null) s.removeItem(n);
        // What was saved is the form's new start, and so is what the page shows next by itself
        // (an empty form for another one, the values as saved), until the person types again.
        start.current = n === null ? null : { name: n, text: live.current.text };
        touched.current = false;
        setJustTyped(false);
        setShown(false);
      },
    }),
    [shown],
  );
}

const OWNER = 'draft:owner';

/**
 * Called with who is signed in: what someone else typed on this device is cleared, never shown.
 * What a visitor typed in this tab before signing in is theirs, and stays.
 */
export function keptTypingBelongsTo(userId: string): void {
  for (const store of [localStore, sessionStore]) {
    const before = store.getItem(OWNER);
    if (before === userId) continue;
    if (before !== null) for (const k of store.keys()) if (k.startsWith('draft:')) store.removeItem(k);
    store.setItem(OWNER, userId);
  }
}
