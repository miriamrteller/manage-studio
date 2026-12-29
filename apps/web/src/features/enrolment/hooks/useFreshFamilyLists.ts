import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryKeys';

/**
 * Enrolling saves the person, then their place, before anything is paid. Each time it does,
 * the family's lists are marked out of date, so leaving halfway never shows a family
 * without the child just added (and has them added twice).
 */
export function useFreshFamilyLists(personId?: string, enrolmentId?: string | null): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!personId) return;
    for (const list of [queryKeys.parentPortal(), queryKeys.accountStudents(), queryKeys.familyStudents(), queryKeys.students(), queryKeys.families()]) {
      void queryClient.invalidateQueries({ queryKey: list });
    }
  }, [queryClient, personId, enrolmentId]);
}
