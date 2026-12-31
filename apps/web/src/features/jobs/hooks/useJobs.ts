import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { useTenant } from '@/hooks/useTenant';
import {
  JobService,
  type ConvertLeadInput,
  type JobCreateInput,
  type JobDetailsUpdateInput,
} from '../services/jobService';
import { jobPaymentRequestsKey } from './useJobPaymentRequests';

import type { CameFromValue } from '@/features/client-sources/cameFromValue';
import { ClientSourceService } from '@/features/client-sources/clientSourceService';
import { refreshClientLists } from '@/lib/clientLists';
import { queryKeys } from '@/lib/queryKeys';
const KEY = 'jobs';

/** `enabled: false` skips the list fetch (e.g. pages shared with dance tenants). */
export function useJobs({ enabled = true }: { enabled?: boolean } = {}) {
  const tenant = useTenant();
  const queryClient = useQueryClient();

  const listQuery = useQuery({
    queryKey: [KEY, tenant?.id],
    queryFn: async () => {
      if (!tenant) throw new Error('Tenant not initialized');
      return JobService.list(tenant);
    },
    enabled: enabled && !!tenant?.id,
  });

  const createMutation = useMutation({
    mutationFn: async ({ cameFrom, ...input }: JobCreateInput & { cameFrom?: CameFromValue | null }) => {
      if (!tenant) throw new Error('Tenant not initialized');
      const came_from = cameFrom ? await ClientSourceService.columnsForNewClient(tenant.id, cameFrom) : null;
      return JobService.create(tenant, { ...input, came_from });
    },
    onSuccess: () => {
      // The project may be for a client added with it.
      void refreshClientLists(queryClient);
      return queryClient.invalidateQueries({ queryKey: [KEY, tenant?.id] });
    },
  });

  return {
    jobs: listQuery.data ?? [],
    isLoading: listQuery.isLoading,
    error: listQuery.error as Error | null,
    createJob: createMutation.mutateAsync,
    isCreating: createMutation.isPending,
    createError: createMutation.error as Error | null,
  };
}

export function useJobPackages() {
  const tenant = useTenant();
  return useQuery({
    queryKey: queryKeys.jobPackages(tenant?.id),
    queryFn: async () => {
      if (!tenant) throw new Error('Tenant not initialized');
      return JobService.listPackages(tenant);
    },
    enabled: !!tenant?.id,
  });
}

export function useJob(engagementId: string | undefined) {
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: [KEY, tenant?.id] });
    void queryClient.invalidateQueries({ queryKey: [KEY, tenant?.id, engagementId] });
  };

  const query = useQuery({
    queryKey: [KEY, tenant?.id, engagementId],
    queryFn: async () => {
      if (!tenant || !engagementId) throw new Error('Tenant not initialized');
      return JobService.get(tenant, engagementId);
    },
    enabled: !!tenant?.id && !!engagementId,
  });

  const detailsMutation = useMutation({
    mutationFn: async (input: JobDetailsUpdateInput) => {
      if (!tenant || !engagementId) throw new Error('Tenant not initialized');
      return JobService.updateDetails(tenant, engagementId, input);
    },
    onSuccess: invalidate,
  });

  const scheduleMutation = useMutation({
    mutationFn: async (schedule: { booked_starts_at: string | null; booked_ends_at: string | null }) => {
      if (!tenant || !engagementId) throw new Error('Tenant not initialized');
      return JobService.updateSchedule(tenant, engagementId, schedule);
    },
    onSuccess: invalidate,
  });

  const contractMutation = useMutation({
    mutationFn: async (recipientEmail: string) => {
      if (!engagementId) throw new Error('Job not loaded');
      return JobService.sendContractLink(engagementId, recipientEmail);
    },
    onSuccess: invalidate,
  });

  const cancelMutation = useMutation({
    mutationFn: async (notifyClient: boolean) => {
      if (!engagementId) throw new Error('Job not loaded');
      return JobService.cancel(engagementId, notifyClient);
    },
    onSuccess: () => {
      invalidate();
      void queryClient.invalidateQueries({ queryKey: jobPaymentRequestsKey(engagementId) });
    },
  });

  return {
    job: query.data ?? null,
    isLoading: query.isLoading,
    error: query.error as Error | null,
    updateDetails: detailsMutation.mutateAsync,
    isUpdatingDetails: detailsMutation.isPending,
    updateSchedule: scheduleMutation.mutateAsync,
    isUpdatingSchedule: scheduleMutation.isPending,
    sendContract: contractMutation.mutateAsync,
    isSendingContract: contractMutation.isPending,
    contractError: contractMutation.error as Error | null,
    contractResult: contractMutation.data ?? null,
    cancelJob: cancelMutation.mutateAsync,
    isCancelling: cancelMutation.isPending,
  };
}

export function useConvertLead() {
  const tenant = useTenant();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: ConvertLeadInput) => {
      if (!tenant) throw new Error('Tenant not initialized');
      return JobService.convertLead(tenant, input);
    },
    onSuccess: () => {
      void refreshClientLists(queryClient);
      void queryClient.invalidateQueries({ queryKey: queryKeys.leads(tenant?.id) });
      void queryClient.invalidateQueries({ queryKey: [KEY, tenant?.id] });
    },
  });
}
