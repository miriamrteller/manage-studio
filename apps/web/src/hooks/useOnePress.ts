import { useCallback, useRef } from 'react';

/**
 * One press, one go: a second press while the first is still running does nothing. The button's own
 * "busy" look comes a moment after the press, so a fast double press used to ask twice (bug found
 * 29 Dec 2026, on Make receipt). Resolves to false when it failed or was already running; what went
 * wrong is shown by the caller's mutation.
 */
export function useOnePress<A extends unknown[]>(run: (...args: A) => Promise<unknown>): (...args: A) => Promise<boolean> {
  const going = useRef(false);
  const latest = useRef(run);
  latest.current = run;
  return useCallback(async (...args: A) => {
    if (going.current) return false;
    going.current = true;
    try {
      await latest.current(...args);
      return true;
    } catch {
      return false;
    } finally {
      going.current = false;
    }
  }, []);
}
