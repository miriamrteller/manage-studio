// @vitest-environment jsdom
/**
 * Recording or refunding a payment refreshes the osek patur count with what is owed (second look,
 * 31 Dec 2026: the count stayed old for five minutes while the money left "owed", so a warning could
 * go quiet just as the studio passed the limit). All data is made up.
 */
import type { ReactNode } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1' }) }));
vi.mock('@/features/jobs/services/jobPaymentService', () => ({
  JobPaymentService: { list: async () => [], setStatus: async () => undefined },
}));

import { useJobPaymentRequests } from '@/features/jobs/hooks/useJobPaymentRequests';
import { OWED_QUERY_KEY } from '@/features/finance-admin/hooks/useOwed';
import { osekPaturQueryKey } from '@/features/finance-admin/osek-patur/useOsekPatur';

describe('the osek patur count is asked for again', () => {
  it('after any change to a project\'s payments', async () => {
    const client = new QueryClient();
    client.setQueryData(osekPaturQueryKey('t1'), { months: [] });
    client.setQueryData([OWED_QUERY_KEY, 't1', null], []);
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useJobPaymentRequests('e1'), { wrapper });
    await act(async () => void (await result.current.setStatus.mutateAsync({ id: 'r1', status: 'cancelled' })));
    expect(client.getQueryState(osekPaturQueryKey('t1'))?.isInvalidated).toBe(true);
    expect(client.getQueryState([OWED_QUERY_KEY, 't1', null])?.isInvalidated).toBe(true);
  });

  it('after a refund from Finance > Payments received', () => {
    const drawer = readFileSync(join(__dirname, '../features/finance-admin/components/PaymentDetailDrawer.tsx'), 'utf8');
    const refunded = /onRefunded=\{\(\) => \{([\s\S]*?)\n {16}\}\}/.exec(drawer)?.[1] ?? '';
    expect(refunded).toContain('queryKeys.financeSummary(tenant?.id)');
    expect(refunded).toContain('OWED_QUERY_KEY');
  });
});
