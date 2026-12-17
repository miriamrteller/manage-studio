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

  it('refuses anyone who is not a studio admin', async () => {
    const { error } = await client('parent').functions.invoke('owed', { body: {} });
    expect(error?.message).toMatch(/tenant_admin/);
  });
});
