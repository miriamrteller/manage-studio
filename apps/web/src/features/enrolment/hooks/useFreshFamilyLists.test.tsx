/**
 * Bug, 29 Dec 2026 (seen on the live dance example, same code as real studios): a parent added a
 * new child, left before paying, and My account still listed the family without the child, for up
 * to five minutes.
 */
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { queryKeys } from '@/lib/queryKeys';
import { useFreshFamilyLists } from './useFreshFamilyLists';

const LISTS = [queryKeys.parentPortal('studio', 'parent'), queryKeys.accountStudents('studio', 'parent', undefined)];

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 300_000 } } });
  const saved = () => LISTS.forEach((key) => client.setQueryData(key, ['Maya']));
  const outOfDate = () => LISTS.map((key) => client.getQueryState(key)?.isInvalidated);
  saved();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const hook = renderHook(({ person, place }: { person?: string; place?: string | null }) => useFreshFamilyLists(person, place), {
    wrapper, initialProps: {} as { person?: string; place?: string | null },
  });
  return { hook, saved, outOfDate };
}

describe('leaving an enrolment halfway', () => {
  it('shows the child just added, and then their unpaid place', () => {
    const { hook, saved, outOfDate } = setup();
    expect(outOfDate()).toEqual([false, false]);

    hook.rerender({ person: 'lior' });
    expect(outOfDate()).toEqual([true, true]);

    saved();
    hook.rerender({ person: 'lior', place: 'place-1' });
    expect(outOfDate()).toEqual([true, true]);
  });
});
