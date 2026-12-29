import { useCallback, useState } from 'react';
import { localStore } from '@/lib/browserStorage';

/** One entry for every fold on this device: { "import.columns": true } means left open. */
const KEY = 'folds';

function readFolds(): Record<string, boolean> {
  try {
    const kept: unknown = JSON.parse(localStore.getItem(KEY) ?? '{}');
    return typeof kept === 'object' && kept !== null ? (kept as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

/**
 * Whether a section is open, remembered on this device once the person opens or folds it
 * (owner, 29 Dec 2026: the Import page "gets very big - need to be able to shrink each one").
 * Until then it follows `openAtFirst`, which can change as the page learns more.
 */
export function useFold(id: string, openAtFirst = false): [boolean, (open: boolean) => void] {
  const [chosen, setChosen] = useState<boolean | undefined>(() => {
    const kept = readFolds()[id];
    return typeof kept === 'boolean' ? kept : undefined;
  });
  const set = useCallback(
    (open: boolean) => {
      setChosen(open);
      localStore.setItem(KEY, JSON.stringify({ ...readFolds(), [id]: open }));
    },
    [id],
  );
  return [chosen ?? openAtFirst, set];
}
