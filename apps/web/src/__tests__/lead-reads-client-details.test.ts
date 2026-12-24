/**
 * Easy to find, step 6 (owner, 24 Dec 2026: "all linked info is avail in
 * each place (not duplicated)"). A lead that became a client shows the
 * client's current name, email and phone, not the copy it was sent with.
 */
import { describe, expect, it } from 'vitest';
import { leadContact } from '@shared/leadContact';
import { FakeSupabaseClient } from '@/demo/fakeSupabase';
import { TENANT_ID, buildSeed } from '@/demo/seed';
import { CONVERTED_CLIENT, withClientContact } from '@/features/crm/services/leadService';

type Row = Record<string, unknown>;

describe('a converted lead reads the client', () => {
  it('uses the client details, and keeps the lead ones where the client has none', () => {
    const lead = { id: 'l1', name: 'Old Name', email: 'old@example.test', phone: '050-0000000' };
    expect(leadContact(lead, { name: 'New Name', email: 'new@example.test', phone: '052-1111111' })).toEqual({
      id: 'l1',
      name: 'New Name',
      email: 'new@example.test',
      phone: '052-1111111',
    });
    expect(leadContact(lead, { name: null, email: null, phone: '' })).toEqual(lead);
    expect(leadContact(lead, null)).toBe(lead);
  });

  it('the lead list query finds the client and its phone', async () => {
    const tables = buildSeed() as unknown as Record<string, Row[]>;
    const account = tables.accounts.find((a) => a.tenant_id === TENANT_ID) as Row;
    const person = tables.people.find((p) => p.id === account.person_id) as Row;
    person.email = 'changed@example.test';
    const prefs = tables.contact_preferences.find((p) => p.person_id === person.id);
    if (prefs) prefs.whatsapp_number = '053-2222222';
    else tables.contact_preferences.push({ id: 'cp-x', person_id: person.id, tenant_id: TENANT_ID, whatsapp_number: '053-2222222' });
    tables.leads.push({
      id: 'lead-converted',
      tenant_id: TENANT_ID,
      name: 'Name as sent',
      email: 'as-sent@example.test',
      phone: '050-9999999',
      stage: 'won',
      converted_account_id: account.id,
      created_at: '2026-12-01T10:00:00Z',
    });

    const c = new FakeSupabaseClient({ tables: tables as never, rpcs: {}, functions: {} });
    const { data, error } = await c
      .from('leads')
      .select(`id, name, email, phone, converted_account_id, ${CONVERTED_CLIENT}`)
      .eq('id', 'lead-converted');
    expect(error).toBeNull();
    const shown = withClientContact((data as never[])[0]);
    expect(shown.name).toBe(person.name);
    expect(shown.email).toBe('changed@example.test');
    expect(shown.phone).toBe('053-2222222');
    expect('converted_client' in shown).toBe(false);
  });
});
