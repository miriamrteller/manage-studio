import { useRef } from 'react';

/**
 * One form that opens for a list's rows, one at a time (a package, a shop item). Opening another
 * row sets the unfinished one aside, and opening it again brings back what was typed. Before
 * (bug kind, 29 Dec 2026), Edit on another row replaced it.
 */
export function useSetAsideForms<T>(idOf: (form: T) => string | undefined) {
  const aside = useRef(new Map<string, T>());
  const keyOf = (id: string | undefined) => id ?? 'new';
  return {
    /** The form to show for a row: what was set aside for it, else a fresh one. */
    open(leaving: T | null, id: string | undefined, fresh: () => T): T {
      if (leaving) aside.current.set(keyOf(idOf(leaving)), leaving);
      return aside.current.get(keyOf(id)) ?? fresh();
    },
    /** Saved or cancelled: there is nothing to bring back. */
    done(form: T | null) {
      if (form) aside.current.delete(keyOf(idOf(form)));
    },
  };
}
