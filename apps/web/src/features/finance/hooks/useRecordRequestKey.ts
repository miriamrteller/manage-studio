import { useMemo, useRef, useState } from 'react';

/** A random key in UUID form (older browsers without crypto.randomUUID too). */
export function newRequestKey(): string {
  const c: Crypto = globalThis.crypto;
  if (typeof c.randomUUID === 'function') return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x: number) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * One press of Save records one payment (bug 29 Dec 2026: the same cash payment was recorded
 * twice, 28 seconds apart, and each got its own receipt).
 *
 * - `press(save)`: from the very first click Save is off and shows a loader (`saving`), so a
 *   second click, however quick, does nothing (owner, 29 Dec 2026).
 * - `key` goes with the payment as `request_key`. It stays the same while the form says the
 *   same thing, so a retry after a lost reply is the same payment: the server returns the one
 *   already recorded (supabase/functions/_shared/payments/record-request-key.ts).
 * - Once recorded, the form says so and offers "Record another payment" in place of Save, which
 *   starts a new key for a genuinely new payment. Nothing is blocked: a second payment is one tap.
 *
 * `what` is everything the payment would be recorded with (who, what for, amount, method, date…).
 */
export function useRecordRequestKey(what: unknown): {
  key: string;
  saving: boolean;
  recorded: boolean;
  press: (save: () => Promise<unknown>) => void;
  markRecorded: () => void;
  recordAnother: () => void;
} {
  const text = JSON.stringify(what);
  const [round, setRound] = useState(0);
  const [recorded, setRecorded] = useState(false);
  const [saving, setSaving] = useState(false);
  // Set at once, before React shows the loader: a double click is still one press.
  const busy = useRef(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new key when what is recorded changes
  const key = useMemo(() => newRequestKey(), [text, round]);
  return {
    key,
    saving,
    recorded,
    press: (save) => {
      if (busy.current || recorded) return;
      busy.current = true;
      setSaving(true);
      void save()
        .catch(() => undefined)
        .finally(() => {
          busy.current = false;
          setSaving(false);
        });
    },
    markRecorded: () => setRecorded(true),
    recordAnother: () => {
      setRecorded(false);
      setRound((r) => r + 1);
    },
  };
}
