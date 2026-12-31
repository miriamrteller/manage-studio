import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { useTenant } from '@/hooks/useTenant';
import { LeadService, type EnrolmentChoice, type LeadCreateInput, type LeadStage } from '../services/leadService';

import { ClientSourceService } from '@/features/client-sources/clientSourceService';
import type { CameFromValue } from '@/features/client-sources/cameFromValue';
import { leadColumnsFor } from '@shared/clientSources';
import { queryKeys } from '@/lib/queryKeys';
export function useLeads() {
  const tenant = useTenant();
  const queryClient = useQueryClient();

  const listQuery = useQuery({
    queryKey: queryKeys.leads(tenant?.id),
    queryFn: async () => {
      if (!tenant) throw new Error('Tenant not initialized');
      return LeadService.list(tenant);
    },
    enabled: !!tenant?.id,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: queryKeys.leads(tenant?.id) });

  const createMutation = useMutation({
    mutationFn: async ({ cameFrom, ...input }: LeadCreateInput & { cameFrom?: CameFromValue }) => {
      if (!tenant) throw new Error('Tenant not initialized');
      if (!cameFrom) return LeadService.create(tenant, input);
      // A new source typed but not yet added is added to the studio's list with the lead.
      const from = await ClientSourceService.settle(tenant.id, cameFrom);
      if (from !== cameFrom) void queryClient.invalidateQueries({ queryKey: queryKeys.clientSources(tenant.id) });
      return LeadService.create(tenant, {
        ...input,
        ...leadColumnsFor(from.cameFrom),
        referred_by_person_id: from.sentBy.person_id,
        referred_by_name: from.sentBy.name,
      });
    },
    onSuccess: invalidate,
  });

  const stageMutation = useMutation({
    mutationFn: async (params: { id: string; stage: LeadStage }) => {
      if (!tenant) throw new Error('Tenant not initialized');
      return LeadService.updateStage(tenant, params.id, params.stage);
    },
    onSuccess: invalidate,
  });

  const followUpMutation = useMutation({
    mutationFn: async (params: { id: string; day: string | null }) => {
      if (!tenant) throw new Error('Tenant not initialized');
      return LeadService.updateFollowUp(tenant, params.id, params.day);
    },
    onSuccess: invalidate,
  });

  // Names for the enrolments leads point at (won or suggested).
  const linkedIds = Array.from(
    new Set(
      (listQuery.data ?? [])
        .flatMap((l) => [l.converted_engagement_id, l.suggested_engagement_id])
        .filter((id): id is string => Boolean(id)),
    ),
  ).sort();
  const enrolmentsQuery = useQuery({
    queryKey: queryKeys.leadEnrolments(tenant?.id, linkedIds.join(',')),
    queryFn: async () => (tenant && linkedIds.length ? LeadService.enrolments(tenant, linkedIds) : []),
    enabled: !!tenant?.id && linkedIds.length > 0,
  });

  const linkMutation = useMutation({
    mutationFn: async (params: { leadId: string; choice: EnrolmentChoice }) => {
      if (!tenant) throw new Error('Tenant not initialized');
      return LeadService.linkToEnrolment(tenant, params.leadId, params.choice);
    },
    onSuccess: invalidate,
  });

  const deleteMutation = useMutation({
    mutationFn: async (leadId: string) => {
      if (!tenant) throw new Error('Tenant not initialized');
      return LeadService.remove(tenant, leadId);
    },
    onSuccess: invalidate,
  });

  const dismissMutation = useMutation({
    mutationFn: async (leadId: string) => {
      if (!tenant) throw new Error('Tenant not initialized');
      return LeadService.dismissSuggestion(tenant, leadId);
    },
    onSuccess: invalidate,
  });

  return {
    enrolmentsById: new Map((enrolmentsQuery.data ?? []).map((e) => [e.id, e])),
    linkToEnrolment: linkMutation.mutate,
    linkError: linkMutation.error as Error | null,
    isLinking: linkMutation.isPending,
    dismissSuggestion: dismissMutation.mutate,
    leads: listQuery.data ?? [],
    isLoading: listQuery.isLoading,
    error: listQuery.error as Error | null,
    createLead: createMutation.mutate,
    isCreating: createMutation.isPending,
    createError: createMutation.error as Error | null,
    updateStage: stageMutation.mutate,
    saveFollowUp: followUpMutation.mutateAsync,
    deleteLead: deleteMutation.mutate,
    deleteError: deleteMutation.error as Error | null,
    isDeleting: deleteMutation.isPending,
    isUpdatingStage: stageMutation.isPending,
    invalidateLeads: invalidate,
  };
}
