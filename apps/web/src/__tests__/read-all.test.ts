/** Long lists are read whole, or not at all: the API gives 1,000 rows at a time and says nothing of the rest. */
import { describe, expect, it } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { leadsWhoAgreedToNews } from '../../../../supabase/functions/_shared/crm-contract/lead-marketing-consent';
import { READ_PAGE, readAll, readAllFor } from '../../../../supabase/functions/_shared/read-all';

const list = (n: number) => Array.from({ length: n }, (_, i) => i);
const pageOf = (rows: number[]) => async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null });

describe('reading a long list', () => {
  it.each([0, 1, READ_PAGE - 1, READ_PAGE, READ_PAGE + 1, READ_PAGE * 2 + 7])('%i rows, all of them, once each', async (n) => {
    expect(await readAll(pageOf(list(n)))).toEqual(list(n));
  });

  it('a page that fails stops it: half a list is never the whole one', async () => {
    const down = new Error('down');
    await expect(readAll(async (from) => (from === 0 ? { data: list(READ_PAGE), error: null } : { data: null, error: down }))).rejects.toBe(down);
  });

  it('asks for a hundred values at a time, and for nothing when there are none', async () => {
    const asked: number[] = [];
    const ask = async (some: string[]) => { asked.push(some.length); return { data: some, error: null }; };
    expect(await readAllFor(list(250).map(String), ask)).toHaveLength(250);
    expect(await readAllFor([], ask)).toEqual([]);
    expect(asked).toEqual([100, 100, 50]);
  });
});

describe('who agreed to news', () => {
  const T = 't1';
  const at = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 1000).toISOString();
  const answer = (lead: string, granted: boolean, n: number) => ({ id: `c${String(n).padStart(5, '0')}`, tenant_id: T, lead_id: lead, kind: 'marketing_email', granted, created_at: at(n) });

  it('an old "no" still counts behind more than a thousand newer answers', async () => {
    const { client } = makeFakeSupabase({
      leads: [
        { id: 'a', tenant_id: T, email: 'one@example.test' },
        { id: 'b', tenant_id: T, email: 'One@example.test' },
      ],
      consent_records: [answer('b', false, 0), ...list(1200).map((i) => answer('a', true, i + 1))],
    });
    expect(await leadsWhoAgreedToNews(client as never, T, ['One@example.test'])).toEqual(new Map());
  });

  it('a read that fails is an error, never "nobody said no"', async () => {
    const q: Record<string, unknown> = {};
    for (const k of ['select', 'eq', 'in', 'order']) q[k] = () => q;
    q.range = async () => ({ data: null, error: new Error('down') });
    await expect(leadsWhoAgreedToNews({ from: () => q } as never, T, ['a@example.test'])).rejects.toThrow('down');
  });
});
