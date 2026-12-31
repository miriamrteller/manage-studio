import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { EnrolmentService } from '../service';
import type { EnrolmentCreateInput } from '../service';
import { type Engagement } from '@shared/schemas';
import { useTenant } from '@/hooks/useTenant';

import { queryKeys } from '@/lib/queryKeys';
const PAGE_SIZE = 20;

interface UseEnrolmentOptions {
  seasonId?: string;
  personId?: string;
  status?: string;
  page?: number;
  enabled?: boolean;
}

/**
 * useEnrolment: Fetch and manage enrolments
 * 
 * Pattern: useQuery for reads + useMutation for writes + cache invalidation
 * Supports filtering by term, person, and status
 */
export function useEnrolment({
  seasonId,
  personId,
  status,
  page = 1,
  enabled = true,
}: UseEnrolmentOptions = {}) {
  const tenant = useTenant();
  const queryClient = useQueryClient();

  const listQuery = useQuery({
    queryKey: queryKeys.enrolments(tenant?.id, page, seasonId, personId, status),
    queryFn: async () => {
      if (!tenant) throw new Error('Tenant not initialized');
      return EnrolmentService.list(tenant, {
        page,
        pageSize: PAGE_SIZE,
        seasonId,
        personId,
        status,
      });
    },
    enabled: enabled && !!tenant?.id,
  });

  // Create mutation
  const createMutation = useMutation({
    mutationFn: async (newEnrolment: EnrolmentCreateInput) => {
      if (!tenant) throw new Error('Tenant not initialized');
      return EnrolmentService.create(tenant, newEnrolment);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.enrolments(tenant?.id) });
    },
  });

  // Update mutation (status changes, prior_experience updates)
  const updateMutation = useMutation({
    mutationFn: async (enrolmentData: Partial<Engagement>) => {
      if (!tenant || !enrolmentData.id) throw new Error('Tenant not initialized or missing enrolment ID');
      return EnrolmentService.update(tenant, enrolmentData.id, enrolmentData);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.enrolments(tenant?.id) });
    },
  });

  // Delete mutation
  const deleteMutation = useMutation({
    mutationFn: async (engagementId: string) => {
      if (!tenant) throw new Error('Tenant not initialized');
      return EnrolmentService.delete(tenant, engagementId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.enrolments(tenant?.id) });
    },
  });

  return {
    enrolments: listQuery.data?.enrolments || [],
    total: listQuery.data?.total || 0,
    pageSize: PAGE_SIZE,
    isLoading: listQuery.isLoading,
    error: listQuery.error instanceof Error ? listQuery.error.message : 'Unknown error',
    createEnrolment: createMutation.mutate,
    updateEnrolment: updateMutation.mutate,
    deleteEnrolment: deleteMutation.mutate,
    isCreating: createMutation.isPending,
    isUpdating: updateMutation.isPending,
    isDeleting: deleteMutation.isPending,
  };
}
