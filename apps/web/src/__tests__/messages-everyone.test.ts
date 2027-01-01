/**
 * Messages › Compose: "Everyone, including past and imported clients" beside "Everyone with a
 * class or booking now" (owner yes, 31 Dec 2026; found by the daily tester: "All clients" reached
 * only families with an active class). The server side is in
 * supabase/tests/notification-blast/30_everyone_test.sql; the example studio follows it here.
 */
import { describe, expect, it } from 'vitest';
import { blastAudiencesFor } from '@shared/notifications';
import { blastRpcs } from '@/demo/notificationBlast';
import { notificationBlastSchema } from '@/features/notifications-admin/lib/notificationBlastSchema';
import type { DemoContext } from '@/demo/fakeSupabase';

const modes = { classes: true, appointments: false, projects: false };

function ctx(): DemoContext {
  return {
    user: null,
    uuid: () => 'id',
    now: () => '2026-12-31T08:00:00Z',
    db: {
      people: [
        { id: 'parent', name: 'Test Parent', email: 'parent@journeys.test' },
        { id: 'child', name: 'Test Child', account_id: 'fam' },
        { id: 'adult', name: 'Test Adult', email: 'adult@journeys.test' },
        { id: 'past', name: 'Test Orla', email: 'past@journeys.test', status: 'inactive' },
        { id: 'quiet', name: 'Test Quill', email: 'quiet@journeys.test' },
      ],
      accounts: [{ id: 'fam', name: 'Test family', person_id: 'parent' }],
      offerings: [{ id: 'o1', name: 'Test class' }],
      engagements: [
        { id: 'e1', person_id: 'child', offering_id: 'o1', status: 'active' },
        { id: 'e2', person_id: 'adult', offering_id: 'o1', status: 'active' },
      ],
      contact_preferences: [{ person_id: 'quiet', email_opted_in: false }],
      account_members: [],
    },
  };
}

const names = (rows: unknown) => (rows as Array<{ recipient_name: string }>).map((r) => r.recipient_name).sort();

describe('Messages: who "everyone" reaches', () => {
  it('shows the new choice only once released, right after "with a class or booking now"', () => {
    expect(blastAudiencesFor(modes)).not.toContain('everyone');
    expect(blastAudiencesFor(modes, { everyone: true }).slice(0, 2)).toEqual(['all', 'everyone']);
  });

  it('"with a class or booking now" reaches families and clients with no family who have one', async () => {
    const rows = await blastRpcs.preview_notification_blast_recipients({ p_scope: 'all' }, ctx());
    expect(names(rows)).toEqual(['Test Adult', 'Test Parent']);
  });

  it('"everyone" reaches past clients too, once each, and never someone who opted out', async () => {
    const rows = await blastRpcs.preview_notification_blast_recipients({ p_scope: 'everyone' }, ctx());
    expect(names(rows)).toEqual(['Test Adult', 'Test Orla', 'Test Parent']);
  });

  it('refuses an unknown choice, on the screen and in the example studio', async () => {
    expect(notificationBlastSchema.safeParse({ scope: 'nobody' }).success).toBe(false);
    expect(() => blastRpcs.preview_notification_blast_recipients({ p_scope: 'nobody' }, ctx())).toThrow(/Invalid scope/);
  });
});

describe('Messages: news and offers count only those who said yes', () => {
  it('the example studio answers with the latest yes only', async () => {
    const c = ctx();
    c.db.consent_records = [
      { person_id: 'adult', kind: 'marketing_email', granted: true, created_at: '2026-12-01' },
      { person_id: 'past', kind: 'marketing_email', granted: true, created_at: '2026-11-01' },
      { person_id: 'past', kind: 'marketing_email', granted: false, created_at: '2026-12-01' },
    ];
    expect(await blastRpcs.preview_marketing_optins({ p_person_ids: ['adult', 'past', 'parent'] }, c)).toEqual(['adult']);
  });
});
