import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';

/**
 * Free trials the studio sends from a lead (owner, 2 Dec 2026: the public form is an enquiry
 * only). The rules (next meeting, places, waiting list) live in the lead-trial-offer function.
 */

export type TrialState = 'enrolled' | 'tried' | 'booked' | 'sent' | 'waitlisted' | 'available' | 'full' | 'no_date';

export interface ClassTrialStatus {
  offeringId: string;
  state: TrialState;
  date: string | null;
  startTime: string | null;
  endTime: string | null;
  placesLeft: number | null;
  trialId: string | null;
}

export interface LeadTrialSummary {
  classes: ClassTrialStatus[];
  interested: string[];
  canSend: boolean;
}

export interface TrialClass {
  id: string;
  en: string;
  he: string;
}

export interface TrialStatuses {
  classes: TrialClass[];
  leads: Record<string, LeadTrialSummary>;
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('lead-trial-offer', { body });
  if (error) throw error;
  return data as T;
}

export const TrialService = {
  statuses: (leadIds: string[]) =>
    leadIds.length === 0
      ? Promise.resolve<TrialStatuses>({ classes: [], leads: {} })
      : call<TrialStatuses>({ action: 'status', leadIds }),
  preview: (leadId: string, offeringIds: string[]) =>
    call<{ previews: Array<{ offeringId: string; subject: string; body: string }> }>({ action: 'preview', leadId, offeringIds }),
  send: (leadId: string, offeringIds: string[]) =>
    call<{ results: Array<{ offeringId: string; outcome: string }>; lead: LeadTrialSummary }>({
      action: 'send',
      leadId,
      offeringIds,
    }),
};

/** Trial statuses for the leads shown (Classes studios only). */
export function useLeadTrials(leadIds: string[], enabled: boolean) {
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const key = ['lead-trials', tenant?.id, [...leadIds].sort().join(',')];
  const query = useQuery({
    queryKey: key,
    queryFn: () => TrialService.statuses(leadIds),
    enabled: enabled && !!tenant?.id && leadIds.length > 0,
    staleTime: 30_000,
  });
  return {
    data: query.data ?? null,
    refresh: () => queryClient.invalidateQueries({ queryKey: ['lead-trials', tenant?.id] }),
  };
}

/** Pure: the classes to tick first: the ones asked about that can still be sent, else none. */
export function trialSuggestions(summary: LeadTrialSummary | undefined): string[] {
  if (!summary) return [];
  return summary.interested.filter((id) => {
    const s = summary.classes.find((c) => c.offeringId === id);
    return s && s.state !== 'enrolled' && s.state !== 'tried' && s.state !== 'no_date' && s.state !== 'booked';
  });
}

/** Pure: whether a class card can be ticked for this lead. */
export function trialPickable(state: TrialState): boolean {
  return state === 'available' || state === 'full' || state === 'sent' || state === 'booked' || state === 'waitlisted';
}
