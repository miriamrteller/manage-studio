import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { localStore } from '@/lib/browserStorage';
import { queryKeys } from '@/lib/queryKeys';
import type { SetupFirstAnswer } from '@shared/setupChecklist';
import { fetchSetupChoices, saveSetupFirst, saveSetupStep, type SetupChoices } from '../setupChoicesService';

/** This device's copy: whether the guide is closed here, and steps the studio doesn't have yet. */
interface Local {
  /** Step by step: true to skip it, false to take the skip back. */
  unsaved: Record<string, boolean>;
  closed: boolean;
}

const EMPTY: Local = { unsaved: {}, closed: false };
const storageKey = (tenantId: string) => `setup-guide:${tenantId}`;

function load(tenantId: string | undefined): Local {
  if (!tenantId) return EMPTY;
  try {
    const parsed = JSON.parse(localStore.getItem(storageKey(tenantId)) ?? '{}') as { unsaved?: unknown; skipped?: unknown; closed?: unknown };
    // `skipped`: steps skipped here before they were kept on the studio.
    const older = Array.isArray(parsed.skipped) ? parsed.skipped.filter((id): id is string => typeof id === 'string') : [];
    const unsaved = Object.entries((parsed.unsaved as Record<string, unknown> | undefined) ?? {}).filter((e): e is [string, boolean] => typeof e[1] === 'boolean');
    return { unsaved: { ...Object.fromEntries(older.map((id) => [id, true])), ...Object.fromEntries(unsaved) }, closed: parsed.closed === true };
  } catch {
    /* private window or blocked storage: start fresh */
    return EMPTY;
  }
}

function keep(tenantId: string, value: Local) {
  try {
    localStore.setItem(storageKey(tenantId), JSON.stringify(value));
  } catch {
    /* ignore: the guide still works for this visit */
  }
}

/** Pure: the studio's skipped steps with this device's changes on top. */
export function withUnsaved(saved: readonly string[], unsaved: Record<string, boolean>): string[] {
  return [...saved.filter((id) => unsaved[id] !== false), ...Object.keys(unsaved).filter((id) => unsaved[id] && !saved.includes(id))];
}

/**
 * The studio's setup choices: its answer to "What would help you most first?" and the steps it
 * skipped, saved on the studio (they used to be in one browser only). A choice shows at once.
 * Steps are saved one at a time and one after another, and stay in this browser until the studio
 * has them, so a failed save, two quick taps or a second device never lose one.
 */
export function useSetupChoices(tenantId: string | undefined) {
  const qc = useQueryClient();
  const queryKey = queryKeys.setupChoices(tenantId);
  const saved = useQuery({
    queryKey,
    enabled: !!tenantId,
    staleTime: 30 * 1000,
    queryFn: () => fetchSetupChoices(tenantId!),
  });
  const [local, setLocal] = useState<Local>(() => load(tenantId));
  const latest = useRef(local);
  const [answer, setAnswer] = useState<{ first: SetupFirstAnswer } | null>(null);
  const [failed, setFailed] = useState(false);
  const queue = useRef<Promise<void>>(Promise.resolve());

  const update = useCallback(
    (change: (old: Local) => Local) => {
      latest.current = change(latest.current);
      setLocal(latest.current);
      if (tenantId) keep(tenantId, latest.current);
    },
    [tenantId],
  );

  /** One save after another. `then` runs only when the studio has it. */
  const save = useCallback(
    (send: () => Promise<void>, change: (old: SetupChoices) => SetupChoices, then: () => void, otherwise?: () => void) => {
      queue.current = queue.current.then(async () => {
        try {
          await send();
          // A read that started before this save would bring the old choice back.
          await qc.cancelQueries({ queryKey: queryKeys.setupChoices(tenantId) });
          qc.setQueryData<SetupChoices>(queryKeys.setupChoices(tenantId), (old) => old && change(old));
          setFailed(false);
          then();
        } catch {
          setFailed(true);
          otherwise?.();
        }
      });
    },
    [qc, tenantId],
  );

  const sendStep = useCallback(
    (id: string, skip: boolean) => {
      if (!tenantId) return;
      save(
        () => saveSetupStep(tenantId, id, skip),
        (old) => ({ ...old, skipped: withUnsaved(old.skipped, { [id]: skip }) }),
        // Unless it was changed again since, or the studio's own list hasn't loaded to show it.
        () => {
          if (latest.current.unsaved[id] !== skip || !qc.getQueryData(queryKeys.setupChoices(tenantId))) return;
          update((old) => ({ ...old, unsaved: Object.fromEntries(Object.entries(old.unsaved).filter(([key]) => key !== id)) }));
        },
      );
    },
    [qc, save, tenantId, update],
  );

  const setStep = (id: string, skip: boolean) => {
    update((old) => ({ ...old, unsaved: { ...old.unsaved, [id]: skip } }));
    sendStep(id, skip);
  };

  // Another studio, or the next visit: what the studio doesn't have yet is sent now.
  useEffect(() => {
    latest.current = load(tenantId);
    setLocal(latest.current);
    setAnswer(null);
    for (const [id, skip] of Object.entries(latest.current.unsaved)) sendStep(id, skip);
  }, [sendStep, tenantId]);

  const setFirst = (first: SetupFirstAnswer, steps: readonly string[]) => {
    if (!tenantId) return;
    const mine = { first };
    setAnswer(mine);
    const done = () => setAnswer((now) => (now === mine ? null : now));
    save(() => saveSetupFirst(tenantId, first), (old) => ({ ...old, first }), done, done);
    // What they now want first is no longer skipped.
    for (const id of steps) if (skipped.includes(id)) setStep(id, false);
  };

  const skipped = withUnsaved(saved.data?.skipped ?? [], local.unsaved);
  return {
    first: answer ? answer.first : (saved.data?.first ?? null),
    skipped,
    closed: local.closed,
    isLoading: !!tenantId && saved.isLoading,
    /** The studio's own choices are known, so the question can be asked. */
    isKnown: saved.data !== undefined,
    /** The last choice wasn't saved. */
    failed,
    setFirst,
    skip: (id: string) => setStep(id, true),
    unskip: (id: string) => setStep(id, false),
    setClosed: useCallback((closed: boolean) => update((old) => ({ ...old, closed })), [update]),
  };
}
