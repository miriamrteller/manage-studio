/**
 * Founder place prompt in HQ's new-studio email (owner, 1 Jan 2027: "I want me to be in charge of
 * the number, but I need to manually choose who's a founder"). While founder places are left, the
 * alert about a new trial studio asks whether to offer it one, with a link that opens Founder places
 * with its email filled in. The number is the one in Platform → Billing. Nothing goes to the studio.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';

vi.mock('../../../../supabase/functions/_shared/email-client.ts', () => ({
  sendHtmlEmail: vi.fn(async () => ({ id: 'email-1' })),
}));
import { sendHtmlEmail } from '../../../../supabase/functions/_shared/email-client.ts';
import { addTrialLead } from '../../../../supabase/functions/_shared/platform-hq-leads';
import { FOUNDER_EMAIL_PARAM } from '@shared/platformPlan';

const HQ = '00000000-0000-4000-8000-0000000000f0';
const STUDIO = '00000000-0000-4000-8000-0000000000aa';
const lead = {
  studioTenantId: STUDIO,
  studioName: 'Lens Studio',
  subdomain: 'lens',
  ownerName: 'Sam Example',
  email: 'owner@example.test',
  trialEndsAt: '2027-01-15T10:00:00.000Z',
};

beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: (k: string) => (k === 'PLATFORM_EMAIL_DOMAIN' ? 'example.test' : k === 'APP_ROOT_DOMAIN' ? 'example.test' : undefined) } });
  vi.mocked(sendHtmlEmail).mockReset();
  vi.mocked(sendHtmlEmail).mockResolvedValue({ id: 'email-1' } as never);
});

function seed(placesLeft: { data: unknown; error: unknown }, language = 'en') {
  const fake = makeFakeSupabase({
    tenants: [
      { id: HQ, subdomain: 'hq', name: 'OpalSwift', language_default: language, contact_email: 'hq@example.test', from_email: null, from_email_verified_at: null },
      { id: STUDIO, subdomain: 'lens', name: 'Lens Studio', contact_email: 'studio@example.test' },
    ],
    leads: [],
    platform_hq_leads: [],
    notification_log: [],
  } as Record<string, Array<Record<string, unknown>>>);
  const rpc = vi.fn(async (name: string) => (name === 'founder_places_left' ? placesLeft : { data: null, error: null }));
  (fake.client as unknown as { rpc: unknown }).rpc = rpc;
  return { ...fake, rpc };
}

function sentHtml(): string {
  const call = vi.mocked(sendHtmlEmail).mock.calls[0]?.[0] as { html: string; to: string } | undefined;
  return call?.html ?? '';
}

describe('founder place prompt in HQ\'s new-studio email', () => {
  it('asks whether to offer a place while places are left, with the email filled in on the link', async () => {
    const { client } = seed({ data: 3, error: null });
    await addTrialLead(client as never, lead);
    expect(sendHtmlEmail).toHaveBeenCalledTimes(1);
    const call = vi.mocked(sendHtmlEmail).mock.calls[0][0] as { to: string };
    expect(call.to).toBe('hq@example.test');
    const html = sentHtml();
    expect(html).toContain('Founder places left: 3. Would you like to offer this studio one?');
    expect(html).toContain('Offer a founder place');
    expect(html).toContain(`/platform/billing?${FOUNDER_EMAIL_PARAM}=owner%40example.test`);
  });

  it('refuses: no question once every place is given, or before any price is saved', async () => {
    for (const data of [0, null]) {
      vi.mocked(sendHtmlEmail).mockClear();
      const { client } = seed({ data, error: null });
      await addTrialLead(client as never, lead);
      expect(sentHtml()).not.toContain('founder');
      expect(sentHtml()).not.toContain('Founder');
    }
  });

  it('never asks about one of our own test sign-ups', async () => {
    const { client, rpc } = seed({ data: 5, error: null });
    await addTrialLead(client as never, { ...lead, testSignup: true });
    expect(sentHtml()).not.toContain('Founder places left');
    expect(rpc).not.toHaveBeenCalledWith('founder_places_left');
  });

  it('a failed count leaves the question out, and HQ still gets its email', async () => {
    const { client } = seed({ data: null, error: { message: 'boom' } });
    await addTrialLead(client as never, lead);
    expect(sendHtmlEmail).toHaveBeenCalledTimes(1);
    expect(sentHtml()).not.toContain('Founder places left');
  });

  it('a second press (the same sign-up again) sends no second email', async () => {
    const { client } = seed({ data: 2, error: null });
    await addTrialLead(client as never, lead);
    await addTrialLead(client as never, lead);
    expect(sendHtmlEmail).toHaveBeenCalledTimes(1);
  });

  it('a Hebrew HQ gets the question in Hebrew', async () => {
    const { client } = seed({ data: 1, error: null }, 'he');
    await addTrialLead(client as never, lead);
    expect(sentHtml()).toContain('מקומות פנויים למייסדים: 1. רוצה להציע מקום לסטודיו הזה?');
    expect(sentHtml()).toContain('להציע מקום למייסדים');
  });
});
