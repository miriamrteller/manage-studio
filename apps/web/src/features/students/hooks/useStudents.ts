import { useQuery } from '@tanstack/react-query';
import { useTenant } from '@/hooks/useTenant';
import type { SortOrder } from '@/lib/list-query';
import { PersonService } from '@/features/people/service';
import {
  resolveAllEnrolledPersonIds,
  resolveEnrolledPersonIds,
} from '../lib/resolveEnrolledPersonIds';
import {
  DEFAULT_PERSON_SORT,
  type PersonSortField,
} from '../lib/personSort';
import type { Person } from '@shared/schemas';

import { queryKeys } from '@/lib/queryKeys';
const PAGE_SIZE = 50;

export interface StudentRow extends Person {
  classNames: string[];
  guardianName: string | null;
  guardianPhone: string | null;
}

interface UseStudentsOptions {
  page?: number;
  status?: 'active' | 'inactive' | 'all';
  classIds?: string[];
  categoryIds?: string[];
  enrolmentStatuses?: string[];
  accountIds?: string[];
  minAge?: number | null;
  maxAge?: number | null;
  searchQuery?: string;
  sortField?: PersonSortField;
  sortOrder?: SortOrder;
  enabled?: boolean;
}

export function useStudents({
  page = 1,
  status = 'active',
  classIds = [],
  categoryIds = [],
  enrolmentStatuses = [],
  accountIds = [],
  minAge = null,
  maxAge = null,
  searchQuery = '',
  sortField = DEFAULT_PERSON_SORT.field,
  sortOrder = DEFAULT_PERSON_SORT.order,
  enabled = true,
}: UseStudentsOptions = {}) {
  const tenant = useTenant();
  const hasEnrolmentFilter =
    classIds.length > 0 || categoryIds.length > 0 || enrolmentStatuses.length > 0;

  const allEnrolledIdsQuery = useQuery({
    queryKey: queryKeys.allEnrolledPersonIds(tenant?.id),
    queryFn: async () => {
      if (!tenant) throw new Error('Tenant not initialized');
      return resolveAllEnrolledPersonIds(tenant);
    },
    enabled: enabled && !!tenant?.id,
  });

  const enrolledIdsQuery = useQuery({
    queryKey: queryKeys.enrolledPersonIds(tenant?.id, classIds, categoryIds, enrolmentStatuses),
    queryFn: async () => {
      if (!tenant) throw new Error('Tenant not initialized');
      return resolveEnrolledPersonIds(tenant, { classIds, categoryIds, enrolmentStatuses });
    },
    enabled: enabled && !!tenant?.id && hasEnrolmentFilter,
  });

  const peopleQuery = useQuery({
    queryKey: queryKeys.students(tenant?.id,
      page,
      status,
      classIds,
      categoryIds,
      enrolmentStatuses,
      accountIds,
      minAge,
      maxAge,
      searchQuery,
      sortField,
      sortOrder),
    queryFn: async () => {
      if (!tenant) throw new Error('Tenant not initialized');

      const enrolledPersonIds = hasEnrolmentFilter
        ? (enrolledIdsQuery.data ?? null)
        : null;

      if (hasEnrolmentFilter && enrolledPersonIds !== null && enrolledPersonIds.length === 0) {
        return { people: [], total: 0 };
      }

      const result = await PersonService.listWithFilters(tenant, {
        page,
        pageSize: PAGE_SIZE,
        status,
        searchQuery,
        accountIds,
        classIds,
        categoryIds,
        minAge,
        maxAge,
        sortField,
        sortOrder,
        enrolledPersonIds,
        studentListOnly: true,
        allEnrolledPersonIds: allEnrolledIdsQuery.data ?? [],
      });

      return { people: result.people, total: result.total };
    },
    enabled:
      enabled &&
      !!tenant?.id &&
      allEnrolledIdsQuery.isFetched &&
      (!hasEnrolmentFilter || enrolledIdsQuery.isFetched),
  });

  return {
    students: peopleQuery.data?.people || [],
    total: peopleQuery.data?.total || 0,
    page,
    pageSize: PAGE_SIZE,
    isLoading:
      peopleQuery.isLoading ||
      allEnrolledIdsQuery.isLoading ||
      (hasEnrolmentFilter && enrolledIdsQuery.isLoading),
    isFetching: peopleQuery.isFetching,
    error: peopleQuery.error,
  };
}
