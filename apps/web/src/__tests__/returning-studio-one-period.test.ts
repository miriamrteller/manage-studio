/**
 * Bug returning-studio-one-period (31 Dec 2026). A studio paused for not paying that came back
 * with a new card was charged the next morning, not straight away, and then one back month
 * every morning until it caught up. Owner: "the outstanding bill needs to be paid right away to
 * unlock the studio, then billed once a month - the outstanding bill should not be more than 1 month".
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { nextChargeAfterPayment, planEndReason } from '@shared/platformPlan';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { runPlatformBilling } from '../../../../supabase/functions/_shared/payments/takbull/platform-billing-charge';
import { MockTakbullApi } from '../../../../supabase/functions/_shared/payments/takbull/mock';
import { TakbullApiError } from '../../../../supabase/functions/_shared/payments/takbull/client';

const TAKBULL = join(__dirname, '../../../../supabase/functions/_shared/payments/takbull');

describe('a returning studio pays one period at most', () => {
  it('on time: the next charge is a period after the one paid for', () => {
    expect(nextChargeAfterPayment('2027-02-03', '2027-01-03', 'month')).toBe('2027-02-03');
    // A retry 3 days late still keeps the studio's own day.
    expect(nextChargeAfterPayment('2027-02-03', '2027-01-06', 'month')).toBe('2027-02-03');
  });
  it('back after a pause: one period paid, then billed a period after that day; paused months are never charged', () => {
    // Declined from 3 Feb, back on 10 Apr: pays the February period now, next on 10 May.
    expect(nextChargeAfterPayment('2027-03-03', '2027-04-10', 'month')).toBe('2027-05-10');
    expect(nextChargeAfterPayment('2028-02-03', '2028-03-10', 'year')).toBe('2029-03-10');
    // Paid on the very day the next period would start: still a period after that day.
    expect(nextChargeAfterPayment('2027-04-10', '2027-04-10', 'month')).toBe('2027-05-10');
  });
  it('every place that moves the next charge on uses the one rule', () => {
    for (const f of ['platform-billing-settle.ts', 'platform-billing-charge.ts']) {
      const src = readFileSync(join(TAKBULL, f), 'utf8');
      expect(src, f).toMatch(/nextChargeAfterPayment\(/);
      expect(src, f).not.toMatch(/next_charge_on: (p\.)?plan\.next/);
    }
  });
  it('a new card pays what is owed straight away', () => {
    const src = readFileSync(join(TAKBULL, 'platform-card-check.ts'), 'utf8');
    expect(src).toMatch(/owedNow/);
    expect(src).toMatch(/runPlatformBilling\(service, \{ tenantId: row\.tenant_id, owedOnly: true \}, \{ api, now: deps\.now, notifyDeclined \}/);
  });
});

// ── The charge itself (fake database, mock Takbull) ───────────────────────────────────────────

const TENANT = '00000000-0000-4000-8000-0000000000aa';
const BACK = new Date('2026-12-01T09:00:00Z'); // the day the studio comes back with a new card

beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: (k: string) => (k === 'SUPABASE_URL' ? 'https://db.example.test' : undefined) } });
});

function seed(sub: Record<string, unknown>) {
  const fake = makeFakeSupabase({
    platform_billing_settings: [{ id: true, charging_enabled: true }],
    tenants: [{ id: TENANT, name: 'Lens Studio', contact_email: 'studio@example.test', language_default: 'en', legal_profile: {} }],
    studio_subscriptions: [{
      tenant_id: TENANT, monthly_amount_agorot: null, founder: false, free_until: null, card_token_enc: 'enc',
      cancel_at_period_end: false, ...sub,
    }],
    platform_payments: [],
  } as Record<string, Array<Record<string, unknown>>>);
  const rpc = vi.fn(async (name: string) => ({ data: name === 'get_studio_card_token' ? 'tok-1' : null, error: null }));
  (fake.client as unknown as { rpc: typeof rpc }).rpc = rpc;
  return { ...fake, sub: fake.db.tables.studio_subscriptions[0] };
}
// What the new card does (platform-card-check.ts): this studio, now, past its used-up tries.
const chargeOnNewCard = (client: unknown, api: MockTakbullApi, now = BACK, notifyDeclined?: (e: unknown) => Promise<void>) =>
  runPlatformBilling(client as never, { tenantId: TENANT, owedOnly: true }, { api, now: () => now, notifyDeclined });
const morningRun = (client: unknown, api: MockTakbullApi, now: Date) => runPlatformBilling(client as never, {}, { api, now: () => now });

describe('returning-studio-one-period: coming back', () => {
  it('a declined card, paused 3 months: one month charged, the next a month after paying, never twice', async () => {
    // Declined on 1 Sep and on both retries; the card alone keeps it paused (save_studio_card_token).
    const { db, client, sub } = seed({ next_charge_on: '2026-09-01', paid_through: '2026-09-01', failed_attempts: 3 });
    expect(planEndReason(sub as never)).toBe('unpaid');
    const api = new MockTakbullApi();
    expect(await chargeOnNewCard(client, api)).toMatchObject({ ok: true, studios: [{ result: 'succeeded', period: '2026-09-01' }] });
    expect(api.tokenCharges).toHaveLength(1);
    expect(sub).toMatchObject({ next_charge_on: '2027-01-01', paid_through: '2027-01-01', failed_attempts: 0 });
    // Paid: open again.
    expect(planEndReason(sub as never)).toBeNull();
    // The morning run that day and the next: nothing more (October and November are never charged).
    await morningRun(client, api, new Date('2026-12-02T04:41:00Z'));
    await morningRun(client, api, new Date('2026-12-03T04:41:00Z'));
    expect(api.tokenCharges).toHaveLength(1);
    expect(db.tables.platform_payments.filter((p) => p.status === 'succeeded')).toHaveLength(1);
    // A month after the day it paid: the normal monthly charge.
    await morningRun(client, api, new Date('2027-01-01T04:41:00Z'));
    expect(api.tokenCharges).toHaveLength(2);
    expect(sub.next_charge_on).toBe('2027-02-01');
  });

  it('a yearly plan: what is owed is the one year, then a year after the day it paid', async () => {
    const { client, sub } = seed({ billing_interval: 'year', next_charge_on: '2025-10-01', paid_through: '2025-10-01', failed_attempts: 3 });
    const api = new MockTakbullApi();
    expect(await chargeOnNewCard(client, api)).toMatchObject({ ok: true, studios: [{ result: 'succeeded' }] });
    expect(api.tokenCharges).toHaveLength(1);
    expect(sub.next_charge_on).toBe('2027-12-01');
  });

  it('a card declined once, changed before the next try: charged at once, its own day kept', async () => {
    const { client, sub } = seed({ next_charge_on: '2026-11-29', paid_through: '2026-11-29', failed_attempts: 1 });
    const api = new MockTakbullApi();
    expect(await chargeOnNewCard(client, api)).toMatchObject({ ok: true, studios: [{ result: 'succeeded', period: '2026-11-01' }] });
    expect(sub.next_charge_on).toBe('2026-12-29');
  });

  it('race: the period was paid between the card check and its charge: the next period is not charged early', async () => {
    const { db, client, sub } = seed({ next_charge_on: '2026-09-01', paid_through: '2026-09-01', failed_attempts: 3 });
    // owedNow was read as true; then the Pay page (or the morning run) paid the period.
    Object.assign(sub, { next_charge_on: '2027-01-01', paid_through: '2027-01-01', failed_attempts: 0 });
    const api = new MockTakbullApi();
    expect(await chargeOnNewCard(client, api)).toMatchObject({ ok: true, studios: [{ result: 'skipped', reason: 'not_due' }] });
    expect(api.tokenCharges).toHaveLength(0);
    expect(db.tables.platform_payments).toHaveLength(0);
  });

  it('race: two card-change notices close together charge once', async () => {
    const { client, sub } = seed({ next_charge_on: '2026-09-01', paid_through: '2026-09-01', failed_attempts: 3 });
    const api = new MockTakbullApi();
    await chargeOnNewCard(client, api);
    expect(await chargeOnNewCard(client, api, new Date('2026-12-01T09:00:30Z'))).toMatchObject({ studios: [{ result: 'skipped', reason: 'not_due' }] });
    expect(api.tokenCharges).toHaveLength(1);
    expect(sub.next_charge_on).toBe('2027-01-01');
  });

  it('a card that is still in its retry days is not charged a period ahead', async () => {
    const { client } = seed({ next_charge_on: '2026-12-15', paid_through: '2026-12-15', failed_attempts: 0 });
    const api = new MockTakbullApi();
    expect(await chargeOnNewCard(client, api)).toMatchObject({ studios: [{ result: 'skipped', reason: 'not_due' }] });
    expect(api.tokenCharges).toHaveLength(0);
  });

  it('Takbull refuses the request on the new card: the morning run does not repeat it every day', async () => {
    const { client, sub } = seed({
      next_charge_on: '2026-09-01', paid_through: '2026-09-01', failed_attempts: 3,
      last_failed_at: '2026-09-08T04:41:00Z', card_saved_at: BACK.toISOString(),
    });
    const api = new MockTakbullApi();
    let tries = 0;
    api.chargeToken = () => { tries += 1; return Promise.reject(new TakbullApiError('Bad request', { endpoint: 'ChargeToken', httpStatus: 400, retryable: false })); };
    expect(await chargeOnNewCard(client, api)).toMatchObject({ studios: [{ result: 'error' }] });
    expect(Date.parse(sub.last_failed_at as string)).toBeGreaterThanOrEqual(Date.parse(sub.card_saved_at as string));
    await morningRun(client, api, new Date('2026-12-02T04:41:00Z'));
    await morningRun(client, api, new Date('2026-12-03T04:41:00Z'));
    expect(tries).toBe(1);
  });

  it('the straight-away charge never ran: the next morning charges the new card once', async () => {
    const { db, client, sub } = seed({
      next_charge_on: '2026-09-01', paid_through: '2026-09-01', failed_attempts: 3,
      last_failed_at: '2026-09-08T04:41:00Z', card_saved_at: BACK.toISOString(),
    });
    // The card check saved the card, then its charge threw (or never ran).
    const api = new MockTakbullApi();
    await morningRun(client, api, new Date('2026-12-02T04:41:00Z'));
    expect(api.tokenCharges).toHaveLength(1);
    expect(sub).toMatchObject({ next_charge_on: '2027-01-02', failed_attempts: 0 });
    expect(planEndReason(sub as never)).toBeNull();
    await morningRun(client, api, new Date('2026-12-03T04:41:00Z'));
    expect(api.tokenCharges).toHaveLength(1);
    expect(db.tables.platform_payments.filter((p) => p.status === 'succeeded')).toHaveLength(1);
  });

  it('an old card with its tries used: the morning run leaves it alone', async () => {
    const { client } = seed({
      next_charge_on: '2026-09-01', paid_through: '2026-09-01', failed_attempts: 3,
      last_failed_at: '2026-09-08T04:41:00Z', card_saved_at: '2026-01-05T10:00:00Z',
    });
    const api = new MockTakbullApi();
    await morningRun(client, api, new Date('2026-12-02T04:41:00Z'));
    expect(api.tokenCharges).toHaveLength(0);
  });

  it('a new card declined again: still paused, and the morning run does not try it', async () => {
    const { client, sub } = seed({
      next_charge_on: '2026-09-01', paid_through: '2026-09-01', failed_attempts: 3,
      last_failed_at: '2026-09-08T04:41:00Z', card_saved_at: BACK.toISOString(),
    });
    const api = new MockTakbullApi();
    let tries = 0;
    api.chargeToken = () => { tries += 1; return Promise.reject(new TakbullApiError('Card declined', { endpoint: 'ChargeToken', code: 4, retryable: true })); };
    const emails: unknown[] = [];
    expect(await chargeOnNewCard(client, api, BACK, async (e) => { emails.push(e); })).toMatchObject({ ok: true, studios: [{ result: 'declined' }] });
    // The decline email goes, as on any declined try.
    expect(emails).toHaveLength(1);
    expect(planEndReason(sub as never)).toBe('unpaid');
    await morningRun(client, api, new Date('2026-12-02T04:41:00Z'));
    expect(tries).toBe(1);
  });
});
