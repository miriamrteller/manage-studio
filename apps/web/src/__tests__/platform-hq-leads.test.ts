/**
 * Trial studios show as leads in HQ (25 Dec 2026): a studio starting the free trial becomes one
 * HQ lead (stage trial_booked, no follow-up date, no marketing consent), and "won" when it first
 * pays. Nothing is sent to these leads: enrol-reminder-send leaves them out (trialLeadIds).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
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
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
});

function seed() {
  const fake = makeFakeSupabase({
    tenants: [
      { id: HQ, subdomain: 'hq', name: 'OpalSwift' },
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
});
