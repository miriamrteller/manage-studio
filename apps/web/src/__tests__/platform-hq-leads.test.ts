/**
 * Trial studios show as leads in HQ (25 Dec 2026): a studio starting the free trial becomes one
 * HQ lead (stage trial_booked, no follow-up date, no marketing consent), and "won" when it first
 * pays. Nothing is sent to these leads: enrol-reminder-send leaves them out (trialLeadIds).
 * HQ's own inbox gets the usual "New lead" alert once (29 Dec 2026, "Email HQ about every new lead").
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';

vi.mock('../../../../supabase/functions/_shared/email-client.ts', () => ({
  sendHtmlEmail: vi.fn(async () => ({ id: 'email-1' })),
}));
import { sendHtmlEmail } from '../../../../supabase/functions/_shared/email-client.ts';
import { addTrialLead, markTrialLeadWon, trialLeadIds, trialLeadRow } from '../../../../supabase/functions/_shared/platform-hq-leads';
import { recordHqPayment } from '../../../../supabase/functions/_shared/payments/takbull/platform-hq-ledger';

const HQ = '00000000-0000-4000-8000-0000000000f0';
const STUDIO = '00000000-0000-4000-8000-0000000000aa';
const lead = {
  studioTenantId: STUDIO,
  studioName: 'Lens Studio',
  subdomain: 'lens',
  ownerName: 'Sam Example',
  email: 'owner@example.test',
  trialEndsAt: '2027-01-08T10:00:00.000Z',
};

beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: (k: string) => (k === 'PLATFORM_EMAIL_DOMAIN' ? 'example.test' : undefined) } });
  vi.mocked(sendHtmlEmail).mockReset();
  vi.mocked(sendHtmlEmail).mockResolvedValue({ id: 'email-1' } as never);
});

function seed() {
  const fake = makeFakeSupabase({
    tenants: [
      { id: HQ, subdomain: 'hq', name: 'OpalSwift', language_default: 'en', contact_email: 'hq@example.test', from_email: null, from_email_verified_at: null },
      { id: STUDIO, subdomain: 'lens', name: 'Lens Studio', contact_email: 'studio@example.test' },
    ],
    leads: [],
    platform_hq_leads: [],
    people: [],
    payments: [],
    platform_hq_clients: [],
  } as Record<string, Array<Record<string, unknown>>>);
  (fake.client as unknown as { rpc: unknown }).rpc = vi.fn(async (name: string, args: { p_tenant_id?: string }) =>
    name === 'get_tenant_takbull_credentials' && args.p_tenant_id === HQ
      ? { data: [{ api_key: 'k', api_secret: 's' }], error: null }
      : { data: [], error: null });
  return fake;
}

describe('trial studios as HQ leads', () => {
  it('adds the trial studio as one HQ lead that nothing is sent to', async () => {
    const { client, db } = seed();
    await addTrialLead(client as never, lead);
    await addTrialLead(client as never, lead);
    expect(db.tables.leads).toHaveLength(1);
    const row = db.tables.leads[0];
    expect(row).toMatchObject({ tenant_id: HQ, name: 'Sam Example', company: 'Lens Studio', stage: 'trial_booked', marketing_consent: false, campaign: null });
    expect(row.next_follow_up_at ?? null).toBeNull();
    expect(row.offering_id ?? null).toBeNull();
    expect(db.tables.platform_hq_leads).toEqual([expect.objectContaining({ tenant_id: STUDIO, hq_tenant_id: HQ, lead_id: row.id })]);
    expect(await trialLeadIds(client as never, HQ)).toEqual(new Set([row.id]));
  });

  it('becomes won when the studio first pays', async () => {
    const { client, db } = seed();
    await addTrialLead(client as never, lead);
    await recordHqPayment(client as never, {
      studioTenantId: STUDIO, chargeType: 'initial', amountAgorot: 100, description: 'OpalSwift plan', providerRef: 'tb-1',
    });
    expect(db.tables.leads[0]).toMatchObject({ stage: 'won' });
    expect(db.tables.leads[0].converted_at).toBeTruthy();
  });

  it('a studio that never trialled is left alone when it pays', async () => {
    const { client, db } = seed();
    await markTrialLeadWon(client as never, STUDIO);
    expect(db.tables.leads).toEqual([]);
  });

  it('saves the sign-up link tag as the lead campaign, so HQ can see where they came from', async () => {
    const { client, db } = seed();
    await addTrialLead(client as never, { ...lead, campaign: 'status' });
    expect(db.tables.leads[0]).toMatchObject({ campaign: 'status' });
    expect(trialLeadRow(HQ, { ...lead, campaign: 'swap' }).campaign).toBe('swap');
  });

  it('names the studio when the owner left no name, and HQ itself is never its own lead', async () => {
    expect(trialLeadRow(HQ, { ...lead, ownerName: ' ' }).name).toBe('Lens Studio');
    const { client, db } = seed();
    await addTrialLead(client as never, { ...lead, studioTenantId: HQ });
    expect(db.tables.leads).toEqual([]);
  });

  it('emails HQ once about a new trial studio, and never the studio itself', async () => {
    const { client, db } = seed();
    await addTrialLead(client as never, lead);
    await addTrialLead(client as never, lead);
    expect(sendHtmlEmail).toHaveBeenCalledTimes(1);
    const mail = vi.mocked(sendHtmlEmail).mock.calls[0][0];
    expect(mail.to).toBe('hq@example.test');
    expect(mail.subject).toBe('New lead: Sam Example');
    expect(mail.replyTo).toBe('owner@example.test');
    expect(mail.html).toContain('lens.opalswift.com');
    expect(db.tables.notification_log).toEqual([
      expect.objectContaining({ tenant_id: HQ, recipient_email: 'hq@example.test', template_name: 'crm_new_lead' }),
    ]);
  });

  it('the HQ email says where the sign-up came from, and has no such line without a tag', async () => {
    const { client } = seed();
    await addTrialLead(client as never, { ...lead, campaign: 'status' });
    const mail = vi.mocked(sendHtmlEmail).mock.calls[0][0];
    expect(mail.html).toContain('<b>Came from</b></td><td>status</td>');

    vi.mocked(sendHtmlEmail).mockClear();
    const other = seed();
    await addTrialLead(other.client as never, lead);
    expect(vi.mocked(sendHtmlEmail).mock.calls[0][0].html).not.toContain('Came from');
  });

  it('a lead HQ already knew keeps its own source, and the email shows it; an empty one takes the tag', async () => {
    const { client, db } = seed();
    db.tables.leads.push({ id: 'known-1', tenant_id: HQ, name: 'owner', email: 'owner@example.test', stage: 'new', campaign: 'site:photographer', answers: null, note: null, company: null, created_at: '2026-12-30T10:00:00Z' });
    await addTrialLead(client as never, { ...lead, campaign: 'status' });
    expect(db.tables.leads).toHaveLength(1);
    expect(db.tables.leads[0]).toMatchObject({ campaign: 'site:photographer' });
    const mail = vi.mocked(sendHtmlEmail).mock.calls[0][0];
    expect(mail.subject).toBe('Studio opened: Sam Example');
    expect(mail.html).toContain('<b>Came from</b></td><td>status</td>');

    const fresh = seed();
    fresh.db.tables.leads.push({ id: 'known-2', tenant_id: HQ, name: 'owner', email: 'owner@example.test', stage: 'new', campaign: null, answers: null, note: null, company: null, created_at: '2026-12-30T10:00:00Z' });
    await addTrialLead(fresh.client as never, { ...lead, campaign: 'swap' });
    expect(fresh.db.tables.leads[0]).toMatchObject({ campaign: 'swap' });
  });

  it('a Hebrew HQ gets the source line in Hebrew', async () => {
    const { client, db } = seed();
    db.tables.tenants[0].language_default = 'he';
    await addTrialLead(client as never, { ...lead, campaign: 'status' });
    expect(vi.mocked(sendHtmlEmail).mock.calls[0][0].html).toContain('<b>מקור</b></td><td>status</td>');
  });

  it('a failed HQ email never stops the sign-up', async () => {
    const { client, db } = seed();
    vi.mocked(sendHtmlEmail).mockRejectedValueOnce(new Error('mail down'));
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(addTrialLead(client as never, lead)).resolves.toBeUndefined();
    expect(db.tables.leads).toHaveLength(1);
    expect(db.tables.platform_hq_leads).toHaveLength(1);
    errors.mockRestore();
  });
});
