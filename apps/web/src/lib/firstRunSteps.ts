import { useEffect, useId, useSyncExternalStore } from 'react';

/**
 * First-run steps (sign-in check, OpalSwift terms, set a password) say here while they
 * are showing or still checking whether they need to. Popups that are only nice to have,
 * like "What's new", wait until none is active, so they never cover a step the person
 * must do first.
 */
const active = new Set<string>();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** True while any first-run step is showing or checking. Read it at the moment you open. */
export function isFirstRunStepActive(): boolean {
  return active.size > 0;
}

/** Re-renders when first-run steps start or finish. */
export function useFirstRunStepActive(): boolean {
  return useSyncExternalStore(subscribe, isFirstRunStepActive, isFirstRunStepActive);
}

/** Call from a first-run step with true while it shows or is still checking. */
export function useFirstRunStep(isActive: boolean): void {
  const id = useId();
  useEffect(() => {
    if (!isActive) return;
    active.add(id);
    emit();
    return () => {
      active.delete(id);
      emit();
    };
  }, [id, isActive]);
}
