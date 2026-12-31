/**
 * News and offers: the list and numbers in Compose are exactly who send-notification sends to
 * (owner yes, 31 Dec 2026, with "Everyone"). Before, they counted clients who never said yes.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({ supabase: { rpc, from: vi.fn() } }));

import { previewRecipients } from '@/features/notifications-admin/services/notificationBlastService';

const row = (person_id: string | null, email: string) => ({
  recipient_email: email, recipient_name: 'Test Rina', person_id, account_member_id: null, account_name: null, class_names: null,
});

beforeEach(() => rpc.mockReset());

describe('News and offers: only those who said yes', () => {
  it('keeps only clients whose latest answer is yes', async () => {
    rpc
      .mockResolvedValueOnce({ data: [row('p1', 'a@journeys.test'), row('p2', 'b@journeys.test')], error: null })
      .mockResolvedValueOnce({ data: ['p2'], error: null });
    const rows = await previewRecipients({ scope: 'everyone', purpose: 'marketing' });
    expect(rows.map((r) => r.person_id)).toEqual(['p2']);
    expect(rpc).toHaveBeenLastCalledWith('preview_marketing_optins', { p_person_ids: ['p1', 'p2'] });
  });

  it('a service message counts everyone, with no consent read', async () => {
    rpc.mockResolvedValueOnce({ data: [row('p1', 'a@journeys.test')], error: null });
    expect(await previewRecipients({ scope: 'everyone', purpose: 'service' })).toHaveLength(1);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('a failed consent read is an error, never everyone', async () => {
    rpc
      .mockResolvedValueOnce({ data: [row('p1', 'a@journeys.test')], error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'Forbidden' } });
    await expect(previewRecipients({ scope: 'all', purpose: 'marketing' })).rejects.toThrow('Forbidden');
  });
});
