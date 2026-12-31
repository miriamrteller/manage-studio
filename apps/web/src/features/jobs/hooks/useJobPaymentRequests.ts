import type { RecordedReceiptEmails } from '@/features/receipts/receiptEmails';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import type { RecordMethod } from '@shared/paymentMethods';
import { useTenant } from '@/hooks/useTenant';
import {
  JobPaymentService,
  type JobPaymentRequest,
  type JobPaymentRequestInput,
} from '../services/jobPaymentService';

import { queryKeys } from '@/lib/queryKeys';
import { OWED_QUERY_KEY } from '@/features/finance-admin/hooks/useOwed';

export function jobPaymentRequestsKey(engagementId: string | undefined) {
  return queryKeys.jobPaymentRequests(engagementId);
}

export function jobGalleryKey(engagementId: string | undefined) {
  return queryKeys.jobGallery(engagementId);
}

export function useJobPaymentRequests(engagementId: string | undefined) {
  const queryClient = useQueryClient();
  const tenant = useTenant();

  const listQuery = useQuery({
    queryKey: jobPaymentRequestsKey(engagementId),
    queryFn: () => JobPaymentService.list(engagementId as string),
    enabled: Boolean(engagementId),
  });

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: jobPaymentRequestsKey(engagementId) });
    await queryClient.invalidateQueries({ queryKey: jobGalleryKey(engagementId) });
    // Thread A's job detail query (JobService) shows payment state too.
    await queryClient.invalidateQueries({ queryKey: queryKeys.jobs(tenant?.id, engagementId) });
    // What is still owed (a part payment leaves the rest there).
    await queryClient.invalidateQueries({ queryKey: [OWED_QUERY_KEY] });
    // Finance's totals and the osek patur count: what was owed is now received, or was given back.
    await queryClient.invalidateQueries({ queryKey: queryKeys.financeSummary(tenant?.id) });
  };

  const create = useMutation({
    mutationFn: (requests: JobPaymentRequestInput[]) =>
      JobPaymentService.create(engagementId as string, requests),
    onSuccess: invalidate,
  });

  const update = useMutation({
    mutationFn: (params: { id: string; patch: Parameters<typeof JobPaymentService.update>[1] }) =>
      JobPaymentService.update(params.id, params.patch),
    onSuccess: invalidate,
  });

  const setStatus = useMutation({
    mutationFn: (params: { id: string; status: 'cancelled' | 'pending' }) =>
      JobPaymentService.setStatus(params.id, params.status),
    onSuccess: invalidate,
  });

  const sendLink = useMutation({
    mutationFn: (id: string) => JobPaymentService.sendLink(id),
    onSuccess: invalidate,
  });

  const recordManualPayment = useMutation({
    mutationFn: (params: { id: string; method: RecordMethod; note?: string; sendConfirmation?: boolean; amountMinor?: number; reference?: string; emails?: RecordedReceiptEmails }) =>
      JobPaymentService.recordManualPayment(params.id, params.method, params.note, params.sendConfirmation, params.amountMinor, params.reference, params.emails),
    onSuccess: invalidate,
  });

  const recordManualRefund = useMutation({
    mutationFn: (params: { paymentId: string; reason?: string; amountMinor?: number; requestKey?: string }) =>
      JobPaymentService.recordManualRefund(params.paymentId, params.reason, params.amountMinor, params.requestKey),
    onSuccess: invalidate,
  });

  const requests: JobPaymentRequest[] = listQuery.data ?? [];

  return {
    requests,
    isLoading: listQuery.isLoading,
    error: listQuery.error as Error | null,
    create,
    update,
    setStatus,
    sendLink,
    recordManualPayment,
    recordManualRefund,
  };
}

export function useJobGallery(engagementId: string | undefined) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: jobGalleryKey(engagementId),
    queryFn: () => JobPaymentService.getGallery(engagementId as string),
    enabled: Boolean(engagementId),
  });
  const release = useMutation({
    mutationFn: (releaseFlag: boolean) => JobPaymentService.releaseGallery(engagementId as string, releaseFlag),
    onSuccess: (data) => {
      queryClient.setQueryData(jobGalleryKey(engagementId), data);
    },
  });
  return { gallery: query.data ?? null, isLoading: query.isLoading, error: query.error as Error | null, release };
}
