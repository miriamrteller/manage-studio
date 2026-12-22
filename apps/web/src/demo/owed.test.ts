import { describe, expect, it, vi } from 'vitest';

// The ballet fixtures have a class place waiting for payment, as the ballet build does.
vi.mock('./seed', async () => import('./ballet/seed'));

import { FakeSupabaseClient } from './fakeSupabase';
import { baseFunctions } from './functions';
import { owedFunctions } from './owed';
import { ADMIN_EMAIL, ADMIN_USER_ID, CLIENT_USER_ID, DEMO_CLIENT, buildSeed } from './ballet/seed';

function client(as: 'admin' | 'parent') {
  const c = new FakeSupabaseClient({ tables: buildSeed(), rpcs: {}, functions: { ...baseFunctions, ...owedFunctions } });
  c.setUser(as === 'admin' ? { id: ADMIN_USER_ID, email: ADMIN_EMAIL } : { id: CLIENT_USER_ID, email: DEMO_CLIENT.email });
  return c;
}

describe('demo: what clients owe', () => {
  it('answers the admin with the same shape as the Edge Function', async () => {
    const { data, error } = await client('admin').functions.invoke('owed', { body: { person_id: null } });
    expect(error).toBeNull();
    const items = (data as { items: { kind: string; amountMinor: number }[] }).items;
    // Two class places in the fixtures are waiting for their first payment.
    expect(items).toHaveLength(2);
    for (const item of items) expect(item).toMatchObject({ kind: 'class_place', amountMinor: expect.any(Number) });
  });

  it('gives a parent only what their own family owes (audit C15)', async () => {
    const { data, error } = await client('parent').functions.invoke('owed', { body: {} });
    expect(error).toBeNull();
    const items = (data as { items: { personId: string }[] }).items;
    const all = ((await client('admin').functions.invoke('owed', { body: { person_id: null } })).data as {
      items: { personId: string }[];
    }).items;
    expect(items.length).toBeLessThanOrEqual(all.length);
    const seed = buildSeed();
    const parentProfileId = CLIENT_USER_ID;
    const accounts = new Set(
      (seed.account_members ?? []).filter((m) => m.user_profile_id === parentProfileId).map((m) => m.account_id),
    );
    const mine = new Set(
      (seed.people ?? [])
        .filter((p) => p.user_profile_id === parentProfileId || accounts.has(p.account_id))
        .map((p) => p.id),
    );
    for (const item of items) expect(mine.has(item.personId)).toBe(true);
  });

  it("refuses another family's person", async () => {
    const seed = buildSeed();
    const other = (seed.people ?? []).find(
      (p) => p.user_profile_id !== CLIENT_USER_ID && !(seed.account_members ?? []).some(
        (m) => m.user_profile_id === CLIENT_USER_ID && m.account_id === p.account_id,
      ),
    );
    expect(other).toBeTruthy();
    const { error } = await client('parent').functions.invoke('owed', { body: { person_id: other!.id } });
    expect(error?.message).toMatch(/Not your family/);
  });
});
