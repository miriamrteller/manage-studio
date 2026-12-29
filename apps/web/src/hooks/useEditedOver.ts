import { useCallback, useState } from 'react';

/**
 * A form over saved values, field by field: a field shows what is saved until the person changes
 * it, and what they typed stays until it is saved.
 *
 * Bug kind (29 Dec 2026): forms copied the saved values in with an effect, every time those
 * changed. Saving one thing on the page (a logo, a switch) then put every other field back, and
 * what had been typed in them was gone.
 *
 * Call `settle` with what was just saved, so those fields follow the saved values again.
 */
export function useEditedOver<T extends object>(saved: T): {
  values: T;
  edit: (patch: Partial<T>) => void;
  settle: (stored: Partial<T>) => void;
} {
  const [edits, setEdits] = useState<Partial<T>>({});
  const edit = useCallback((patch: Partial<T>) => setEdits((e) => ({ ...e, ...patch })), []);
  const settle = useCallback(
    (stored: Partial<T>) =>
      setEdits((e) =>
        Object.fromEntries(Object.entries(e).filter(([key, value]) => stored[key as keyof T] !== value)) as Partial<T>,
      ),
    [],
  );
  return { values: { ...saved, ...edits }, edit, settle };
}
