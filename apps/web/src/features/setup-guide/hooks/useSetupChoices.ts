import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { localStore } from '@/lib/browserStorage';
import { queryKeys } from '@/lib/queryKeys';
import type { SetupFirstAnswer } from '@shared/setupChecklist';
import { fetchSetupChoices, saveSetupFirst, saveSetupSkipped, type SetupChoices } from '../setupChoicesService';

/** This device's copy: whether the guide is closed here, and skips the studio doesn't have yet. */
interface Local {
  skipped: string[];
  closed: boolean;
}

const storageKey = (tenantId: string) => `setup-guide:${tenantId}`;

function load(tenantId: string | undefined): Local {
  if (!tenantId) return { skipped: [], closed: false };
  try {
    const parsed = JSON.parse(localStore.getItem(storageKey(tenantId)) ?? '{}') as Partial<Local>;
    return {
      skipped: Array.isArray(parsed.skipped) ? parsed.skipped.filter((s) => typeof s === 'string') : [],
      closed: parsed.closed === true,
    };
  } catch {
    /* private window or blocked storage: start fresh */
    return { skipped: [], closed: false };
  }
}

function keep(tenantId: string, value: Local) {
  try {
    localStore.setItem(storageKey(tenantId), JSON.stringify(value));
  } catch {
    /* ignore: the guide still works for this visit */
  }
}

/**
 * The studio's setup choices: its answer to "What would help you most first?" and the steps it
 * skipped, saved on the studio (they used to be in one browser only). A choice shows at once and
 * stays in this browser until the studio has it, so nothing chosen is lost.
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
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setLocal(load(tenantId));
  }, [tenantId]);

  const skipped = [...new Set([...(saved.data?.skipped ?? []), ...local.skipped])];

  const put = useCallback(
    async (next: Partial<SetupChoices>, send: () => Promise<void>) => {
      const before = qc.getQueryData<SetupChoices>(queryKey);
      qc.setQueryData<SetupChoices>(queryKey, (old) => ({ first: null, skipped: null, ...old, ...next }));
      try {
        await send();
        setFailed(false);
        return true;
      } catch {
        qc.setQueryData(queryKey, before);
        setFailed(true);
        return false;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- queryKey is made from tenantId
    [qc, tenantId],
  );

  const setSkipped = useCallback(
    async (next: string[]) => {
      if (!tenantId) return;
      const closed = load(tenantId).closed;
      // Kept here until the studio has it.
      setLocal({ skipped: next, closed });
      keep(tenantId, { skipped: next, closed });
      if (await put({ skipped: next }, () => saveSetupSkipped(tenantId, next))) {
        const now = load(tenantId).closed;
        setLocal({ skipped: [], closed: now });
        keep(tenantId, { skipped: [], closed: now });
      }
    },
    [put, tenantId],
  );

  // Steps skipped before they were saved on the studio, or that didn't get through: save them now.
  const sentOlder = useRef(false);
  const { isSuccess } = saved;
  useEffect(() => {
    if (!isSuccess || sentOlder.current || local.skipped.length === 0) return;
    sentOlder.current = true;
    void setSkipped(skipped);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per visit, when the studio's own list has loaded
  }, [isSuccess, local.skipped.length]);

  return {
    first: saved.data?.first ?? null,
    skipped,
    closed: local.closed,
    isLoading: !!tenantId && saved.isLoading,
    /** The last choice wasn't saved. */
    failed,
    setFirst: (first: SetupFirstAnswer) => {
      if (tenantId) void put({ first }, () => saveSetupFirst(tenantId, first));
    },
    skip: (id: string) => void setSkipped(skipped.includes(id) ? skipped : [...skipped, id]),
    unskip: (id: string) => void setSkipped(skipped.filter((x) => x !== id)),
    setClosed: useCallback(
      (closed: boolean) => {
        if (!tenantId) return;
        const next = { ...load(tenantId), closed };
        setLocal(next);
        keep(tenantId, next);
      },
      [tenantId],
    ),
  };
}
