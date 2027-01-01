/**
 * Studio card accounts OpalSwift pays for: OpalSwift's own inbox is told when one opens, needs a
 * hand, or should stop being paid for. Names and account ids only, and no key, ID or bank detail.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  cardAccountEmail,
  settleCardAccounts,
  type CardAccountEvent,
} from '../../../../supabase/functions/_shared/payments/takbull/card-account-alerts';
import { makeFakeSupabase } from '../test/fakeSupabase';

const KINDS: CardAccountEvent[] = ['opened', 'clearing_failed', 'unfinished', 'no_keys', 'not_saved', 'payment_unclear', 'not_set_up', 'stop', 'resume'];

describe('card account emails', () => {
  it.each(KINDS)('%s: names the studio and says what to do', (kind) => {
    const mail = cardAccountEmail(kind, 'Harbour Yoga', 'm-1');
    expect(mail.subject).toContain('Harbour Yoga');
    expect(mail.lines.length).toBeGreaterThan(1);
    if (kind !== 'not_set_up') expect(mail.lines.at(-1)).toBe('Takbull account: m-1');
  });

  it('a missing account id is said, not guessed', () => {
    expect(cardAccountEmail('payment_unclear', 'Harbour Yoga', null).lines.at(-1)).toBe('Takbull account id: not given');
  });
});

describe('the daily run', () => {
  const rows = [
    { tenant_id: 't-a', name: 'A', merchant_id: 'm1', change: 'stop' },
    { tenant_id: 't-b', name: 'B', merchant_id: 'm2', change: 'resume' },
    { tenant_id: 't-c', name: 'C', merchant_id: 'm3', change: 'stop' },
    { tenant_id: 't-d', name: 'D', merchant_id: null, change: 'opening_unclear' },
  ];
  const studios = () => {
    const fake = makeFakeSupabase({ tenants: rows.map((r) => ({ id: r.tenant_id, name: r.name, card_account_notice: r.change === 'opening_unclear' ? null : r.change })) });
    return { tenants: fake.db.tables.tenants, service: Object.assign(fake.client, { rpc: vi.fn(async () => ({ data: rows, error: null })) }) };
  };

  it('one email per account; one that fails does not stop the others, and is kept for tomorrow', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const send = vi.fn(async (_kind: string, name: string) => {
      if (name === 'A') throw new Error('mail down');
    });
    const { service, tenants } = studios();
    expect(await settleCardAccounts(service as never, send as never)).toEqual({ stopped: 1, resumed: 1, unclear: 1 });
    expect(send.mock.calls.map((c) => [c[0], c[1]])).toEqual([['stop', 'A'], ['resume', 'B'], ['stop', 'C'], ['payment_unclear', 'D']]);
    expect(tenants.map((t) => t.card_account_notice)).toEqual(['stop', null, null, null]);
    spy.mockRestore();
  });

  it('nothing changed: no email; a database error is not swallowed', async () => {
    const send = vi.fn();
    expect(await settleCardAccounts({ rpc: async () => ({ data: [], error: null }) } as never, send as never)).toEqual({ stopped: 0, resumed: 0, unclear: 0 });
    expect(send).not.toHaveBeenCalled();
    await expect(settleCardAccounts({ rpc: async () => ({ data: null, error: new Error('down') }) } as never, send as never)).rejects.toThrow('down');
  });
});
