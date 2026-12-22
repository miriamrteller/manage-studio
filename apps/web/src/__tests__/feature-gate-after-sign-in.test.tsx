/**
 * The feature list is asked for again after sign-in (owner, 16 Dec 2026: Ask OpalSwift was
 * missing). get_tenant_features refuses guests, so the empty answer from before sign-in must
 * never be reused once someone has signed in.
 *
 * Run: pnpm -C apps/web test feature-gate-after-sign-in.test.tsx
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const h = vi.hoisted(() => ({
  session: null as null | { user: { id: string } },
  rpc: vi.fn(),
}));

vi.mock('@/hooks/useAuth', () => ({ useAuthSession: () => ({ session: h.session, isLoading: false }) }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 'tenant-1' }) }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => h.rpc(...args) } }));

import { useFeatureGate } from '@/hooks/useFeatureGate';

import { queryKeys } from '@/lib/queryKeys';
const KEY = 'platform:assistant.help' as const;

describe('useFeatureGate', () => {
  beforeEach(() => {
    h.session = null;
    h.rpc.mockReset();
    h.rpc.mockResolvedValue({ data: [KEY], error: null });
  });

  it('does not ask while signed out, then asks once signed in', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result, rerender } = renderHook(() => useFeatureGate(), { wrapper });
    expect(h.rpc).not.toHaveBeenCalled();
    expect(result.current.hasFeature(KEY)).toBe(false);

    h.session = { user: { id: 'user-1' } };
    rerender();
    await waitFor(() => expect(result.current.hasFeature(KEY)).toBe(true));
    expect(h.rpc).toHaveBeenCalledWith('get_tenant_features', { p_tenant_id: 'tenant-1' });
  });

  it('never reuses a refused (guest) answer after sign-in', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // What an older page left in the cache: the empty list from before sign-in.
    client.setQueryData(queryKeys.featureGate('tenant-1', null), []);
    h.session = { user: { id: 'user-1' } };
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useFeatureGate(), { wrapper });
    await waitFor(() => expect(result.current.hasFeature(KEY)).toBe(true));
  });
});
