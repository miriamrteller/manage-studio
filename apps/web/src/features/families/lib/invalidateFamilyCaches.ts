import type { QueryClient } from '@tanstack/react-query';
import type { AccountMemberWithPerson } from '../service';
import { type AccountWithContact, type GuardianContactFields } from './accountContact';

import { queryKeys } from '@/lib/queryKeys';
function contactFields(family: AccountWithContact): GuardianContactFields {
  return {
    contact_person_name: family.contact_person_name,
    contact_email: family.contact_email,
    contact_phone: family.contact_phone,
  };
}

/** Immediately update family contact data in all caches that siblings may read from. */
export function syncFamilyContactInCache(
  queryClient: QueryClient,
  tenantId: string,
  family: AccountWithContact,
) {
  const patch = contactFields(family);

  queryClient.setQueryData(queryKeys.family(tenantId, family.id), family);
  queryClient.setQueryData(queryKeys.studentDetailFamily(tenantId, family.id), family);

  queryClient.setQueriesData<Array<{ id: string } & GuardianContactFields>>(
    { queryKey: queryKeys.studentsListFamilies(tenantId) },
    (old) => {
      if (!old) return old;
      return old.map((row) => (row.id === family.id ? { ...row, ...patch } : row));
    },
  );

  queryClient.setQueriesData<{ families: AccountWithContact[]; total: number }>(
    { queryKey: queryKeys.families(tenantId) },
    (old) => {
      if (!old) return old;
      return {
        ...old,
        families: old.families.map((row) =>
          row.id === family.id ? { ...row, ...patch } : row,
        ),
      };
    },
  );

  queryClient.setQueriesData<AccountWithContact[]>(
    { queryKey: queryKeys.familySearch(tenantId) },
    (old) => {
      if (!old) return old;
      return old.map((row) => (row.id === family.id ? { ...row, ...patch } : row));
    },
  );
}

export function syncFamilyMembersInCache(
  queryClient: QueryClient,
  tenantId: string,
  familyId: string,
  members: AccountMemberWithPerson[],
) {
  queryClient.setQueryData(queryKeys.familyMembers(tenantId, familyId), members);
  queryClient.setQueryData(queryKeys.studentDetailMembers(tenantId, familyId), members);
}

/** Invalidate all list/detail queries that show family or guardian contact data. */
export async function invalidateFamilyCaches(
  queryClient: QueryClient,
  tenantId: string,
  familyId: string,
) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.family(tenantId, familyId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.familyPeople(tenantId, familyId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.familyMembers(tenantId, familyId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.studentDetailFamily(tenantId, familyId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.studentDetailGuardian(tenantId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.studentDetailMembers(tenantId, familyId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.studentsListFamilies(tenantId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.families(tenantId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.familySearch(tenantId) }),
  ]);
}

/** Push updated family + members into cache, then refetch related queries. */
export async function refreshFamilyCaches(
  queryClient: QueryClient,
  tenantId: string,
  family: AccountWithContact,
  members: AccountMemberWithPerson[],
) {
  syncFamilyContactInCache(queryClient, tenantId, family);
  syncFamilyMembersInCache(queryClient, tenantId, family.id, members);
  await invalidateFamilyCaches(queryClient, tenantId, family.id);
}
