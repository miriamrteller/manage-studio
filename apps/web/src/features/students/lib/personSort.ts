import type { SortOrder } from '@/lib/list-query';

export type PersonSortField = 'name' | 'date_of_birth' | 'status' | 'created_at';

export const DEFAULT_PERSON_SORT: { field: PersonSortField; order: SortOrder } = {
  field: 'name',
  order: 'asc',
};

/** When sorting by age in the UI, invert order so asc = youngest first. */
export function personSortOrderForField(
  field: PersonSortField,
  order: SortOrder
): SortOrder {
  if (field === 'date_of_birth') {
    return order === 'asc' ? 'desc' : 'asc';
  }
  return order;
}
