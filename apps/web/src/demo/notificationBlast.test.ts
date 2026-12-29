/**
 * Bug, 29 Dec 2026: Clients > Notifications showed "Something went wrong" in every example
 * studio. Who gets an email was never built for them. Tested with the app's own services.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./seed', async () => import('./ballet/seed'));
vi.mock('@/lib/supabase', async () => import('./supabase'));

import { demoClient, signInAs } from './demoClient';
import type { Tenant } from '@shared/schemas';
import { previewRecipients, sendBlast } from '@/features/notifications-admin/services/notificationBlastService';
import { previewPeopleRecipients, sendEmail } from '@/features/client-actions/clientActionsService';
import { FakeSupabaseClient } from './fakeSupabase';
import { getOutbox } from './outbox';
import { CLASS } from './ballet/seed';
import * as ballet from './ballet/seed';
import * as photographer from './seed';
import * as appointments from './appointments/seed';
import * as therapist from './therapist/seed';
import * as trainer from './trainer/seed';
import { DEMO_FUNCTIONS, DEMO_RPCS } from './handlers';
import { hooks } from './extensions';

const db = () => demoClient.db;
const tenant = () => db().tenants[0] as unknown as Tenant;
const emails = (list: Array<{ recipient_email: string }>) => list.map((r) => r.recipient_email);

beforeEach(() => signInAs('admin'));

describe('Clients > Notifications in the dance example', () => {
  it('lists every family with a child in a class, once each, with their classes', async () => {
    const list = await previewRecipients({ scope: 'all' });
    expect(emails(list)).toContain('noa.levi@example.com');
    expect(new Set(emails(list)).size).toBe(list.length);
    expect(list.find((r) => r.recipient_email === 'noa.levi@example.com')?.class_names).toContain('Grade 1');
  });

  it('one class lists only its families', async () => {
    const all = await previewRecipients({ scope: 'all' });
    const one = await previewRecipients({ scope: 'class', offeringId: CLASS.grade1Sun });
    expect(one.length).toBeGreaterThan(0);
    expect(one.length).toBeLessThan(all.length);
  });

  it('leaves out a family that opted out of announcements', async () => {
    const noa = db().people.find((p) => p.email === 'noa.levi@example.com')!;
    const all = db().contact_preferences;
    db().contact_preferences = [{ id: 'opt-out', tenant_id: tenant().id, person_id: noa.id, account_member_id: null, notify_announcements: false }];
    const list = emails(await previewRecipients({ scope: 'all' }));
    db().contact_preferences = all;
    expect(list).not.toContain('noa.levi@example.com');
  });

  it('sends to the ticked families only, and History shows it', async () => {
    const before = getOutbox().length;
    const sent = await sendBlast(tenant(), { scope: 'all', subject: 'No class on Friday', body: 'See you on Sunday.', purpose: 'service' } as Parameters<typeof sendBlast>[1], ['noa.levi@example.com']);
    expect(sent).toMatchObject({ sent: 1, failed: 0, total: 1 });
    expect(getOutbox().length).toBe(before + 1);
    expect(getOutbox()[0]).toMatchObject({ to: 'noa.levi@example.com', subject: 'No class on Friday', body: 'See you on Sunday.' });
    expect(db().notification_log.at(-1)).toMatchObject({ recipient_email: 'noa.levi@example.com', status: 'sent', channel: 'email' });
  });

  it('marketing goes only to families who asked for news', async () => {
    await expect(
      sendBlast(tenant(), { scope: 'all', subject: 'Offer', body: 'Come and dance.', purpose: 'marketing' } as Parameters<typeof sendBlast>[1], ['orly.katz@example.com']),
    ).rejects.toThrow();
  });

  it('emails the parent of a ticked child', async () => {
    const maya = db().people.find((p) => p.name === 'Maya Levi')!;
    expect(emails(await previewPeopleRecipients([String(maya.id)]))).toEqual(['noa.levi@example.com']);
    expect(await sendEmail(String(tenant().id), { kind: 'people', personIds: [String(maya.id)] }, { subject: 'Shoes', body: 'Please bring them.', purpose: 'service' }))
      .toMatchObject({ sent: 1 });
  });
});

describe('every example studio', () => {
  it.each(Object.entries({ ballet, photographer, appointments, therapist, trainer }))('%s: leads and accounts answer', async (_name, seed) => {
    const client = new FakeSupabaseClient({ tables: seed.buildSeed(), rpcs: DEMO_RPCS, functions: DEMO_FUNCTIONS, hooks });
    for (const scope of ['all', 'leads']) {
      const { data, error } = await client.rpc('preview_notification_blast_recipients', { p_scope: scope });
      expect(error).toBeNull();
      expect(Array.isArray(data)).toBe(true);
    }
    const contact = client.db.people.find((p) => p.email && client.db.accounts?.some((a) => a.person_id === p.id));
    if (!contact) return;
    const { data } = await client.rpc('search_notification_blast_accounts', { p_query: String(contact.email) });
    expect(data).toEqual([expect.objectContaining({ contact_email: contact.email })]);
  });
});
