import { useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import { useWorkModes } from '@/hooks/useWorkModes';
import {
  buildSetupRows,
  EMPTY_FACTS,
  setupFirstSteps,
  setupProgress,
  type SetupFacts,
  type SetupProgress,
  type SetupRow,
  type SetupFirstAnswer,
  type SetupModes,
} from '@shared/setupChecklist';

import { queryKeys } from '@/lib/queryKeys';
import { useSetupChoices } from './useSetupChoices';

/** Head-only row count for this studio (no row data is read). */
async function count(table: 'categories' | 'seasons' | 'offerings' | 'engagements' | 'leads' | 'quotes' | 'people', tenantId: string, activeOnly = false) {
  let q = supabase.from(table).select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId);
  if (activeOnly) q = q.eq('status', 'active');
  const { count: n, error } = await q;
  if (error) throw error;
  return n ?? 0;
}

/** Payments that went through (refunded later still counts: the client paid). 0 if unreadable. */
async function countPaid(tenantId: string): Promise<number> {
  try {
    const { count: n, error } = await supabase
      .from('payments')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .in('status', ['succeeded', 'refunded', 'partially_refunded']);
    return error ? 0 : n ?? 0;
  } catch {
    return 0;
  }
}

/** Payment and expense sheets brought in and not undone. 0 if unreadable. */
async function countMoneyImports(tenantId: string): Promise<number> {
  try {
    const { count: n, error } = await supabase
      .from('finance_import_batches')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .is('undone_at', null);
    return error ? 0 : n ?? 0;
  } catch {
    return 0;
  }
}

/** Everything the checklist ticks itself from. Counts only, no personal data. */
export function useSetupFacts(): { facts: SetupFacts; isLoading: boolean } {
  const tenant = useTenant();
  const tenantId = tenant?.id;
  const { classes, projects } = useWorkModes();

  const query = useQuery({
    queryKey: queryKeys.setupGuideFacts(tenantId, classes, projects),
    enabled: !!tenantId,
    staleTime: 30 * 1000,
    queryFn: async (): Promise<Omit<SetupFacts, 'hasLogo' | 'paymentsReady' | 'onlinePayments' | 'paymentsConnected'> & { legalPublished: boolean }> => {
      const id = tenantId!;
      const [levels, seasons, offerings, enrolments, leads, quotes, legal, paidClients, clients, moneyImports] = await Promise.all([
        classes ? count('categories', id) : Promise.resolve(0),
        classes ? count('seasons', id) : Promise.resolve(0),
        count('offerings', id, true),
        classes ? count('engagements', id) : Promise.resolve(0),
        count('leads', id),
        projects ? count('quotes', id) : Promise.resolve(0),
        supabase.rpc('get_tenant_legal_profile', { p_tenant_id: id }),
        countPaid(id),
        count('people', id),
        countMoneyImports(id),
      ]);
      const row = Array.isArray(legal.data) ? legal.data[0] : legal.data;
      return {
        levels,
        seasons,
        offerings,
        enrolments,
        leads,
        quotes,
        legalPublished: row?.legal_pages_published === true,
        paidClients,
        clients,
        moneyImports,
      };
    },
  });

  const provider = tenant?.payment_provider ?? 'offline';
  const onlinePayments = provider !== 'offline' && provider !== 'mock';
  // Pay at the studio is "ready" once the studio has written how to pay. An online provider is
  // chosen from the start; connecting it (saving the keys) is its own row.
  const paymentsReady = onlinePayments || Boolean(tenant?.offline_payment_instructions?.trim());

  const facts: SetupFacts = {
    ...EMPTY_FACTS,
    ...(query.data ?? {}),
    hasLogo: Boolean(tenant?.logo_url || tenant?.logo_dark_url),
    paymentsReady,
    onlinePayments,
    paymentsConnected: onlinePayments && Boolean(tenant?.payment_provider_secret_configured),
  };
  return { facts, isLoading: !!tenantId && query.isLoading };
}

export interface SetupGuide {
  rows: SetupRow[];
  /** The facts the rows tick from (the celebrations read leads and paid clients). */
  facts: SetupFacts;
  modes: SetupModes;
  /** "What would help you most first?", and whether the last choice couldn't be saved. */
  first: SetupFirstAnswer | null;
  setFirst: (first: SetupFirstAnswer) => void;
  saveFailed: boolean;
  /** The studio's own choices have loaded. */
  isKnown: boolean;
  skipped: string[];
  progress: SetupProgress;
  closed: boolean;
  /** Show the card: opened from the menu, or not closed and not finished. */
  visible: boolean;
  isLoading: boolean;
  skip: (id: string) => void;
  unskip: (id: string) => void;
  close: () => void;
  reopen: () => void;
}

/** The checklist plus what the owner chose: what comes first, what to skip, and closing it here. */
export function useSetupGuide(): SetupGuide {
  const tenant = useTenant();
  const { facts, isLoading } = useSetupFacts();
  const modes = useWorkModes();
  const choices = useSetupChoices(tenant?.id);
  const { setClosed } = choices;
  // Opened from the menu: stays visible this visit even when everything is done.
  const [pinned, setPinned] = useState(false);

  const rows = buildSetupRows(facts, modes, choices.first);
  const progress = setupProgress(rows, choices.skipped);
  const close = useCallback(() => {
    setPinned(false);
    setClosed(true);
  }, [setClosed]);
  const reopen = useCallback(() => {
    setPinned(true);
    setClosed(false);
  }, [setClosed]);
  return {
    rows,
    facts,
    modes,
    first: choices.first,
    setFirst: (first) => choices.setFirst(first, setupFirstSteps(first)),
    saveFailed: choices.failed,
    skipped: choices.skipped,
    progress,
    closed: choices.closed,
    isKnown: choices.isKnown,
    // Also while a choice wasn't saved, so that is seen even when it finished the list.
    visible: pinned || (!choices.closed && (!progress.complete || choices.failed)),
    isLoading: isLoading || choices.isLoading,
    skip: choices.skip,
    unskip: choices.unskip,
    close,
    reopen,
  };
}
