import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { decideIdea } from '@/features/ideas/ideaService';
import { fetchFeedback, setFeedbackStatus, type FeedbackStatus } from '../services/feedbackAdminService';

import { queryKeys } from '@/lib/queryKeys';
const KEY = queryKeys.platform('feedback');

export function useFeedback() {
  return useQuery({ queryKey: KEY, queryFn: fetchFeedback, staleTime: 30 * 1000 });
}

export function useSetFeedbackStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: FeedbackStatus }) => setFeedbackStatus(id, status),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

/** Build it / Not doing on a studio idea whose plan is final. */
export function useDecideIdea() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, decision, note }: { id: string; decision: 'build' | 'not_doing'; note?: string }) =>
      decideIdea(id, decision, note),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: KEY }),
  });
}
