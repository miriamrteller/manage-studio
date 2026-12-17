// @vitest-environment jsdom
/**
 * Every screen that shows what clients owe reads the server's one answer (the `owed` function),
 * never its own copy of the rules.
 * Run: pnpm -C apps/web test use-owed.test.tsx
 */
import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { OwedItem } from '@shared/owed';

const h = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: (...a: unknown[]) => h.invoke(...a) } } }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1' }) }));

import { useOwed } from '@/features/finance-admin/hooks/useOwed';

const item = (over: Partial<OwedItem> & { key: string; personId: string; amountMinor: number }): OwedItem => ({
  kind: 'request',
  personName: over.personId,
  name: 'Deposit',
  forWhat: 'other',
  context: null,
  currency: 'ILS',
  since: '2026-12-01T00:00:00Z',
  dueDate: null,
  requestId: null,
  engagementId: 'e1',
  publicToken: null,
  proofSent: false,
  ...over,
});

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('useOwed', () => {
  it("asks the server for one client's debts and groups them", async () => {
    h.invoke.mockResolvedValue({
      data: { items: [item({ key: 'job:r1', personId: 'p1', amountMinor: 1000 }), item({ key: 'first:e1', personId: 'p1', amountMinor: 2500 })] },
      error: null,
    });
    const { result } = renderHook(() => useOwed({ personId: 'p1' }), { wrapper });
    await waitFor(() => expect(result.current.clients).toHaveLength(1));
    expect(h.invoke).toHaveBeenCalledWith('owed', { body: { person_id: 'p1' } });
    expect(result.current.clients[0]).toMatchObject({ personId: 'p1', totalMinor: 3500 });
  });

  it('asks for the whole studio when no client is given', async () => {
    h.invoke.mockResolvedValue({ data: { items: [] }, error: null });
    renderHook(() => useOwed(), { wrapper });
    await waitFor(() => expect(h.invoke).toHaveBeenCalledWith('owed', { body: { person_id: null } }));
  });
});
