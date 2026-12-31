/**
 * #1341: after a search, "Don't send to clients" at the top could save every old payment instead
 * of only the ones found. DontSendTick read the ids inside its useMutation function, and React
 * Query swaps in a new one only in an effect after the screen updates, so a press in between used
 * the list from before the search. In the receipts tab test it showed up about 1 run in 40.
 *
 * To make it certain, useMutation here keeps the options of its first render, as React Query does
 * until its effect runs. The press must still save the ids the screen shows.
 */
import { useRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ saved: [] as Array<[string[], boolean]> }));
vi.mock('@/features/finance-admin/import/importedReceipts', () => ({
  ImportedReceiptsService: { saveSend: async (ids: string[], send: boolean) => { h.saved.push([[...ids], send]); } },
}));
vi.mock('@tanstack/react-query', async (orig) => {
  const real = await orig<typeof import('@tanstack/react-query')>();
  return {
    ...real,
    useMutation: (options: Parameters<typeof real.useMutation>[0]) => {
      const first = useRef(options);
      return real.useMutation(first.current);
    },
  };
});

import { DontSendTick } from '@/features/receipts/DontSendTick';

describe("Don't send tick saves the payments shown when it is pressed (#1341)", () => {
  it('a press after a search saves only the ones found', async () => {
    const client = new QueryClient();
    const tick = (ids: string[]) => (
      <QueryClientProvider client={client}>
        <DontSendTick incomeIds={ids} on={false} label="Don't send" />
      </QueryClientProvider>
    );
    const { rerender } = render(tick(['a', 'b', 'c']));
    rerender(tick(['b'])); // the search narrows the list
    fireEvent.click(screen.getByRole('checkbox', { name: "Don't send" }));
    await waitFor(() => expect(h.saved).toHaveLength(1));
    expect(h.saved[0]).toEqual([['b'], false]);
  });
});
