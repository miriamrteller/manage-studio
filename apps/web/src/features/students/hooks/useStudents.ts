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
import { OWN_LIST_MAX, OwnColumnsService } from '@/features/own-columns/ownColumnsService';
const PAGE_SIZE = 50;
/** The most rows the database sends in one reply (Supabase's default max_rows). */
const SERVER_PAGE_MAX = 1000;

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
  /** Every matching client on one page (up to OWN_LIST_MAX): sorting by an own column. */
  allRows?: boolean;
  /** Search the studio's own columns too (once released). */
  ownSearch?: boolean;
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
  allRows = false,
  ownSearch = false,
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
      sortOrder,
      allRows,
      ownSearch),
    queryFn: () => (allRows ? loadAll() : load(page, PAGE_SIZE)),
    enabled:
      enabled &&
      !!tenant?.id &&
      allEnrolledIdsQuery.isFetched &&
      (!hasEnrolmentFilter || enrolledIdsQuery.isFetched),
  });

  /** One page of clients with the filters as they are; Export reads every page at once. */
  async function load(pageNumber: number, pageSize: number): Promise<{ people: Person[]; total: number }> {
      if (!tenant) throw new Error('Tenant not initialized');

      const enrolledPersonIds = hasEnrolmentFilter
        ? (enrolledIdsQuery.data ?? null)
        : null;

      if (hasEnrolmentFilter && enrolledPersonIds !== null && enrolledPersonIds.length === 0) {
        return { people: [], total: 0 };
      }

      const searchAlsoIds =
        ownSearch && searchQuery.trim() ? await OwnColumnsService.personIdsMatching(searchQuery) : [];
      const result = await PersonService.listWithFilters(tenant, {
        page: pageNumber,
        pageSize,
        searchAlsoIds,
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
  }

  /** Every client the filters find, a page of the server's most rows at a time (up to OWN_LIST_MAX). */
  async function loadAll(): Promise<{ people: Person[]; total: number }> {
    const people: Person[] = [];
    let total = 0;
    for (let n = 1; people.length < OWN_LIST_MAX; n++) {
      const part = await load(n, SERVER_PAGE_MAX);
      total = part.total;
      people.push(...part.people);
      if (part.people.length < SERVER_PAGE_MAX || people.length >= total) break;
    }
    return { people, total };
  }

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
    /** Every client the filters find (up to OWN_LIST_MAX), for Export. */
    fetchAll: loadAll,
  };
}
