/**
 * HQ bug (27 Dec 2026): "why are there class reminders in non classes hq??". HQ had Classes
 * unticked, but one enrolment was still open on its ₪1 test class, which had been cancelled.
 * That enrolment counted as an open class enrolment, so Notifications kept the whole "Classes"
 * group (and Home and the discount window kept class parts). An enrolment counts only while its
 * class still runs.
 * Run: pnpm -C apps/web test class-reminders-cancelled-class
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { RUNNING_CLASS_STATUSES } from '@shared/enrolmentStatuses';
import { OfferingSchema } from '@shared/schemas';

const calls = vi.hoisted(() => [] as Array<[string, unknown[]]>);
const from = vi.hoisted(() => vi.fn());

vi.mock('@/lib/supabase', () => ({ supabase: { from } }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1' }) }));

import { useHasClassEnrolments } from '@/hooks/useHasClassEnrolments';

/** A fake query that keeps every filter and answers like the database would for HQ's rows. */
function fakeEngagements(rows: Array<{ offering_type: string; offering_status: string; status: string }>) {
  const filters: Array<(r: (typeof rows)[number]) => boolean> = [];
  const b: Record<string, unknown> = {};
  b.select = (...args: unknown[]) => (calls.push(['select', args]), b);
  b.eq = (col: string, value: unknown) => {
    calls.push(['eq', [col, value]]);
    if (col === 'offerings.offering_type') filters.push((r) => r.offering_type === value);
    return b;
  };
  b.in = (col: string, values: unknown[]) => {
    calls.push(['in', [col, values]]);
    if (col === 'status') filters.push((r) => values.includes(r.status));
    if (col === 'offerings.status') filters.push((r) => values.includes(r.offering_status));
    return b;
  };
  b.then = (resolve: (v: unknown) => unknown) =>
    resolve({ count: rows.filter((r) => filters.every((f) => f(r))).length, error: null });
  return b;
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('open class enrolments count only on classes that still run', () => {
  beforeEach(() => {
    calls.length = 0;
    from.mockReset();
  });

  it('an active enrolment on a cancelled class does not count (HQ, 27 Dec 2026)', async () => {
    from.mockReturnValue(fakeEngagements([{ offering_type: 'class', offering_status: 'cancelled', status: 'active' }]));
    const { result } = renderHook(() => useHasClassEnrolments(true), { wrapper });
    await waitFor(() => expect(from).toHaveBeenCalledWith('engagements'));
    await waitFor(() => expect(calls.some(([name]) => name === 'in')).toBe(true));
    expect(result.current).toBe(false);
    expect(calls).toContainEqual(['in', ['offerings.status', [...RUNNING_CLASS_STATUSES]]]);
  });

  it('an active enrolment on a running or full class still counts', async () => {
    for (const offering_status of RUNNING_CLASS_STATUSES) {
      from.mockReturnValue(fakeEngagements([{ offering_type: 'class', offering_status, status: 'active' }]));
      const { result, unmount } = renderHook(() => useHasClassEnrolments(true), { wrapper });
      await waitFor(() => expect(result.current).toBe(true));
      unmount();
    }
  });

  it('every class status but cancelled counts as running', () => {
    const all = OfferingSchema.shape.status.removeDefault().options;
    expect([...RUNNING_CLASS_STATUSES].sort()).toEqual(all.filter((s) => s !== 'cancelled').sort());
  });
});
