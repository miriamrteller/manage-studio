import { describe, it, expect, vi } from 'vitest';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({}), rpc: vi.fn(), storage: { from: () => ({}) }, functions: { invoke } },
}));

import { ExpenseService } from '../features/finance-admin/services/expenseService';

describe('ExpenseService.readReceipt', () => {
  it('asks the shared AI helper function to read the receipt', async () => {
    const reading = { totalMinor: 1000 };
    invoke.mockResolvedValue({ data: { reading }, error: null });
    const file = new File([new Uint8Array([1, 2, 3, 4])], 'r.jpg', { type: 'image/jpeg' });

    await expect(ExpenseService.readReceipt(file, 'he')).resolves.toEqual(reading);
    expect(invoke).toHaveBeenCalledWith('translate-email-text', {
      body: expect.objectContaining({ task: 'read_receipt', media_type: 'image/jpeg', language: 'he' }),
    });
  });

  it('gives null when the function fails, so the studio types it in', async () => {
    invoke.mockResolvedValue({ data: null, error: new Error('daily_limit') });
    const file = new File([new Uint8Array([1, 2, 3, 4])], 'r.jpg', { type: 'image/jpeg' });
    await expect(ExpenseService.readReceipt(file, 'en')).resolves.toBeNull();
  });
});
